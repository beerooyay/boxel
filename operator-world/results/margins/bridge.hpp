#pragma once
// Local threshold queries on a periodic 512-square grid. A stencil reads
// the same cell plus four cardinal neighbours, with Q8 weights. All
// forcing is fixed before the question. Endpoints use the same forcing.
#include <cstdint>
#include <fstream>
#include <vector>
#include <cstdio>
#include <algorithm>
#include <chrono>
#include <cassert>
#include <string>

using Word=uint16_t;
using Vec=std::vector<Word>;
constexpr int S=512, N=S*S, H=256, P=S+3;
struct Pair { Word low,high; };
struct World {
    Vec input=Vec(H*N), initial=Vec(N), a=Vec(N), b=Vec(N);
    std::vector<Pair> prev=std::vector<Pair>(P*P), next=prev;
    explicit World(const char* file) {
        std::ifstream f(file,std::ios::binary);
        uint32_t dims[3];
        f.read((char*)dims,sizeof dims);
        assert(dims[0]==N && dims[1]==H && dims[2]==4);
        f.seekg(256*4,std::ios::cur);
        for (int i=0;i<N;i++) {
            Word row[6];
            f.read((char*)row,sizeof row);
            initial[i]=row[0];
        }
        f.read((char*)input.data(),N*H*2);
        assert(f);
    }
    // Hold the actual forcing fixed while varying the stencil mass.
    // Gain 256 removes explicit damping but saturation can still coalesce.
    static Word step(int x,int l,int r,int u,int d,int gain,int driver) {
        return std::clamp((gain-64)*x+16*(l+r+u+d)+32*(driver-12000),0,65535*256)>>8;
    }
    void dense(int gain) {
        a=initial;
        for(int t=H-1;t>=0;t--){
            for(int j=0;j<N;j++) {
                int base=j&~(S-1);
                b[j]=step(a[j],a[base+((j-1)&511)],a[base+((j+1)&511)],
                          a[(j-S)&(N-1)],a[(j+S)&(N-1)],gain,input[t*N+j]);
            }
            a.swap(b);
        }
    }
    // The final site reads an exact shrinking diamond of spacetime.
    // Reuse scratch. Cold history at the opening of a suffix is arbitrary.
    Pair probe(int site,int gain,int depth,int radius) {
        int y=site/S, x=site%S;
        // A narrow query treats every omitted neighbor at every step
        // as [0,65535]. Set that outer ring on BOTH ping-pong planes.
        // At depth H we know the seed inside the chosen radius.
        assert(radius<=depth);
        if(radius<depth){
            int ring=radius+1;
            for(int dy=-ring;dy<=ring;++dy){
                int row=(dy+H+1)*P+H+1, w=ring-std::abs(dy);
                prev[row-w]=prev[row+w]=next[row-w]=next[row+w]=Pair{0,65535};
            }
        }
        for(int dy=-radius;dy<=radius;dy++){
            int w=radius-std::abs(dy);
            int row=(dy+H+1)*P+H+1;
            if(depth==H){
                for(int dx=-w;dx<=w;dx++){
                    Word v=initial[((y+dy)&511)*S+((x+dx)&511)];
                    prev[row+dx]={v,v};
                }
            } else std::fill_n(&prev[row-w],2*w+1,Pair{0,65535});
        }
        for(int t=depth-1;t>=0;--t){
            int r=std::min(t,radius);
            for(int dy=-r;dy<=r;++dy){
                int w=r-std::abs(dy), row=(dy+H+1)*P+H+1;
                auto force=&input[t*N+((y+dy)&511)*S];
                for(int dx=-w;dx<=w;++dx) {
                    int j=row+dx;
                    auto p=prev.data()+j;
                    Word s=force[(x+dx)&511];
                    Word l=step(p->low,p[-1].low,p[1].low,p[-P].low,p[P].low,gain,s);
                    Word h=step(p->high,p[-1].high,p[1].high,p[-P].high,p[P].high,gain,s);
                    next[j]={l,h};
                }
            }
            prev.swap(next);
        }
        return prev[(H+1)*P+H+1];
    }
};

using Clock=std::chrono::steady_clock;
double us(Clock::time_point t) {
    return std::chrono::duration<double,std::micro>(Clock::now()-t).count();
}
