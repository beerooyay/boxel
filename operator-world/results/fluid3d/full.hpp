#pragma once
#include "fluid.hpp"
namespace prism {
struct PhysicalAudit {
    float minWater=1,minGas=1,minTemperature=100,maxTemperature=0,maxSpeed=0,maxEigen=0,maxCompression=0;
    void observe(const Prepared &p){
        const auto q=p.q.material;
        float rho=q[0]+q[1];
        if(!std::isfinite(rho)||rho<=0||q[0]<0||q[1]<0||q[2]<0||q[3]<0)
            throw std::runtime_error("invalid physical state");
        for(int i=0;i<4;i++)if(!std::isfinite(p.velocityPressure[i]))throw std::runtime_error("nonfinite primitive");
        minWater=std::min(minWater,q[0]);minGas=std::min(minGas,q[1]);
        float temp=q[1]>0?q[3]/q[1]:1;
        minTemperature=std::min(minTemperature,temp);maxTemperature=std::max(maxTemperature,temp);
        float speed=std::sqrt(p.velocityPressure[0]*p.velocityPressure[0]+p.velocityPressure[1]*p.velocityPressure[1]+p.velocityPressure[2]*p.velocityPressure[2]);
        float sound=std::sqrt((q[0]*cw2+q[1]*ca2)/rho);
        maxSpeed=std::max(maxSpeed,speed);
        for(int j=0;j<3;j++)maxEigen=std::max(maxEigen,std::abs(p.velocityPressure[j])+sound);
        maxCompression=std::max(maxCompression,std::abs(q[0]+q[3]*invRhoAir-1));
    }
};
struct Full {
    int n;
    std::vector<Prepared> a,b,seed;
    explicit Full(int side):n(side),a(size_t(side)*side*side),b(a.size()),seed(a.size()){}
    int index(Point p)const{return (p.z*n+p.y)*n+p.x;}
    template<class Read>void initial(Read read){
        for(int z=0;z<n;z++)for(int y=0;y<n;y++)for(int x=0;x<n;x++){
            Point p{x,y,z};seed[index(p)]=prepare(read(p));
        }
    }
    void advance(const Scene &s,bool active) {
        for(int z=0;z<n;z++)for(int y=0;y<n;y++)for(int x=0;x<n;x++){
            int i=index({x,y,z});
            const Prepared &c=a[i];
            const Prepared &xm=a[index({x?(x-1):(n-1),y,z})];
            const Prepared &xp=a[index({x+1<n?x+1:0,y,z})];
            const Prepared &ym=a[index({x,y?(y-1):(n-1),z})];
            const Prepared &yp=a[index({x,y+1<n?y+1:0,z})];
            const Prepared &zm=a[index({x,y,z?z-1:n-1})];
            const Prepared &zp=a[index({x,y,z+1<n?z+1:0})];
            b[i]=update(c,xm,xp,ym,yp,zm,zp,s,active,Point{x,y,z}==s.source);
        }
        a.swap(b);
    }
    float value(const Scene&s)const{
        return (observable(a[index(s.observer)],s.water)+observable(a[index(s.observer+Point{1,0,0})],s.water)+
                observable(a[index(s.observer+Point{0,0,1})],s.water))/3;
    }
    Scores all(const Scene&s,PhysicalAudit *audit=nullptr){
        Scores scores;
        for(int d=0;d<=steps;d++){
            a=seed;
            for(int t=1;t<=steps;t++){
                advance(s,t<=d);
                if(audit)for(const auto &p:a)audit->observe(p);
            }
            scores[d]=value(s);
        }
        return scores;
    }
    std::array<double,4> mass()const{
        std::array<double,4> v{};
        for(auto &p:a)for(int i=0;i<4;i++)v[i]+=p.q.material[i];
        return v;
    }
};
}
