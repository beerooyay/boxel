#pragma once
#include "../wide/llf.hpp"
namespace prism::tight {
using wide::FaceState;
using wide::prepareWide;
using wide::advance;
struct Cone {
    int radius,extent,edge;
    std::vector<Point> points;
    std::vector<int> index,ends,probes;
    std::vector<Neighbors> links;
    explicit Cone(int radius_):radius(radius_),extent(steps+radius),edge(2*extent+1),
        index(edge*edge*edge,-1),ends(steps+1){
        std::array<std::vector<Point>,steps+1> buckets;
        for(int z=-extent;z<=extent;z++)for(int y=-extent;y<=extent;y++)for(int x=-extent;x<=extent;x++){
            Point p{x,y,z};int d=distance(p);
            if(d<=steps)buckets[d].push_back(p);
        }
        for(int d=0;d<=steps;d++){
            for(auto p:buckets[d]){
                index[slot(p)]=int(points.size());points.push_back(p);
            }
            ends[d]=int(points.size());
        }
        links.resize(points.size());
        for(size_t i=0;i<points.size();i++)for(int k=0;k<6;k++){
            Point p=points[i]+dirs[k];
            links[i].n[k]=distance(p)<=steps?index[slot(p)]:-1;
        }
        for(int z=-radius;z<=radius;z++)for(int y=-radius;y<=radius;y++)for(int x=-radius;x<=radius;x++)
            probes.push_back(index[slot({x,y,z})]);
    }
    int distance(Point p)const{
        return std::max(0,std::abs(p.x)-radius)+std::max(0,std::abs(p.y)-radius)+std::max(0,std::abs(p.z)-radius);
    }
    int slot(Point p)const{return ((p.z+extent)*edge+p.y+extent)*edge+p.x+extent;}
    int count(int t)const{return ends[steps-t];}
    float value(const FaceState *state,bool water)const{
        float total=0;
        for(int i:probes)total+=observable(state[i].p,water);
        return total/probes.size();
    }
};
struct Task {
    int id,center;
    std::array<int,6> links;
};
struct Runner {
    Cone cone;
    int origin;
    std::array<std::vector<FaceState>,steps+1> base;
    std::array<std::vector<FaceState>,2> branch;
    std::array<std::array<std::vector<Task>,steps+1>,steps> tasks;
    explicit Runner(int r):cone(r),origin(cone.index[cone.slot({0,0,0})]){
        for(int t=0;t<=steps;t++)base[t].resize(cone.count(t));
        for(auto &b:branch)b.resize(cone.count(0));
        for(int d=0;d<steps;d++)for(int t=d+1;t<=steps;t++){
            for(int i=0;i<cone.count(t);i++){
                if(norm(cone.points[i])>t-d-1)continue;
                auto &task=tasks[d][t].emplace_back();task.id=i;
                auto prev=[&](int j){return norm(cone.points[j])<=t-d-2?j:-(j+1);};
                task.center=prev(i);
                for(int k=0;k<6;k++)task.links[k]=prev(cone.links[i].n[k]);
            }
        }
    }
    template<class Read>void seed(const Scene&s,Read read){
        for(int i=0;i<cone.count(0);i++)base[0][i]=prepareWide(read(s.observer+cone.points[i]));
    }
    void sweep(const FaceState *a,FaceState *b,int t,const Scene&s,bool active){
        for(int i=0;i<cone.count(t);i++){
            const auto &n=cone.links[i].n;
            b[i]=advance(a[i],a[n[0]],a[n[1]],a[n[2]],a[n[3]],a[n[4]],a[n[5]],s,active,i==origin);
        }
    }
    template<class Read>Scores query(const Scene&s,Read read){
        seed(s,read);
        for(int t=1;t<=steps;t++)sweep(base[t-1].data(),base[t].data(),t,s,true);
        Scores values;
        values[steps]=cone.value(base[steps].data(),s.water);
        for(int d=0;d<steps;d++){
            for(int t=d+1;t<=steps;t++){
                const FaceState *a=base[t-1].data(), *b=branch[(t-1)%2].data();
                FaceState *next=branch[t%2].data();
                auto fetch=[&](int i)->const FaceState&{return i>=0?b[i]:a[-i-1];};
                for(auto &task:tasks[d][t]){
                    const auto &n=task.links;
                    next[task.id]=advance(fetch(task.center),fetch(n[0]),fetch(n[1]),fetch(n[2]),fetch(n[3]),fetch(n[4]),fetch(n[5]),s,false,task.id==origin);
                }
            }
            float total=0;
            for(int i:cone.probes){
                const FaceState &p=norm(cone.points[i])<=steps-d-1?branch[steps%2][i]:base[steps][i];
                total+=observable(p.p,s.water);
            }
            values[d]=total/cone.probes.size();
        }
        return values;
    }
    uint64_t updates()const{
        uint64_t sum=0;
        for(int t=1;t<=steps;t++)sum+=cone.count(t);
        for(int d=0;d<steps;d++)for(int t=d+1;t<=steps;t++)sum+=tasks[d][t].size();
        return sum;
    }
};
}
