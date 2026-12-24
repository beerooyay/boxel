#pragma once
#include <array>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <stdexcept>
#include <limits>
#include <vector>
#include <random>
#include <iostream>
#include <chrono>
#include <numeric>

namespace prism {
using Clock = std::chrono::steady_clock;
using Float4 = float __attribute__((ext_vector_type(4)));
constexpr int steps = 16;
constexpr int reach = steps+1; // three probes within one cell of center
constexpr float rhoAir = .001225f;
constexpr float invRhoAir = 1.f/rhoAir;
constexpr float cw2 = 1.f;
constexpr float ca2 = .053f;
constexpr float dt = .12f;
constexpr float fluxWeight = .5f*dt;
constexpr float dissipation = .5f*dt*1.25f; // local characteristic speed bound
constexpr float keepWeight = 1.f-6.f*dissipation;
struct Point { int x,y,z; };
inline Point operator+(Point a,Point b){return {a.x+b.x,a.y+b.y,a.z+b.z};}
inline Point operator-(Point a,Point b){return {a.x-b.x,a.y-b.y,a.z-b.z};}
inline int norm(Point p){return std::abs(p.x)+std::abs(p.y)+std::abs(p.z);}
inline bool operator==(Point a,Point b){return a.x==b.x&&a.y==b.y&&a.z==b.z;}
constexpr Point dirs[]={{-1,0,0},{1,0,0},{0,-1,0},{0,1,0},{0,0,-1},{0,0,1}};
struct Cell {
    // two partial mass densities, passive smoke mass, gas thermal mass.
    Float4 material;
    // three components of mixture momentum.
    Float4 momentum;
};
struct Prepared {
    Cell q;
    Float4 velocityPressure; // velocities x,y,z and pressure relative to reference
};
inline float total(const Cell &q){return q.material[0]+q.material[1];}
inline Prepared prepare(Cell q) {
    // A one-velocity barotropic mixture. At equilibrium both phases share
    // pressure. The closure uses a common relative compression of both
    // constituent volumes. Thermal gas volume scales with T/Tref.
    float rho=total(q), gasVolume=q.material[3]*invRhoAir;
    float volume=q.material[0]+gasVolume;
    float p=(volume-1.f)*(q.material[0]*cw2+q.material[1]*ca2)/volume;
    Float4 v=q.momentum/rho;
    v[3]=p;
    return {q,v};
}
struct Scene {
    int id,size;
    Point observer,source;
    bool water;
    float force, buoyancy, target, surface, slopeX,slopeY,phase,hot,smoke,flowX,flowY,flowZ;
    int remoteVariant=0;
    bool body=true;
    Cell at(Point p)const;
};
inline uint32_t hash(uint32_t a) {
    a ^= a >> 16; a *= 0x7feb352du; a ^= a >> 15; a *= 0x846ca68bu; return a^(a>>16);
}
inline float perturb(Point p,int id,int variant){
    uint32_t h=hash(uint32_t(p.x)*195599u+uint32_t(p.y)*351137u+uint32_t(p.z)*483611u+uint32_t(id)*198491317u+uint32_t(variant)*0x1234567u);
    return float(h&0xffff)/65535.f-.5f;
}
inline Cell Scene::at(Point p)const{
    // Material and incident flow are global fields, plus a local disturbance.
    // Coordinates are evaluated on demand. Distant state may be replaced
    // independently without modifying the observer's neighborhood.
    Point local=p-observer;
    float x=local.x,y=local.y,z=local.z;
    float noise=perturb(p,id,norm(local)>reach?remoteVariant:0);
    float vx=flowX+.004f*noise+.008f*std::sin(.18f*y+phase);
    float vy=flowY-.003f*noise+.006f*std::cos(.19f*x+phase);
    float vz=flowZ+.003f*std::sin(.24f*x+.15f*y+phase);
    float phi=0, temp=1, soot=0;
    Point rel=p-source;
    float r2=float(rel.x*rel.x+rel.y*rel.y+(rel.z+1)*(rel.z+1));
    float plume=std::exp(-r2*.085f);
    if(water) {
        float h=surface+slopeX*std::sin(.21f*x+phase)+slopeY*std::sin(.23f*y-phase);
        phi=std::clamp(.5f+h-z,0.0f,1.0f);
        vz+=.008f*plume;
    } else {
        temp=1+hot*plume;
        soot=smoke*plume;
        vz+=.020f*plume;
    }
    // Small pressure perturbations (low Mach); preserve density contrast.
    float compression=1+.00006f*noise;
    float liquid=phi*compression;
    float gas=rhoAir*(1-phi)/temp*compression;
    Float4 material={liquid,gas,gas*soot,gas*temp};
    float mass=liquid+gas;
    return {material,{mass*vx,mass*vy,mass*vz,0}};
}
inline Scene scene(int id,int size,bool water) {
    std::mt19937 r(unsigned(id)+12387191u+(water?0:129813u));
    auto random=[&](){return float(r()&0xffff)/65535.f;};
    // Keep a complete radius-17 neighborhood inside the domain.
    auto coord=[&](){return reach+1+int(r()%unsigned(size-2*(reach+1)));};
    Scene s{};
    s.id=id;s.size=size;s.water=water;
    // Center relative geometry may vary, and absolute location varies with world size.
    s.observer={coord(),coord(),coord()};s.source=s.observer;
    s.force=.003f+.004f*random();
    s.buoyancy=.005f+.004f*random();
    s.surface=.18f+.34f*random();
    s.slopeX=.21f+.18f*random();s.slopeY=.11f+.21f*random();
    s.phase=random()*6.28f;s.hot=.012f+.035f*random();s.smoke=.09f+.15f*random();
    s.flowX=.013f*(random()-.5f);s.flowY=.013f*(random()-.5f);
    s.flowZ=.008f*(random()-.5f);
    // Fixed from development distribution before any held-out outcomes.
    // Spring force response in water is an upward gauge velocity. For smoke
    // the observable is aerosol mass concentration in three neighboring cells.
    s.target=water? s.flowZ+s.force*(.20f+1.20f*random()): s.smoke*(.50f+.12f*random());
    return s;
}
inline Cell inject(Cell q,const Scene &s,bool active,bool source) {
    float mass=total(q);
    if(s.water){
        // gravity relative to the reference hydrostatic state, forcing a jet
        // at a submerged point of the free surface.
        if(s.body)q.momentum[2]-=.00020f*q.material[0];
        if(source&&active)q.momentum[2]+=s.force*mass;
    }else {
        // Thermal buoyancy with a passive soot tracer. Temperature affects
        // pressure through gas volume, and drives a vertical body force.
        if(s.body)q.momentum[2]+=s.buoyancy*(q.material[3]-q.material[1]);
        if(source&&active){
            q.material[2]+=.012f*q.material[1];
            q.material[3]+=.0015f*q.material[1];
            q.momentum[2]+=.002f*mass;
        }
    }
    return q;
}
inline Prepared update(const Prepared &c,const Prepared &xm,const Prepared &xp,
                       const Prepared &ym,const Prepared &yp,const Prepared &zm,const Prepared &zp,
                       const Scene &s,bool active,bool source) {
    // Global Rusanov (local explicit stencil, fixed wave-speed upper bound).
    // Each face has the same conservative flux seen from either neighbor.
    Float4 a=c.q.material*keepWeight +
        dissipation*(xm.q.material+xp.q.material+ym.q.material+yp.q.material+zm.q.material+zp.q.material);
    Float4 b=c.q.momentum*keepWeight +
        dissipation*(xm.q.momentum+xp.q.momentum+ym.q.momentum+yp.q.momentum+zm.q.momentum+zp.q.momentum);
    Float4 divA=(xp.q.material*xp.velocityPressure[0]-xm.q.material*xm.velocityPressure[0])+
                (yp.q.material*yp.velocityPressure[1]-ym.q.material*ym.velocityPressure[1])+
                (zp.q.material*zp.velocityPressure[2]-zm.q.material*zm.velocityPressure[2]);
    Float4 pressure={xp.velocityPressure[3]-xm.velocityPressure[3],
                     yp.velocityPressure[3]-ym.velocityPressure[3],
                     zp.velocityPressure[3]-zm.velocityPressure[3],0};
    Float4 divB=(xp.q.momentum*xp.velocityPressure[0]-xm.q.momentum*xm.velocityPressure[0])+
                (yp.q.momentum*yp.velocityPressure[1]-ym.q.momentum*ym.velocityPressure[1])+
                (zp.q.momentum*zp.velocityPressure[2]-zm.q.momentum*zm.velocityPressure[2])+pressure;
    return prepare(inject({a-fluxWeight*divA,b-fluxWeight*divB},s,active,source));
}
inline float observable(const Prepared &p,bool water) {
    if(water)return p.velocityPressure[2];
    return p.q.material[2]*invRhoAir;
}
using Scores=std::array<float,steps+1>;
inline int choose(const Scores &s,float target){
    int choice=0;
    for(int i=1;i<=steps;i++)if(std::abs(s[i]-target)<=std::abs(s[choice]-target))choice=i;
    return choice;
}
struct Neighbors {std::array<int,6> n;};
struct Grid {
    static constexpr int edge=2*reach+1;
    std::vector<Point> points;
    std::array<int,reach+1> ends{};
    std::array<int,edge*edge*edge> inverse;
    std::vector<Neighbors> link;
    std::array<int,3> probe{};
    Grid(){
        inverse.fill(-1);
        for(int r=0;r<=reach;r++) {
            for(int z=-r;z<=r;z++)for(int y=-r;y<=r;y++){
                int dx=r-std::abs(z)-std::abs(y);
                if(dx<0)continue;
                Point p{-dx,y,z};inverse[slot(p)]=int(points.size());points.push_back(p);
                if(dx){p.x=dx;inverse[slot(p)]=int(points.size());points.push_back(p);}
            }
            ends[r]=int(points.size());
        }
        link.resize(points.size());
        for(size_t i=0;i<points.size();i++)for(int j=0;j<6;j++){
            Point p=points[i]+dirs[j];
            link[i].n[j]=norm(p)<=reach?inverse[slot(p)]:-1;
        }
        probe={inverse[slot({0,0,0})],inverse[slot({1,0,0})],inverse[slot({0,0,1})]};
    }
    static int slot(Point p){return (p.z+reach)*edge*edge+(p.y+reach)*edge+p.x+reach;}
    int count(int t) const {return ends[reach-t];}
    float value(const Prepared *state,bool water)const{
        return (observable(state[probe[0]],water)+observable(state[probe[1]],water)+
                observable(state[probe[2]],water))/3;
    }
};
struct ReadPlan {
    int end;
    std::vector<std::array<int,6>> index;
};
struct Local {
    Grid grid;
    std::array<std::vector<Prepared>,steps+1> base;
    std::array<std::vector<Prepared>,2> branch;
    // Per (delay, time) list of exact branch neighbors, with the high
    // bit encoded by a negative index when a neighbor comes from baseline.
    std::array<std::array<ReadPlan,steps+1>,steps> plans;
    Local(){
        for(int t=0;t<=steps;t++)base[t].resize(grid.count(t));
        for(auto &b:branch)b.resize(grid.count(0));
        for(int d=0;d<steps;d++)for(int t=d+1;t<=steps;t++){
            int prev=t==d+1?0:grid.ends[std::min(reach-t+1,t-d-2)];
            int end=grid.ends[std::min(reach-t,t-d-1)];
            auto &plan=plans[d][t];plan.end=end;
            plan.index.resize(end);
            for(int i=0;i<end;i++)for(int k=0;k<6;k++){
                int j=grid.link[i].n[k];
                plan.index[i][k]=j<prev?j:-(j+1);
            }
        }
    }
    template<class Read>
    void seed(const Scene &s,Read read){
        auto &a=base[0];
        for(int i=0;i<grid.count(0);i++)a[i]=prepare(read(s.observer+grid.points[i]));
    }
    void sweep(const Prepared *current,Prepared *next,int t,const Scene &s,bool active){
        for(int i=0;i<grid.count(t);i++){
            const auto& n=grid.link[i].n;
            next[i]=update(current[i],current[n[0]],current[n[1]],current[n[2]],current[n[3]],current[n[4]],current[n[5]],s,active,i==0);
        }
    }
    template<class Read>
    Scores all(const Scene &s,Read read){
        seed(s,read);
        Scores out;
        for(int d=0;d<=steps;d++){
            const Prepared *a=base[0].data();
            for(int t=1;t<=steps;t++){
                Prepared *b=branch[t%2].data();sweep(a,b,t,s,t<=d);a=b;
            }
            out[d]=grid.value(a,s.water);
        }
        return out;
    }
    template<class Read>
    Scores shared(const Scene &s,Read read){
        seed(s,read);
        for(int t=1;t<=steps;t++)sweep(base[t-1].data(),base[t].data(),t,s,true);
        Scores out;
        out[steps]=grid.value(base[steps].data(),s.water);
        for(int d=0;d<steps;d++){
            for(int t=d+1;t<=steps;t++){
                const auto *a=base[t-1].data();
                const auto *b=branch[(t-1)%2].data();
                auto *next=branch[t%2].data();
                auto &plan=plans[d][t];
                int prev=t==d+1?0:plans[d][t-1].end;
                auto fetch=[&](int j)->const Prepared&{return j>=0?b[j]:a[-j-1];};
                for(int i=0;i<plan.end;i++){
                    const auto &n=plan.index[i];
                    next[i]=update(i<prev?b[i]:a[i],fetch(n[0]),fetch(n[1]),fetch(n[2]),fetch(n[3]),fetch(n[4]),fetch(n[5]),s,false,i==0);
                }
            }
            int n=plans[d][steps].end;
            // The three observer sites may include an unchanged point.
            float value=0;
            for(int i:grid.probe)value+=observable(i<n?branch[steps%2][i]:base[steps][i],s.water);
            out[d]=value/3;
        }
        return out;
    }
};
}
