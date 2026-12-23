#include "bridge.hpp"

// Time an entire group before comparing to the dense answer. The true
// value is never passed to the scheduler. All probes share scratch only.
struct Result { Pair range; int work, radius; };
Result resolve(World &w, int site, int gain, int k, int mode) {
    int work=0;
    Pair last{0,65535};
    for(int span=4;span<=8*H;span*=2){
        int d=std::min(span,H);
        int r=mode==0 || (mode==1 && d==H) ? d : std::max(1,span/8);
        Pair range=w.probe(site,gain,d,r);
        work+=r*(2*r*r+1)/3+(d-r)*(1+2*r*(r+1));
        assert(last.low<=range.low && last.high>=range.high);
        last=range;
        if(range.low>=k || range.high<k) return {range,work,r};
        assert(r<H);
    }
    std::abort();
}

void validate(const std::string &dir){
    puts("phase,gain,threshold,batch,method,position,hits,site_steps,max_radius,wall_us,dense_map_us");
    const char* names[]={"cone","narrow","staged"};
    uint32_t seed=7735468;
    for(int phase=0;phase<3;phase++){
        World w((dir+"/phase"+std::to_string(phase)+".bin").c_str());
        for(int gain:{224,248,256}){
            w.dense(gain);
            double samples[5];
            for(double &t:samples){
                auto start=Clock::now();
                w.dense(gain);
                t=us(start);
            }
            std::sort(samples,samples+5);
            for(int m=0;m<3;m++) (void)resolve(w,120163,gain,45875,m);
            for(int k:{39321,52428}) for(int batch=0;batch<3;batch++){
                int sites[256];
                for(auto &site:sites){
                    seed=seed*1664525u+1013904223u;
                    site=seed>>14;
                }
                for(int pos=0;pos<3;pos++){
                    int mode=(pos+batch+phase)%3;
                    Result result[256];
                    auto start=Clock::now();
                    for(int j=0;j<256;j++) result[j]=resolve(w,sites[j],gain,k,mode);
                    double elapsed=us(start);
                    int hits=0,max_r=0;
                    long long work=0;
                    for(int j=0;j<256;j++){
                        auto [p,n,r]=result[j];
                        Word x=w.a[sites[j]];
                        assert(p.low<=x && x<=p.high);
                        assert((p.low>=k || p.high<k) && (p.low>=k)==(x>=k));
                        hits+=p.low>=k;
                        work+=n;
                        max_r=std::max(max_r,r);
                    }
                    printf("%d,%d,%d,%d,%s,%d,%d,%lld,%d,%.4f,%.4f\n",
                        phase,gain,k,batch,names[mode],pos,hits,work,max_r,elapsed,samples[2]);
                }
            }
            fflush(stdout);
        }
    }
}


int main(int argc,char** argv){
    if(argc==3 && std::string(argv[2])=="validate") { validate(argv[1]); return 0; }
    assert(argc==2 || (argc==3 && std::string(argv[2])=="narrow"));
    bool narrow=argc==3;
    World w(argv[1]);
    puts("gain,tie,site,truth,threshold,answer,depth,site_steps,query_us,dense_map_us");
    for(int gain:{224,248,256}) {
        double samples[5];
        w.dense(gain);
        for(double &t:samples) {
            auto start=Clock::now();
            w.dense(gain);
            t=us(start);
        }
        std::sort(samples,samples+5);
        // Fixed reproducible random sample, same sites for each law.
        uint32_t seed=512571;
        for(int trial=0;trial<256;++trial) {
            seed=seed*1664525u+1013904223u;
            int site=seed>>14;
            for(int tie=0;tie<=(trial<12);++tie){
                auto truth=w.a[site];
                int k=tie ? truth:45875;
                Pair last{0,65535};
                int work=0;
                auto start=Clock::now();
                for(int d=4;d<=H;d*=2){
                    int r=narrow && d<H ? std::max(1,d/8) : d;
                    Pair range=w.probe(site,gain,d,r);
                    work+=r*(2*r*r+1)/3+(d-r)*(1+2*r*(r+1));
                    assert(d<H || range.low==range.high);
                    assert(last.low<=range.low && last.high>=range.high);
                    assert(range.low<=truth && truth<=range.high);
                    last=range;
                    if(range.low>=k || range.high<k){
                        double elapsed=us(start);
                        assert((range.low>=k)==(truth>=k));
                        printf("%d,%d,%d,%u,%d,%d,%d,%d,%.4f,%.4f\n",
                               gain,tie,site,truth,k,int(range.low>=k),d,work,elapsed,samples[2]);
                        break;
                    }
                    assert(d<H);
                }
            }
        }
        fflush(stdout);
    }
    return 0;
}
