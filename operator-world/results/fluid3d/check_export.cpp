#include "fluid.hpp"
#include <fstream>
#include <iomanip>
#include <filesystem>
using namespace prism;
int main(int argc,char **argv){
    std::filesystem::path dir=argv[1];
    std::filesystem::create_directories(dir);
    Local solver;
    std::ofstream config(dir/"cases.csv");
    config<<std::setprecision(17)<<"water,x,y,z,force,buoyancy,target";
    for(int d=0;d<17;d++)config<<",v"<<d;config<<"\n";
    for(bool water:{false,true}){
        auto s=scene(9450,40,water);
        const char *name=water?"water":"smoke";
        std::ofstream out(dir/(std::string(name)+".f32"),std::ios::binary);
        for(int z=0;z<40;z++)for(int y=0;y<40;y++)for(int x=0;x<40;x++){
            Cell q=s.at({x,y,z});
            static_assert(sizeof(Cell)==32);
            out.write((char*)&q,sizeof(q));
        }
        auto read=[&](Point p){return s.at(p);};
        auto ref=solver.shared(s,read);
        config<<water<<","<<s.observer.x<<","<<s.observer.y<<","<<s.observer.z<<","<<s.force<<","<<s.buoyancy<<","<<s.target;
        for(auto v:ref)config<<","<<v;
        config<<"\n";
    }
}
