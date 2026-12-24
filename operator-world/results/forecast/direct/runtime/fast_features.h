#pragma once
#include "../features.h"

// Equivalent to features(). Checked against all returned feature rows
// outside the benchmark. Keep the same orientation and boundary padding.
inline void fast_features(const uint16_t *frame15,const uint16_t *frame16,
                     const uint16_t *src,const uint16_t *bg,
                     const int *ids,int count,float *out){
    constexpr float inv=1.f/65535.f;
    Plume pl[4];
    // Each x half-row belongs to one plume. Integer sums are exact
    // (16*65535*31 < 2^25) and the compiler can vectorize reductions.
    uint16_t flags=0;
    for(int i=0;i<32768;i++) flags |= bg[i];
    bool multi=flags!=0;
    for(int row=0;row<1024;++row) for(int half=0;half<2;++half) {
        int i=row*32+half*16, y=row%32, z=row/32;
        auto &e=pl[multi ? half+2*(y>=16):0];
        int mass=0, old=0, sum=0, weighted=0;
        uint16_t peak=0;
        for(int k=0;k<16;++k) {
            mass+=frame16[i+k];old+=frame15[i+k];
            sum+=src[i+k];weighted+=k*src[i+k];
            peak=std::max(peak,src[i+k]);
        }
        e.mass+=mass;e.change+=mass-old;
        e.w+=sum;e.x+=weighted+sum*half*16;e.y+=sum*y;e.z+=sum*z;
        e.peak=std::max(e.peak,peak*inv);
    }
    for(auto &e:pl) if(e.w>0){ e.x/=e.w; e.y/=e.w; e.z/=e.w; }
    for(int k=0;k<count;++k){
        int i=ids[k], x=i%32,y=(i/32)%32,z=i/1024;
        int q=multi? (x>=16)+2*(y>=16):0;
        auto &e=pl[q];
        float dx=x-e.x,dy=y-e.y,dz=z-e.z;
        // Rotate and reflect the patch to make the radial axis consistent.
        int a=dx<0?-1:1,b=dy<0?-32:32;
        dx=std::abs(dx); dy=std::abs(dy);
        if(dx<dy){std::swap(dx,dy);std::swap(a,b);}
        float *f=out+256*k;
        float maxv=0;
        if(x>0 && x<31 && y>0 && y<31 && z>=6 && z<30) {
            for(int l=-6;l<=2;++l) {
                #pragma clang loop unroll(full)
                for(int m=0;m<9;++m) {
                    int j=i+1024*l+a*(m%3-1)+b*(m/3-1);
                    int off=(l+6)*9+m;
                    float cur=frame16[j]*inv;
                    f[off]=cur;
                    f[81+off]=(int(frame16[j])-int(frame15[j]))*(6*inv);
                    f[162+off]=src[j]*inv;
                    maxv=std::max(maxv,cur);
                }
            }
        } else {
            for(int l=-6;l<=2;++l) for(int v=-1;v<=1;v++) for(int u=-1;u<=1;u++){
                int j=i+1024*l+a*u+b*v;
                int off=(l+6)*9+(v+1)*3+u+1;
                bool ok=static_cast<unsigned>(j)<32768 && std::abs(j%32-x)<=1 && std::abs((j/32)%32-y)<=1 && j/1024==z+l;
                float cur=ok?frame16[j]*inv:0;
                f[off]=cur;
                f[81+off]=ok?(int(frame16[j])-int(frame15[j]))*(6*inv):0;
                f[162+off]=ok?src[j]*inv:0;
                maxv=std::max(maxv,cur);
            }
        }
        f[243]=dx*.15f; f[244]=dy*.15f; f[245]=dz*.10f;
        f[246]=std::sqrt(dx*dx+dy*dy)*.125f;
        f[247]=e.peak; f[248]=float(e.w*inv/150);
        f[249]=float(e.mass/(e.w+1)); f[250]=float(e.change*16/(e.w+1));
        f[251]=float(q==0); f[252]=float(multi);
        f[253]=maxv; f[254]=float(e.z*.1);
        f[255]=float(maxv>0);
    }
}
