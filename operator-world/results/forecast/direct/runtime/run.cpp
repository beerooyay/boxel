// Read the same three observed u16 planes as ../../eval/native.rs.
// The sole optional benchmark mode times from a compressed Prism checkpoint.
#include <Accelerate/Accelerate.h>
#include <arm_neon.h>
#include "fast_features.h"
#include <array>
#include <chrono>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <numeric>
#include <stdexcept>
#include <string>
#include <vector>
using std::vector;
using U = uint16_t;
using Clock = std::chrono::steady_clock;
constexpr int N=32768, Q=351, B=352, Actions=17, T=16;
using Scores = std::array<double,Actions>;
extern "C" void* checkpoint(const U*);
extern "C" void direct_seed(const void*,U*);
extern "C" void drop_seed(void*);
void check(bool ok, const char *msg) {
    if (!ok) throw std::runtime_error(msg);
}
bool flag(const std::string &s){
    check(s=="true" || s=="false","expected true or false");
    return s=="true";
}
double ms(Clock::time_point a, Clock::time_point b){
    return std::chrono::duration<double,std::milli>(b-a).count();
}

// All stored matrices are [outputs, inputs] in the PyTorch parameter file.
struct Linear {
    vector<float> w,b;
    int in,out;
    Linear(int n,int m):w(m*n),b(m),in(n),out(m){}
    void read(std::istream &f){
        vector<float> raw(w.size());
        f.read((char*)raw.data(),raw.size()*4);
        f.read((char*)b.data(),b.size()*4);
        for(int j=0;j<in;++j) for(int i=0;i<out;++i) w[j*out+i]=raw[i*in+j];
    }
    void multiply(const float *x, float *y, int count=B) const {
        cblas_sgemm(CblasRowMajor,CblasNoTrans,CblasNoTrans,
                    count,out,in,1.f,x,in,w.data(),out,0.f,y,out);
    }
    void relu(const float *x,float *y) const {
        multiply(x,y);
        for(int r=0;r<B;++r){
            for(int j=0;j<out;++j) y[j]=std::max(0.f,y[j]+b[j]);
            y+=out;
        }
    }
};

struct Model {
    Linear first{256,128},second{128,128},third{128,128},trunk{128,64},head{64,T};
    float embed[Actions][64];
    float delay[64][20];
    explicit Model(const char *file){
        std::ifstream f(file,std::ios::binary);
        first.read(f);second.read(f);third.read(f);trunk.read(f);
        f.read((char*)embed,sizeof(embed));
        head.read(f);
        for(int j=0;j<64;++j) for(int d=0;d<20;++d)
            delay[j][d]=embed[std::min(d,16)][j];
        check(f.good() && f.peek()==EOF,"bad weights");
    }
};

struct Seed {
    vector<U> data=vector<U>(N*4);
    void* ptr=nullptr;
    Seed(std::istream &f,bool multi,bool history){
        f.read((char*)(data.data()+2*N),N*2);
        if(history) f.seekg(13*N*2,std::ios::cur);
        f.read((char*)data.data(),N*4);
        check(f.good() && (history || f.peek()==EOF),"bad observed volumes");
        for(int i=0;i<N;++i)
            data[3*N+i]=multi && (i%32>=16 || (i/32)%32>=16) ? data[2*N+i]:0;
        ptr=checkpoint(data.data());
    }
    Seed(const Seed&)=delete;
    ~Seed(){ drop_seed(ptr); }
    std::array<int,Q> view() const{
        std::array<int,Q> ids{};
        double sum=0,x=0,y=0,z=0;
        for(int i=0;i<N;++i) {
            double v=data[2*N+i]-data[3*N+i];
            sum+=v;x+=v*(i%32);y+=v*((i/32)%32);z+=v*(i/1024);
        }
        check(sum>0,"empty source");
        int cx=std::lrint(x/sum),cy=std::lrint(y/sum),cz=std::lrint(z/sum);
        check(cx>=4 && cx<=27 && cy>=6 && cy<=25 && cz+5<32,"probe outside grid");
        int k=0;
        for(int h=cz+3;h<=cz+5;++h)
            for(int i=cx-4;i<=cx+4;++i)
                for(int j=cy-6;j<=cy+6;++j) ids[k++]=h*1024+j*32+i;
        return ids;
    }
};

