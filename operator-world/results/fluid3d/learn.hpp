#pragma once
#include "fluid.hpp"
#include <fstream>
namespace prism {
constexpr int nf=18;
constexpr int terms=1+nf+nf*(nf+1)/2;
using Features=std::array<double,nf>;
template<class Read>
Features features(const Scene&s,Read read){
    // Inputs include only the initial probe neighborhood and known source control.
    Features f{};
    double vol=0,vel=0,thermal=0,smoke=0,radial=0,maxphase=0,vel2=0;
    double phaseUp=0,phaseDown=0,smokeUp=0,smokeDown=0;
    for(int z=-2;z<=2;z++)for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
        auto p=prepare(read(s.observer+Point{x,y,z}));
        double phase=p.q.material[0],q=p.q.material[2]*invRhoAir;
        vol+=phase;vel+=p.velocityPressure[2];thermal+=p.q.material[3]*invRhoAir;smoke+=q;
        radial+=q*(x*x+y*y+z*z);
        maxphase=std::max(maxphase,phase);
        vel2+=p.velocityPressure[0]*p.velocityPressure[0]+p.velocityPressure[1]*p.velocityPressure[1]+p.velocityPressure[2]*p.velocityPressure[2];
        if(z>0){phaseUp+=phase;smokeUp+=q;}
        if(z<0){phaseDown+=phase;smokeDown+=q;}
    }
    auto center=prepare(read(s.observer)),px=prepare(read(s.observer+Point{1,0,0})),pz=prepare(read(s.observer+Point{0,0,1}));
    f={s.force,s.buoyancy,observable(center,s.water),observable(px,s.water),observable(pz,s.water),
       vol/125,vel/125,thermal/125,smoke/125,radial/125,maxphase,vel2/125,
       phaseUp/50,phaseDown/50,smokeUp/50,smokeDown/50,center.velocityPressure[0],center.velocityPressure[1]};
    return f;
}
struct Regressor {
    Features mean,invstd;
    std::array<double,terms*(steps+1)> weights;
    explicit Regressor(const std::string& path){
        std::ifstream f(path,std::ios::binary);
        f.read((char*)mean.data(),sizeof(mean));f.read((char*)invstd.data(),sizeof(invstd));f.read((char*)weights.data(),sizeof(weights));
        if(!f||f.peek()!=EOF)throw std::runtime_error("bad learned weights");
    }
    Scores predict(Features v)const{
        std::array<double,steps+1> out{};
        for(int j=0;j<nf;j++)v[j]=(v[j]-mean[j])*invstd[j];
        int term=0;
        auto add=[&](double a){for(int j=0;j<=steps;j++)out[j]+=a*weights[term*(steps+1)+j];term++;};
        add(1);for(double a:v)add(a);
        for(int i=0;i<nf;i++)for(int j=i;j<nf;j++)add(v[i]*v[j]);
        Scores s;for(int j=0;j<=steps;j++)s[j]=float(out[j]);
        return s;
    }
};
}
