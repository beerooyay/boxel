#include "fluid.hpp"
using namespace prism;
int main(){
    Local l;
    for(bool water:{true,false})for(int i=0;i<100;i++){
        Scene s=scene(1000+i,64,water);
        auto read=[&](Point p){return s.at(p);};
        auto start=Clock::now();auto a=l.shared(s,read);
        auto ms=std::chrono::duration<double,std::milli>(Clock::now()-start).count();
        auto b=l.all(s,read);
        if(a!=b)throw std::runtime_error("shared mismatch");
        std::cout<<water<<","<<s.id<<","<<ms<<","<<s.target<<","<<choose(a,s.target);
        for(auto v:a)std::cout<<","<<v;
        std::cout<<"\n";
    }
}