struct Work {
    vector<U> restored=vector<U>(4*N);
    vector<int> sites=vector<int>(N);
    vector<float> f;
    vector<float> x=vector<float>(B*256), a=vector<float>(B*128), b=vector<float>(B*128);
    vector<float> h=vector<float>(B*64);
    vector<float> aug=vector<float>(B*Actions*64),y=vector<float>(B*Actions*T);
    vector<U> out;
    Work(int n,bool all):f(n*256),out(n*Actions*(all ? T:1)){}
    // With only the final frame requested, the 17 readouts can be
    // accumulated over channels without forming 17 copies of the trunk.
    void last(const Model &model,const int *ids,int count,int start,int n){
        const U *source=restored.data()+2*N,*bg=source+N;
        for(int i=0;i<n;++i) {
            float32x4_t sum[5]{};
            for(int j=0;j<64;++j) {
                float32x4_t x=vdupq_n_f32(h[i*64+j]);
                float weight=model.head.w[j*T+15];
                #pragma clang loop unroll(full)
                for(int r=0;r<5;++r) {
                    auto value=vaddq_f32(x,vld1q_f32(model.delay[j]+r*4));
                    sum[r]=vfmaq_n_f32(sum[r],vmaxq_f32(value,vdupq_n_f32(0)),weight);
                }
            }
            int index=sites[start+i],id=ids[index];
            uint16_t vals[20];
            #pragma clang loop unroll(full)
            for(int r=0;r<5;++r) {
                auto p=vaddq_f32(sum[r],vdupq_n_f32(model.head.b[15]));
                auto u=vcvtnq_u32_f32(vmulq_n_f32(p,65535.f));
                vst1_u16(vals+r*4,vqmovn_u32(u)); // Saturating, nearest-even
            }
            for(int d=0;d<Actions;++d)
                out[d*count+index]=std::max(d==16?source[id]:bg[id],vals[d]);
        }
    }
    void predict(const Model &model,const int *ids,int count,bool all){
        const U *obs=restored.data(),*source=obs+2*N,*bg=obs+3*N;
        fast_features(obs,obs+N,source,bg,ids,count,f.data());
        int used=0;
        // A zero flag at feature 255 forces every output to zero, even
        // for a nonzero template. This gate is part of the trained model.
        std::fill(out.begin(),out.end(),0);
        for(int i=0;i<count;++i) if(f[i*256+255]!=0) sites[used++]=i;
        for(int start=0;start<used;start+=B){
            int n=std::min(used-start,B);
            for(int i=0;i<n;++i)
                std::copy_n(f.data()+sites[start+i]*256,256,x.data()+i*256);
            // Every call has identical dimensions. Inactive padding is ignored.
            model.first.relu(x.data(),a.data());
            model.second.relu(a.data(),b.data());
            model.third.relu(b.data(),a.data());
            model.trunk.multiply(a.data(),h.data());
            for(int i=0;i<B;++i) for(int j=0;j<64;++j) h[i*64+j]+=model.trunk.b[j];
            if(!all){
                last(model,ids,count,start,n);
                continue;
            }
            for(int d=0;d<Actions;++d) {
                float *z=aug.data()+d*B*64;
                for(int i=0;i<B;++i) for(int j=0;j<64;++j)
                    z[i*64+j]=std::max(h[i*64+j]+model.embed[d][j],0.f);
            }
            model.head.multiply(aug.data(),y.data(),B*Actions);
            for(int d=0;d<Actions;++d) for(int k=0;k<T;++k){
                bool on=d>k;
                const float *v=y.data()+(on?16:d)*B*T+k;
                const U *floor=on ? source:bg;
                U *dst=out.data()+(d*T+k)*count;
                for(int i=0;i<n;++i){
                    int index=sites[start+i];
                    float p=std::clamp(v[i*T]+model.head.b[k],0.f,1.f);
                    dst[index]=std::max(floor[ids[index]],U(std::lrintf(p*65535.f)));
                }
            }
        }
    }
};

Scores opacity(const U *values){
    Scores scores{};
    for(double &s:scores) {
        for(int i=0;i<27;++i) {
            unsigned sum=0;
            for(int j=0;j<13;++j) sum+=*values++;
            s+=1.-std::exp(-.35*double(sum)/65535.);
        }
        s/=27.;
    }
    return scores;
}

