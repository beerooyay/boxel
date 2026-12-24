#pragma once
#include "../fluid.hpp"
namespace prism::wide {
struct FaceState {
    Prepared p;
    Float4 eigen; // |u_i| + material sound speed
};
inline FaceState prepareWide(Cell q){
    Prepared p=prepare(q);
    float sound=std::sqrt((q.material[0]*cw2+q.material[1]*ca2)/total(q));
    Float4 eigen={std::abs(p.velocityPressure[0])+sound,
                  std::abs(p.velocityPressure[1])+sound,
                  std::abs(p.velocityPressure[2])+sound,0};
    return {p,eigen};
}
// Local Rusanov face speed. Each face sees the maximum speed on its two
// sides. This uses less artificial diffusion than a globally fixed speed.
inline FaceState advance(const FaceState& c,const FaceState& xm,const FaceState& xp,
    const FaceState& ym,const FaceState& yp,const FaceState& zm,const FaceState& zp,
    const Scene& s,bool active,bool source){
    float axm=fluxWeight*std::max(c.eigen[0],xm.eigen[0]);
    float axp=fluxWeight*std::max(c.eigen[0],xp.eigen[0]);
    float aym=fluxWeight*std::max(c.eigen[1],ym.eigen[1]);
    float ayp=fluxWeight*std::max(c.eigen[1],yp.eigen[1]);
    float azm=fluxWeight*std::max(c.eigen[2],zm.eigen[2]);
    float azp=fluxWeight*std::max(c.eigen[2],zp.eigen[2]);
    float remain=1.f-axm-axp-aym-ayp-azm-azp;
    Float4 a=c.p.q.material*remain + xm.p.q.material*axm+xp.p.q.material*axp+
        ym.p.q.material*aym+yp.p.q.material*ayp+zm.p.q.material*azm+zp.p.q.material*azp;
    Float4 b=c.p.q.momentum*remain + xm.p.q.momentum*axm+xp.p.q.momentum*axp+
        ym.p.q.momentum*aym+yp.p.q.momentum*ayp+zm.p.q.momentum*azm+zp.p.q.momentum*azp;
    Float4 divA=(xp.p.q.material*xp.p.velocityPressure[0]-xm.p.q.material*xm.p.velocityPressure[0])+
        (yp.p.q.material*yp.p.velocityPressure[1]-ym.p.q.material*ym.p.velocityPressure[1])+
        (zp.p.q.material*zp.p.velocityPressure[2]-zm.p.q.material*zm.p.velocityPressure[2]);
    Float4 pressure={xp.p.velocityPressure[3]-xm.p.velocityPressure[3],
        yp.p.velocityPressure[3]-ym.p.velocityPressure[3],
        zp.p.velocityPressure[3]-zm.p.velocityPressure[3],0};
    Float4 divB=(xp.p.q.momentum*xp.p.velocityPressure[0]-xm.p.q.momentum*xm.p.velocityPressure[0])+
        (yp.p.q.momentum*yp.p.velocityPressure[1]-ym.p.q.momentum*ym.p.velocityPressure[1])+
        (zp.p.q.momentum*zp.p.velocityPressure[2]-zm.p.q.momentum*zm.p.velocityPressure[2])+pressure;
    return prepareWide(inject({a-fluxWeight*divA,b-fluxWeight*divB},s,active,source));
}
struct Plan {int end;std::vector<std::array<int,6>> index;};
struct Cone {
    int radius,edge,reach;
    std::vector<Point> points;
    std::vector<int> index,ends,probes;
    std::vector<Neighbors> link;
    explicit Cone(int cubeRadius):radius(cubeRadius),edge(2*(steps+3*radius)+1),reach(steps+3*radius),
        index(edge*edge*edge,-1),ends(reach+1){
        for(int r=0;r<=reach;r++){
            for(int z=-r;z<=r;z++)for(int y=-r;y<=r;y++){
                int dx=r-std::abs(z)-std::abs(y);
                if(dx<0)continue;
                Point p{-dx,y,z};index[slot(p)]=int(points.size());points.push_back(p);
                if(dx){p.x=dx;index[slot(p)]=int(points.size());points.push_back(p);}
            }
            ends[r]=int(points.size());
        }
        link.resize(points.size());
        for(size_t i=0;i<points.size();i++)for(int j=0;j<6;j++){
            Point p=points[i]+dirs[j];
            link[i].n[j]=norm(p)<=reach?index[slot(p)]:-1;
        }
        for(int z=-radius;z<=radius;z++)for(int y=-radius;y<=radius;y++)for(int x=-radius;x<=radius;x++)
            probes.push_back(index[slot({x,y,z})]);
    }
    int slot(Point p)const{return ((p.z+reach)*edge+p.y+reach)*edge+p.x+reach;}
    int count(int t)const{return ends[reach-t];}
    float value(const FaceState *state,bool water)const{
        float sum=0;
        for(int i:probes)sum+=observable(state[i].p,water);
        return sum/static_cast<float>(probes.size());
    }
};
struct Runner {
    Cone cone;
    std::array<std::vector<FaceState>,steps+1> base;
    std::array<std::vector<FaceState>,2> branch;
    std::array<std::array<Plan,steps+1>,steps> plans;
    explicit Runner(int r):cone(r){
        for(int t=0;t<=steps;t++)base[t].resize(cone.count(t));
        for(auto &b:branch)b.resize(cone.count(0));
        for(int d=0;d<steps;d++)for(int t=d+1;t<=steps;t++){
            int prev=t==d+1?0:cone.ends[std::min(cone.reach-t+1,t-d-2)];
            int end=cone.ends[std::min(cone.reach-t,t-d-1)];
            auto &plan=plans[d][t];
            plan.end=end;plan.index.resize(end);
            for(int i=0;i<end;i++)for(int k=0;k<6;k++){
                int j=cone.link[i].n[k];
                plan.index[i][k]=j<prev?j:-(j+1);
            }
        }
    }
    template<class Read>void seed(const Scene&s,Read read){
        for(int i=0;i<cone.count(0);i++)base[0][i]=prepareWide(read(s.observer+cone.points[i]));
    }
    void sweep(const FaceState *current,FaceState *next,int t,const Scene &s,bool on){
        for(int i=0;i<cone.count(t);i++){
            const auto& n=cone.link[i].n;
            next[i]=advance(current[i],current[n[0]],current[n[1]],current[n[2]],current[n[3]],current[n[4]],current[n[5]],s,on,i==0);
        }
    }
    template<class Read>Scores ref(const Scene&s,Read read){
        seed(s,read);
        Scores v;
        for(int d=0;d<=steps;d++){
            const FaceState *a=base[0].data();
            for(int t=1;t<=steps;t++){
                auto *b=branch[t%2].data();sweep(a,b,t,s,t<=d);a=b;
            }
            v[d]=cone.value(a,s.water);
        }
        return v;
    }
    template<class Read>Scores query(const Scene&s,Read read){
        seed(s,read);
        for(int t=1;t<=steps;t++)sweep(base[t-1].data(),base[t].data(),t,s,true);
        Scores v;
        v[steps]=cone.value(base[steps].data(),s.water);
        for(int d=0;d<steps;d++){
            for(int t=d+1;t<=steps;t++){
                const auto *a=base[t-1].data();
                const auto *b=branch[(t-1)%2].data();
                auto *next=branch[t%2].data();
                const auto &plan=plans[d][t];
                int prev=t==d+1?0:plans[d][t-1].end;
                auto fetch=[&](int j)->const FaceState&{return j>=0?b[j]:a[-j-1];};
                for(int i=0;i<plan.end;i++){
                    const auto &n=plan.index[i];
                    next[i]=advance(i<prev?b[i]:a[i],fetch(n[0]),fetch(n[1]),fetch(n[2]),fetch(n[3]),fetch(n[4]),fetch(n[5]),s,false,i==0);
                }
            }
            int end=plans[d][steps].end;
            float sum=0;
            for(int i:cone.probes)sum+=observable(i<end?branch[steps%2][i].p:base[steps][i].p,s.water);
            v[d]=sum/static_cast<float>(cone.probes.size());
        }
        return v;
    }
};
inline Cell swirl(const Scene&s,Point p){
    Cell q=s.at(p);
    Point d=p-s.observer;
    float amplitude=.006f+.002f*float(s.id%7);
    float r2=float(d.x*d.x+d.y*d.y+d.z*d.z);
    float scale=amplitude*std::exp(-.035f*r2);
    q.momentum[0]+=float(-d.y)*scale*total(q);
    q.momentum[1]+=float(d.x)*scale*total(q);
    q.momentum[2]+=.5f*float(d.x+d.y)*scale*total(q);
    return q;
}
}
