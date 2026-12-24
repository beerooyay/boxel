// Reuse the frozen Prism checkpoint and neural field readout.
#define main prism_direct_main
#include "../../forecast/direct/runtime/run.cpp"
#undef main
#include "inputs.h"
#include <limits>
#include <iomanip>
constexpr std::array<double,4> targets{.05,.10,.20,.30};
using F24=std::array<double,24>;
F24 control_features(const Vec &v, const U *obs,int cx,int cy,int cz) {
    double op[3]{};
    int end;
    bool multi=v[16]!=0;
    end=multi?16:32;
    for(int h=3;h<=5;h++)for(int x=cx-4;x<=cx+4;x++){
        if(x>=end)continue;
        unsigned sum[3]{};
        for(int y=cy-6;y<=cy+6&&y<end;y++){
            int i=((cz+h)*32+y)*32+x;
            sum[0]+=obs[2*N+i];
            sum[1]+=obs[i];
            sum[2]+=obs[N+i];
        }
        for(int k=0;k<3;k++)op[k]+=(1-std::exp(-.35*sum[k]/65535.))/27.;
    }
    double delta=op[2]-op[1], pk=v[1], r=v[50], spread=v[26];
    return {pk,r,v[2],op[2],delta,v[5],v[6],v[3],v[4],v[51],spread,op[0],
            op[2]-op[0],v[48],v[49],op[2]/pk,op[2]/r,op[2]/v[17],delta/op[2],
            std::log(v[17]),std::log(pk),std::log(op[2]),std::log(v[3]),std::log(spread)};
}
template<class C> void read(std::istream &f,C &data){
    f.read(reinterpret_cast<char*>(data.data()),data.size()*sizeof(data[0]));
    check(f.good(),"invalid model");
}
struct Control {
    F24 mu,sd;
    std::array<double,26> w;
    vector<double> anchors=vector<double>(60*24),alpha=vector<double>(60*17);
    explicit Control(std::istream &f){
        read(f,mu);read(f,sd);read(f,w);read(f,anchors);read(f,alpha);
    }
    Scores predict(F24 x) const{
        double pk=x[0];
        for(int j=0;j<24;j++)x[j]=(x[j]-mu[j])/sd[j];
        Scores p{};
        for(int i=0;i<60;i++){
            double d=0,h=0;
            for(int j=0;j<24;j++){
                double a=anchors[i*24+j],v=x[j]-a;
                d+=v*v*w[j];h+=a*x[j]*w[j];
            }
            double k=std::exp(-d)+w[24]*h+11;
            for(int j=0;j<17;j++)p[j]+=k*alpha[i*17+j];
        }
        for(auto &v:p)v*=pk;
        return p;
    }
};
struct Kernel {
    int scale,n;
    double base;
    Vec w;
    vector<double> rows,coeff;
    std::array<double,16> avg;
    explicit Kernel(std::istream &f){
        std::array<double,3> header;read(f,header);
        scale=int(header[0]);base=header[1];n=int(header[2]);
        check(n>0&&n<=150,"invalid number of rows");
        read(f,w);rows.resize(n*dim);coeff.resize(n*16);
        read(f,rows);read(f,avg);read(f,coeff);
    }
    Scores predict(const Vec &x, const Scores &raw)const{
        Scores p{};
        for(int j=0;j<16;j++)p[j]=avg[j];
        for(int i=0;i<n;i++){
            double d=0;
            for(int j=0;j<dim;j++)if(w[j]!=0){
                double v=(x[j]-rows[i*dim+j])*w[j];d+=v*v;
            }
            double k=std::exp(-d)+1;
            for(int j=0;j<16;j++)p[j]+=k*coeff[i*16+j];
        }
        for(int j=0;j<16;j++)p[j]=p[j]*x[scale]+base*raw[j];
        return p;
    }
};
int pick(const Scores &v,double target){
    int d=0;
    for(int j=1;j<17;j++)if(std::abs(v[j]-target)<=std::abs(v[d]-target))d=j;
    return d;
}
double gap(const Scores &v,double target){
    int best=pick(v,target);
    double rival=1e10;
    for(int j=0;j<17;j++)if(j!=best)rival=std::min(rival,std::abs(v[j]-target));
    return rival-std::abs(v[best]-target);
}
// Read eight high bits of each scalar predicted drop and compare intervals.
// This guarantees the same choice as reading full scalar precision if it
// settles the choice. It does not bound simulator error.
int shave(const Scores &v,double target,bool &certified){
    constexpr double width=1./256;
    double lo[17],hi[17];
    int best=0;
    for(int j=0;j<17;j++){
        double lower=std::floor(v[j]/width)*width,upper=lower+width;
        lo[j]=std::max({0.,lower-target,target-upper});
        hi[j]=std::max(std::abs(lower-target),std::abs(upper-target));
        if(hi[j]<=hi[best])best=j;
    }
    certified=true;
    for(int j=0;j<17;j++)if(j!=best&&lo[j]<=hi[best])certified=false;
    return certified ? best : pick(v,target);
}
struct Result{
    Scores raw,control,cheap,full,answer;
    int delay,stage,bits;
    double margin;
};
struct Engine{
    Model field;
    std::ifstream params;
    Control control;
    vector<Kernel> model;
    Work work{Q,false};
    Engine(const char *w,const char *p):field(w),params(p,std::ios::binary),control(params){
        for(int i=0;i<6;i++)model.emplace_back(params);
        check(params.peek()==EOF,"unused parameters");
    }
    Result ask(Seed &seed,const std::array<int,Q> &ids,int cx,int cy,int cz,double target,double threshold,int mode){
        direct_seed(seed.ptr,work.restored.data());
        const U *a=work.restored.data(),*b=a+N,*init=b+N;
        const Scores zero{};
        Vec x=summarize(init,a,b,std::any_of(init+N,init+2*N,[](U v){return v!=0;}),cx,cy,cz);
        Result r{};
        r.control=control.predict(control_features(x,a,cx,cy,cz));
        if(mode==2) {
            work.predict(field,ids.data(),Q,false);
            auto op=opacity(work.out.data());
            for(int d=0;d<17;d++)r.raw[d]=op[16]-op[d];
            r.answer=r.raw;r.delay=pick(r.answer,target);return r;
        }
        if(mode==3){r.answer=r.control;r.delay=pick(r.answer,target);return r;}
        for(int i=0;i<3;i++){
            auto v=model[i].predict(x,zero);
            for(int d=0;d<17;d++)r.cheap[d]+=v[d]/6;
        }
        for(int d=0;d<17;d++)r.cheap[d]+=r.control[d]/2;
        r.margin=gap(r.cheap,target);
        r.answer=r.cheap;
        if(mode==1||r.margin<=threshold){
            r.stage=1;
            work.predict(field,ids.data(),Q,false);
            auto op=opacity(work.out.data());
            for(int d=0;d<17;d++)r.raw[d]=op[16]-op[d];
            for(int d=0;d<16;d++)x[64+d]=r.raw[d];
            x[80]=op[16];
            for(int h=0;h<3;h++){
                double effect=0;
                for(int i=0;i<9;i++){
                    int s0=0,s1=0;
                    for(int j=0;j<13;j++){
                        int k=(h*9+i)*13+j;
                        s0+=work.out[k];s1+=work.out[16*Q+k];
                    }
                    effect+=std::exp(-.35*s0/65535.)-std::exp(-.35*s1/65535.);
                }
                x[81+h]=effect/9;
            }
            for(int i=3;i<6;i++){
                const auto v=model[i].predict(x,r.raw);
                for(int d=0;d<17;d++)r.full[d]+=v[d]/3;
            }
            for(int d=0;d<17;d++)r.answer[d]=.75*r.cheap[d]+.25*r.full[d];
        }
        bool cert=false;
        r.delay=shave(r.answer,target,cert);
        r.bits=cert?8:64;
        return r;
    }
};
int main(int argc,char **argv){
    check(argc==8,"decide fieldweights readout root group reps threshold output");
    check(BLASSetThreading(BLAS_THREADING_SINGLE_THREADED)==0,"BLAS");
    Engine engine(argv[1],argv[2]);
    bool dev=std::string(argv[4])=="D";
    int count=dev?10:60,first=dev?130:140,reps=std::stoi(argv[5]);
    double threshold=std::stod(argv[6]);
    std::ofstream pred(std::string(argv[7])+"/predictions.csv"),times(std::string(argv[7])+"/timings.csv");
    pred<<std::setprecision(17)<<"sid,target,mode,delay,drop,choice,stage,bits,margin\n";
    times<<std::setprecision(10)<<"sid,target,mode,trial,ms,choice,stage,bits\n";
    for(int base:{first,first+100})for(int sid=base;sid<base+count;sid++){
        std::ifstream f(std::string(argv[3])+"/"+std::to_string(sid)+"-keep/density.u16",std::ios::binary);
        Seed seed(f,sid>=200,true);
        auto ids=seed.view();
        int cz=ids[0]/1024-3,cy=(ids[0]/32)%32+6,cx=ids[0]%32+4;
        for(double goal:targets){
            std::array<Result,4> reference;
            for(int t=-2;t<reps;t++)for(int m=0;m<4;m++){
                int mode=(m+t+4)%4;
                auto start=Clock::now();
                Result r=engine.ask(seed,ids,cx,cy,cz,goal,threshold,mode);
                double elapsed=ms(start,Clock::now());
                if(t==-2){
                    reference[mode]=r;
                    for(int d=0;d<17;d++)
                        pred<<sid<<','<<goal<<','<<mode<<','<<d<<','<<r.answer[d]<<','<<r.delay<<','<<r.stage<<','<<r.bits<<','<<r.margin<<'\n';
                }else check(r.answer==reference[mode].answer&&r.delay==reference[mode].delay,"nondeterministic query");
                if(t>=0)times<<sid<<','<<goal<<','<<mode<<','<<t<<','<<elapsed<<','<<r.delay<<','<<r.stage<<','<<r.bits<<'\n';
            }
        }
    }
    check(pred.good()&&times.good(),"output failed");
}