void emit(const Model &model,bool multi,bool all){
    Seed seed(std::cin,multi,false);
    Work work(N,all);
    vector<int> ids(N);
    std::iota(ids.begin(),ids.end(),0);
    direct_seed(seed.ptr,work.restored.data());
    check(work.restored==seed.data,"seed mismatch");
    work.predict(model,ids.data(),N,all);
    std::cout.write((char*)work.out.data(),work.out.size()*2);
    check(bool(std::cout),"output error");
}

void bench(const Model &model,const std::string &root,const std::string &group,
           int reps,const char *path,const char *sample_path) {
    check(group=="B" || group=="D","expected B or D");
    check(reps>=2 && reps%2==0,"use an even repetition count");
    int first=group=="D" ? 130 : 110;
    std::ofstream pred(path);
    std::ofstream dump;
    if(sample_path) dump.open(sample_path,std::ios::binary);
    pred.precision(17);
    pred<<"sid,delay,opacity_pred\n";
    std::cout<<"sid,trial,position,method,wall_ms,restore_ms,predict_ms,score_ms,mismatches\n";
    vector<int> ids(N);
    std::iota(ids.begin(),ids.end(),0);
    Work view(Q,false),volume(N,false),reference(N,true);
    for(int s=first;s<first+10;++s) for(int sid:{s,s+100}){
        std::ifstream f(root+"/"+std::to_string(sid)+"-keep/density.u16",std::ios::binary);
        Seed seed(f,sid>=200,true);
        auto query=seed.view();
        direct_seed(seed.ptr,reference.restored.data());
        check(reference.restored==seed.data,"seed mismatch");
        reference.predict(model,ids.data(),N,true);
        vector<float> raw(N*256);
        features(seed.data.data(),seed.data.data()+N,seed.data.data()+2*N,seed.data.data()+3*N,
                 ids.data(),N,raw.data());
        check(reference.f==raw,"feature mismatch");
        std::array<U,Q*Actions> expected{},samples{};
        for(int d=0;d<Actions;++d) for(int k=0;k<Q;++k)
            expected[d*Q+k]=reference.out[(d*T+15)*N+query[k]];
        if(sample_path){
            int scene=sid<200 ? sid-first:sid-first-100+10;
            dump.seekp(scene*sizeof(expected));
            dump.write((const char*)expected.data(),sizeof(expected));
            check(bool(dump),"sample output error");
        }
        Scores truth=opacity(expected.data());
        for(int d=0;d<Actions;++d) pred<<sid<<','<<d<<','<<truth[d]<<'\n';
        for(int r=-2;r<reps;++r) for(int position=0;position<2;++position) {
            bool full=(r+position+sid)%2;
            Work &work=full ? volume:view;
            auto start=Clock::now();
            direct_seed(seed.ptr,work.restored.data());
            auto decoded=Clock::now();
            work.predict(model,full ? ids.data():query.data(),full ? N:Q,false);
            auto predicted=Clock::now();
            if(full) for(int d=0;d<Actions;++d) for(int k=0;k<Q;++k)
                samples[d*Q+k]=work.out[d*N+query[k]];
            auto values=full ? samples.data():work.out.data();
            Scores scores=opacity(values);
            auto end=Clock::now();
            check(std::equal(expected.begin(),expected.end(),values),"queried density mismatch");
            check(truth==scores,"opacity mismatch");
            if(r>=0) std::cout<<sid<<','<<r+1<<','<<position<<','<<(full?"all":"view")
                <<','<<ms(start,end)<<','<<ms(start,decoded)<<','<<ms(decoded,predicted)
                <<','<<ms(predicted,end)<<",0\n";
        }
    }
    check(bool(pred),"prediction output error");
}

int main(int argc,char** argv){
    check(BLASSetThreading(BLAS_THREADING_SINGLE_THREADED)==0,"single threaded BLAS unavailable");
    if((argc==7||argc==8) && std::string(argv[1])=="--bench")
        bench(Model(argv[2]),argv[3],argv[4],std::stoi(argv[5]),argv[6],argc==8?argv[7]:nullptr);
    else if(argc==4) emit(Model(argv[1]),flag(argv[2]),flag(argv[3]));
    else throw std::runtime_error("run weights.f32 multi all_frames OR run --bench weights.f32 root B|D reps predictions.csv [samples.u16]");
}
