#include "../tight/runner.hpp"
#include <atomic>
#include <thread>
#include <fstream>
#include <iomanip>
#include <filesystem>
using namespace prism;
namespace fs=std::filesystem;
struct Barrier {
    std::atomic<unsigned> arrival{0},epoch{0};
    void meet(){
        auto before=epoch.load(std::memory_order_acquire);
        if(arrival.fetch_add(1,std::memory_order_acq_rel)==1){
            arrival.store(0,std::memory_order_relaxed);
            epoch.fetch_add(1,std::memory_order_release);
        }else while(epoch.load(std::memory_order_acquire)==before) __builtin_arm_yield();
    }
};
struct Parallel {
    tight::Runner local;
    std::array<std::vector<wide::FaceState>,2> other;
    const Scene *scenePtr=nullptr;
    const void *context=nullptr;
    Cell (*read)(const void*,Point)=nullptr;
    Scores scores;
    Barrier barrier;
    std::atomic<unsigned> job{0};
    std::atomic<bool> stop{false};
    std::thread worker;
    explicit Parallel(int radius):local(radius){
        for(auto &b:other)b.resize(local.cone.count(0));
        worker=std::thread([&]{
            unsigned seen=0;
            for(;;){
                job.wait(seen,std::memory_order_acquire);
                seen=job.load(std::memory_order_acquire);
                if(stop.load(std::memory_order_acquire))return;
                work(1);
            }
        });
    }
    ~Parallel(){
        stop.store(true,std::memory_order_release);
        job.fetch_add(1,std::memory_order_release);job.notify_one();worker.join();
    }
    void work(int lane){
        const Scene &s=*scenePtr;
        const auto &cone=local.cone;
        auto span=[&](int count){int mid=count/2;return std::pair{lane?mid:0,lane?count:mid};};
        auto [from,to]=span(cone.count(0));
        for(int i=from;i<to;i++)local.base[0][i]=wide::prepareWide(read(context,s.observer+cone.points[i]));
        barrier.meet();
        for(int t=1;t<=steps;t++){
            const auto *a=local.base[t-1].data();auto *b=local.base[t].data();
            auto [begin,end]=span(cone.count(t));
            for(int i=begin;i<end;i++){
                const auto &n=cone.links[i].n;
                b[i]=wide::advance(a[i],a[n[0]],a[n[1]],a[n[2]],a[n[3]],a[n[4]],a[n[5]],s,true,i==local.origin);
            }
            barrier.meet();
        }
        if(lane==0)scores[steps]=cone.value(local.base[steps].data(),s.water);
        auto &branch=lane?other:local.branch;
        for(int d=lane;d<steps;d+=2){
            for(int t=d+1;t<=steps;t++){
                const auto *a=local.base[t-1].data();
                const auto *b=branch[(t-1)%2].data();
                auto *next=branch[t%2].data();
                auto fetch=[&](int i)->const wide::FaceState&{return i>=0?b[i]:a[-i-1];};
                for(const auto &task:local.tasks[d][t]){
                    const auto &n=task.links;
                    next[task.id]=wide::advance(fetch(task.center),fetch(n[0]),fetch(n[1]),fetch(n[2]),fetch(n[3]),fetch(n[4]),fetch(n[5]),s,false,task.id==local.origin);
                }
            }
            float value=0;
            for(int i:cone.probes){
                const auto &p=norm(cone.points[i])<=steps-d-1?branch[steps%2][i]:local.base[steps][i];
                value+=observable(p.p,s.water);
            }
            scores[d]=value/cone.probes.size();
        }
        barrier.meet();
    }
    template<class Read>Scores query(const Scene &s,const Read &r){
        scenePtr=&s;context=&r;
        read=[](const void *ctx,Point p){return (*static_cast<const Read*>(ctx))(p);};
        job.fetch_add(1,std::memory_order_release);job.notify_one();
        work(0);
        return scores;
    }
};
double ms(Clock::time_point s){return std::chrono::duration<double,std::milli>(Clock::now()-s).count();}
int main(int argc,char **argv){
    if(argc!=2)throw std::runtime_error("parallel directory");
    fs::path dir=argv[1];fs::create_directories(dir);
    std::ofstream t(dir/"timings.csv"),r(dir/"decisions.csv");
    t<<"water,id,size,probe_count,threads,trial,ms,choice\n"<<std::setprecision(10);
    r<<"water,id,size,probe_count,target,choice,feasible";
    for(int d=0;d<=steps;d++)r<<",v"<<d;
    r<<"\n"<<std::setprecision(10);
    for(int radius:{1,2}){
        Parallel parallel(radius);
        wide::Runner reference(radius);
        for(bool water:{false,true})for(int i=0;i<256;i++){
            int size=std::array<int,2>{128,2048}[i%2],id=radius==1?28000+i:29000+i;
            Scene s=scene(id,size,water);
            float u=float(i%31)/30;
            if(!water)s.target=radius==1?.7026f*s.smoke+.0067f*u:.5324f*s.smoke+.0015f*u;
            else s.target=radius==1?s.flowZ+.0011f+.0023f*u:s.flowZ+.0008f+.00083f*u;
            auto read=[&](Point p){return wide::swirl(s,p);};
            auto truth=reference.ref(s,read);
            if(parallel.query(s,read)!=truth||parallel.local.query(s,read)!=truth)throw std::runtime_error("parallel exact mismatch");
            int winner=choose(truth,s.target);
            bool feasible=s.target>=*std::min_element(truth.begin(),truth.end())&&s.target<=*std::max_element(truth.begin(),truth.end());
            r<<water<<','<<id<<','<<size<<','<<parallel.local.cone.probes.size()<<','<<s.target<<','<<winner<<','<<feasible;
            for(float v:truth)r<<','<<v;
            r<<'\n';
            for(int rep=-2;rep<6;rep++)for(int pos=0;pos<2;pos++){
                int method=(i+rep+2+pos)%2;
                auto start=Clock::now();
                auto values=method?parallel.query(s,read):parallel.local.query(s,read);
                int choice=choose(values,s.target);double elapsed=ms(start);
                if(values!=truth||choice!=winner)throw std::runtime_error("parallel readout mismatch");
                if(rep>=0)t<<water<<','<<id<<','<<size<<','<<parallel.local.cone.probes.size()<<','<<method+1<<','<<rep<<','<<elapsed<<','<<winner<<'\n';
            }
        }
    }
}
