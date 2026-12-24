#include "fluid.hpp"
#include "full.hpp"
#include "learn.hpp"
#include <iomanip>
#include <fstream>
#include <filesystem>

using namespace prism;
namespace fs=std::filesystem;
double ms(Clock::time_point a){return std::chrono::duration<double,std::milli>(Clock::now()-a).count();}
void train(const fs::path &file) {
    Local sim;
    std::ofstream out(file);out<<std::setprecision(17);
    out<<"id,water";
    for(int j=0;j<nf;j++)out<<",f"<<j;for(int d=0;d<=steps;d++)out<<",v"<<d;out<<"\n";
    for(bool water:{false,true})for(int id=2000;id<2640;id++){
        auto s=scene(id,64,water);
        auto read=[&](Point p){return s.at(p);};
        auto x=features(s,read);auto v=sim.shared(s,read);
        out<<id<<","<<water;for(auto z:x)out<<","<<z;for(auto z:v)out<<","<<z;out<<"\n";
    }
}
void denseCheck(const fs::path &dir) {
    Local local;
    Full full(40);
    std::ofstream out(dir/"dense.csv");out<<std::setprecision(10)<<"id,water,dense_ms,local_ms,exact,max_velocity,max_eigen,min_temperature,max_temperature,max_compression\n";
    for(bool water:{false,true})for(int id=9000;id<9008;id++){
        Scene s=scene(id,40,water);
        auto read=[&](Point p){return s.at(p);};
        full.initial(read);
        auto start=Clock::now();auto ref=full.all(s);auto denseMs=ms(start);
        start=Clock::now();auto result=local.shared(s,read);auto localMs=ms(start);
        if(ref!=result)throw std::runtime_error("dense query mismatch");
        PhysicalAudit audit;
        auto checked=full.all(s,&audit);
        if(checked!=ref||audit.maxEigen>1.25f)throw std::runtime_error("wave-speed bound violated");
        out<<id<<','<<water<<','<<denseMs<<','<<localMs<<",1,"<<audit.maxSpeed<<','<<audit.maxEigen<<','<<audit.minTemperature<<','<<audit.maxTemperature<<','<<audit.maxCompression<<'\n';
    }
}
void physics(const fs::path &dir){
    Full full(32);
    Scene s{};s.water=true;s.body=false;s.source={16,16,16};
    // Independent analytic periodic acoustic mode with known speed.
    // Record Fourier phase (density and momentum in phase).
    std::ofstream out(dir/"acoustic.csv");
    out<<"water,tick,density_cos,density_sin,mass,gas_mass,thermal_mass,smoke_mass\n"<<std::setprecision(17);
    constexpr double pi=3.141592653589793;
    for(bool water:{false,true}){
        s.water=water;
        float c=water?1.f:std::sqrt(ca2);
        float rho=water?1.f:rhoAir;
        full.initial([&](Point p){
            float a=.0005f*std::cos(float(2*pi*p.x/32));
            float d=rho*(1+a);
            Cell q=water?Cell{{d,0,0,0},{d*c*a,0,0,0}}:Cell{{0,d,.1f*d,d},{d*c*a,0,0,0}};
            return q;
        });
        full.a=full.seed;
        for(int t=0;t<=48;t++){
            auto mass=full.mass();
            double re=0,im=0;
            for(int x=0;x<32;x++){
                float d=total(full.a[full.index({x,16,16})].q);
                double a=d/rho-1.;
                re+=a*std::cos(2*pi*x/32);im+=a*std::sin(2*pi*x/32);
            }
            out<<water<<','<<t<<','<<re/16<<','<<im/16<<','<<mass[0]<<','<<mass[1]<<','<<mass[3]<<','<<mass[2]<<'\n';
            if(t<48)full.advance(s,false);
        }
    }
    // Contact-advection and tracer mass test with true 1000:1 density contrast,
    // both phases initially in pressure equilibrium on a periodic tank.
    s.water=true;
    full.initial([&](Point p){
        float phi=(p.z>=8&&p.z<20)?1.f:0.f;
        float water=phi,gas=rhoAir*(1-phi);
        return Cell{{water,gas,0,gas},{(water+gas)*.025f,0,0,0}};
    });
    full.a=full.seed;
    auto m=full.mass();
    for(int t=0;t<48;t++)full.advance(s,false);
    auto end=full.mass();
    std::ofstream o(dir/"conservation.txt");o<<std::setprecision(15);
    for(int i=0;i<4;i++)o<<i<<' '<<m[i]<<' '<<end[i]<<' '<<end[i]-m[i]<<'\n';
    PhysicalAudit audit;for(auto &p:full.a)audit.observe(p);
    o<<"interface max compression "<<audit.maxCompression<<" max speed "<<audit.maxSpeed<<" max eigen "<<audit.maxEigen<<"\n";
}
void benchmark(const fs::path &dir,const std::string &weightsRoot){
    Local solver;
    std::ofstream results(dir/"decisions.csv"),latency(dir/"timings.csv");
    results<<"id,water,size,target,raw,exact,unique,feasible,learned,learned_error";
    for(int d=0;d<=steps;d++)results<<",v"<<d;
    for(int d=0;d<=steps;d++)results<<",p"<<d;
    results<<"\n"<<std::setprecision(10);
    latency<<"id,water,size,method,trial,ms,choice\n"<<std::setprecision(10);
    for(bool water:{false,true}){
        Regressor learner(weightsRoot+(water?"/water.f64":"/smoke.f64"));
        for(int i=0;i<1024;i++){
            int id=10000+i;
            int size=std::array<int,4>{40,128,512,2048}[i%4];
            auto s=scene(id,size,water);
            auto read=[&](Point p){return s.at(p);};
            auto raw=learner.predict(features(s,read));
            auto ref=solver.all(s,read);
            auto exact=solver.shared(s,read);
            if(exact!=ref)throw std::runtime_error("independent query mismatch");
            int winner=choose(ref,s.target),learned=choose(raw,s.target);
            s.remoteVariant=17;
            if(solver.shared(s,read)!=ref)throw std::runtime_error("outside world changed result");
            Scores sorted=ref;std::sort(sorted.begin(),sorted.end());
            int unique=int(std::unique(sorted.begin(),sorted.end())-sorted.begin());
            bool feasible=s.target>=*std::min_element(ref.begin(),ref.end())&&s.target<=*std::max_element(ref.begin(),ref.end());
            results<<id<<','<<water<<','<<size<<','<<s.target<<','<<learned<<','<<winner<<','<<unique<<','<<feasible<<','<<(learned==winner)<<','<<std::abs(ref[learned]-s.target)-std::abs(ref[winner]-s.target);
            for(auto v:ref)results<<','<<v;for(auto v:raw)results<<','<<v;results<<'\n';
            // All query inputs and all 17 scores. Learning is an additional
            // proposal. The exact local method verifies it and replaces
            // an incorrect decision, because no learned physics bound exists.
            for(int rep=-2;rep<4;rep++)for(int pos=0;pos<4;pos++){
                int method=(rep+pos+2+i)%4;
                auto start=Clock::now();Scores v;int choice;
                if(method==0)v=solver.all(s,read);
                if(method==1)v=solver.shared(s,read);
                if(method==2)v=learner.predict(features(s,read));
                if(method==3){
                    auto propose=learner.predict(features(s,read));
                    int suggested=choose(propose,s.target);
                    v=solver.shared(s,read);
                    // Validated proposal can only survive if it is the exact winner.
                    int verified=choose(v,s.target);
                    choice=suggested==verified?suggested:verified;
                }else choice=choose(v,s.target);
                double elapsed=ms(start);
                if(method!=2 && (v!=ref||choice!=winner))throw std::runtime_error("timed exact mismatch");
                if(method==2 && choice!=learned)throw std::runtime_error("timed learned mismatch");
                if(rep>=0)latency<<id<<','<<water<<','<<size<<','<<method<<','<<rep<<','<<elapsed<<','<<choice<<'\n';
            }
        }
    }
}
void resident(const fs::path &dir){
    Local solver;
    std::ofstream out(dir/"resident.csv");
    out<<"id,water,size,bytes,trial,ms,choice\n"<<std::setprecision(10);
    for(int size:{40,128,256})for(bool water:{false,true}){
        // Store the whole world in memory. Two far-distinct states sit
        // in this field, but only the exact local values are read per query.
        for(int i=0;i<4;i++){
            auto s=scene(12000+i,size,water);
            size_t n=size_t(size)*size*size;
            std::vector<Cell> states(n);
            auto index=[&](Point p){return (size_t(p.z)*size+p.y)*size+p.x;};
            for(int z=0;z<size;z++)for(int y=0;y<size;y++)for(int x=0;x<size;x++)
                states[index({x,y,z})]=s.at({x,y,z});
            auto read=[&](Point p){return states[index(p)];};
            auto generated=[&](Point p){return s.at(p);};
            auto ref=solver.shared(s,generated);
            if(solver.shared(s,read)!=ref)throw std::runtime_error("resident mismatch");
            for(int rep=-2;rep<16;rep++){
                auto start=Clock::now();auto v=solver.shared(s,read);int choice=choose(v,s.target);double elapsed=ms(start);
                if(v!=ref)throw std::runtime_error("resident mismatch");
                if(rep>=0)out<<s.id<<','<<water<<','<<size<<','<<n*sizeof(Cell)<<','<<rep<<','<<elapsed<<','<<choice<<'\n';
            }
        }
    }
}
int main(int argc,char **argv){
    if(argc<3)throw std::runtime_error("bench train|dense|physics|resident|test output [weights]");
    std::string mode=argv[1];fs::path dir=argv[2];
    if(mode=="train")train(dir);
    else{
        fs::create_directories(dir);
        if(mode=="dense")denseCheck(dir);
        else if(mode=="physics")physics(dir);
        else if(mode=="resident")resident(dir);
        else if(mode=="test"&&argc==4)benchmark(dir,argv[3]);
        else throw std::runtime_error("unknown mode");
    }
}
