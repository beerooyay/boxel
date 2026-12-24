#include "llf.hpp"
#include "../full.hpp"
#include <fstream>
#include <iomanip>
#include <filesystem>
using namespace prism;
using namespace prism::wide;
namespace fs=std::filesystem;
double ms(Clock::time_point start){return std::chrono::duration<double,std::milli>(Clock::now()-start).count();}

// Full periodic volume, independent traversal. Uses the same numerical
// flux and source formula, but has no diagonal storage or branch pruning.
Scores dense(const Scene&s,Runner &r,PhysicalAudit &audit,bool remote){
    int n=s.size;
    auto index=[&](Point p){return (p.z*n+p.y)*n+p.x;};
    auto wrap=[&](Point p){return Point{(p.x+n)%n,(p.y+n)%n,(p.z+n)%n};};
    std::vector<FaceState> seed(n*n*n),a(seed.size()),b(seed.size());
    for(int z=0;z<n;z++)for(int y=0;y<n;y++)for(int x=0;x<n;x++){
        Point p{x,y,z};Cell q=swirl(s,p);
        if(remote&&norm(p-s.observer)>r.cone.reach){
            q.momentum[0]+=.015f*total(q);
            q.momentum[2]-=.009f*total(q);
        }
        seed[index(p)]=prepareWide(q);
    }
    Scores values;
    for(int d=0;d<=steps;d++){
        a=seed;
        for(int t=1;t<=steps;t++){
            for(int z=0;z<n;z++)for(int y=0;y<n;y++)for(int x=0;x<n;x++){
                Point p{x,y,z};int i=index(p);
                auto read=[&](Point offset)->const FaceState&{return a[index(wrap(p+offset))];};
                b[i]=advance(a[i],read(dirs[0]),read(dirs[1]),read(dirs[2]),read(dirs[3]),read(dirs[4]),read(dirs[5]),s,t<=d,p==s.source);
            }
            a.swap(b);
            if(d==0||d==steps)for(auto &p:a)audit.observe(p.p);
        }
        float total=0;
        for(int i:r.cone.probes)total+=observable(a[index(s.observer+r.cone.points[i])].p,s.water);
        values[d]=total/r.cone.probes.size();
    }
    return values;
}
int main(int argc,char **argv){
    if(argc!=2)throw std::runtime_error("wide folder");
    fs::path dir=argv[1];fs::create_directories(dir);
    std::ofstream t(dir/"timings.csv"),r(dir/"decisions.csv"),d(dir/"dense.csv");
    t<<"water,id,size,probe_count,method,trial,ms,choice\n"<<std::setprecision(10);
    r<<"water,id,size,probe_count,target,choice,feasible,unique";
    for(int i=0;i<=steps;i++)r<<",v"<<i;
    r<<"\n"<<std::setprecision(10);
    d<<"water,id,dense_ms,remote_ms,query_ms,exact,max_eigen,max_compression\n"<<std::setprecision(10);
    for(int radius:{1,2}){
        Runner sim(radius);
        for(bool water:{false,true}){
            // With radius 1, 1024 independent held-out scenes; larger 125-point
            // sensor is a separate scaling check using another 128 seeds.
            int count=radius==1?1024:128;
            for(int i=0;i<count;i++){
                int id=radius==1?20000+i:22000+i;
                int size=std::array<int,4>{48,128,512,2048}[i%4];
                Scene s=scene(id,size,water);
                // Largest sensor radius requires extra interior clearance.
                auto clamp=[&](int q){return std::clamp(q,sim.cone.reach+1,size-sim.cone.reach-2);};
                s.observer={clamp(s.observer.x),clamp(s.observer.y),clamp(s.observer.z)};s.source=s.observer;
                // Test a meaningful predetermined average water velocity and
                // smoke concentration target, rescaled for this larger probe
                // from separate development observations.
                if(radius==1)s.target=water? s.flowZ+.26f*s.force*(.3f+float(i%17)/16):s.smoke*(.57f+.09f*float(i%17)/16);
                else s.target=water?s.flowZ+.08f*s.force*(.3f+float(i%17)/16):s.smoke*(.50f+.07f*float(i%17)/16);
                auto read=[&](Point p){return swirl(s,p);};
                auto ref=sim.ref(s,read);
                auto exact=sim.query(s,read);
                if(ref!=exact)throw std::runtime_error("wide reference mismatch");
                int winner=choose(ref,s.target);
                if(radius==1&&i<8&&i%4==0){
                    PhysicalAudit audit;
                    auto start=Clock::now();auto full=dense(s,sim,audit,false);auto a=ms(start);
                    start=Clock::now();auto remote=dense(s,sim,audit,true);auto b=ms(start);
                    start=Clock::now();auto local=sim.query(s,read);auto c=ms(start);
                    if(full!=ref||remote!=ref||local!=ref||audit.maxEigen>1.25f)throw std::runtime_error("wide dense failure");
                    d<<water<<','<<id<<','<<a<<','<<b<<','<<c<<",1,"<<audit.maxEigen<<','<<audit.maxCompression<<'\n';
                }
                auto sorted=ref;std::sort(sorted.begin(),sorted.end());
                int unique=int(std::unique(sorted.begin(),sorted.end())-sorted.begin());
                bool feasible=s.target>=sorted.front()&&s.target<=*std::max_element(ref.begin(),ref.end()); // sorted.end may contain compacted values
                r<<water<<','<<id<<','<<size<<','<<sim.cone.probes.size()<<','<<s.target<<','<<winner<<','<<feasible<<','<<unique;
                for(float value:ref)r<<','<<value;
                r<<'\n';
                for(int rep=-2;rep<3;rep++)for(int pos=0;pos<2;pos++){
                    int method=(rep+2+pos+i)%2;
                    auto start=Clock::now();auto scores=method?sim.query(s,read):sim.ref(s,read);
                    int best=choose(scores,s.target);
                    double time=ms(start);
                    if(scores!=ref||winner!=best)throw std::runtime_error("wide timed mismatch");
                    if(rep>=0)t<<water<<','<<id<<','<<size<<','<<sim.cone.probes.size()<<','<<method<<','<<rep<<','<<time<<','<<best<<'\n';
                }
            }
        }
    }
}
