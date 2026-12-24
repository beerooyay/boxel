#include "runner.hpp"
#include <fstream>
#include <iomanip>
#include <filesystem>
using namespace prism;
namespace fs=std::filesystem;
double ms(Clock::time_point t){return std::chrono::duration<double,std::milli>(Clock::now()-t).count();}
int main(int argc,char**argv){
    if(argc!=2)throw std::runtime_error("tight folder");
    fs::path dir=argv[1];fs::create_directories(dir);
    std::ofstream results(dir/"decisions.csv"),timing(dir/"timings.csv");
    results<<"water,id,size,probe_count,target,winner,feasible,updates";
    for(int d=0;d<=steps;d++)results<<",v"<<d;results<<"\n"<<std::setprecision(10);
    timing<<"water,id,size,probe_count,method,trial,ms,choice\n"<<std::setprecision(10);
    for(int radius:{1,2}){
        tight::Runner solver(radius);
        wide::Runner previous(radius);
        for(bool water:{false,true})for(int i=0;i<(radius==1?512:256);i++){
            int id=radius==1?24000+i:26000+i;
            int size=std::array<int,4>{48,128,512,2048}[i%4];
            auto s=scene(id,size,water);
            auto clamp=[&](int q){return std::clamp(q,previous.cone.reach+1,size-previous.cone.reach-2);};
            s.observer={clamp(s.observer.x),clamp(s.observer.y),clamp(s.observer.z)};
            s.source=s.observer;
            float u=float(i%31)/30;
            if(!water)s.target=radius==1?.7026f*s.smoke+.0067f*u:.5324f*s.smoke+.0015f*u;
            else s.target=radius==1? s.flowZ+.0011f+.0023f*u:s.flowZ+.0008f+.00083f*u;
            auto read=[&](Point p){return wide::swirl(s,p);};
            auto ref=previous.ref(s,read);
            auto shared=previous.query(s,read);
            auto tight=solver.query(s,read);
            if(ref!=shared||ref!=tight)throw std::runtime_error("tight exact mismatch");
            int choice=choose(ref,s.target);
            bool feasible=s.target>=*std::min_element(ref.begin(),ref.end())&&s.target<=*std::max_element(ref.begin(),ref.end());
            results<<water<<','<<id<<','<<size<<','<<solver.cone.probes.size()<<','<<s.target<<','<<choice<<','<<feasible<<','<<solver.updates();
            for(float v:ref)results<<','<<v;results<<'\n';
            for(int rep=-2;rep<3;rep++)for(int pos=0;pos<2;pos++){
                int method=(i+rep+pos+2)%2;
                auto start=Clock::now();auto v=method?solver.query(s,read):previous.query(s,read);
                int winner=choose(v,s.target);double elapsed=ms(start);
                if(v!=ref||choice!=winner)throw std::runtime_error("tight timed mismatch");
                if(rep>=0)timing<<water<<','<<id<<','<<size<<','<<solver.cone.probes.size()<<','<<method<<','<<rep<<','<<elapsed<<','<<winner<<'\n';
            }
        }
    }
}
