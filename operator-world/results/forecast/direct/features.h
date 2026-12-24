#pragma once
#include <cstdint>
#include <cmath>
#include <algorithm>

// Local frame for each plume. Use the same source separation as the
// original simulator task. Only the template and two observed frames enter.
struct Plume {
    double x=0,y=0,z=0,w=0,mass=0,change=0;
    float peak=0;
};
inline void features(const uint16_t *frame15,const uint16_t *frame16,
                     const uint16_t *src,const uint16_t *bg,
                     const int *ids,int count,float *out){
    constexpr float inv=1.f/65535.f;
    Plume pl[4];
    bool multi=false;
    for(int i=0;i<32768 && !multi;++i) multi=bg[i]!=0;
    for(int i=0;i<32768;++i){
        int x=i%32,y=(i/32)%32,z=i/1024;
        auto &e=pl[multi? (x>=16)+2*(y>=16):0];
        e.mass+=frame16[i]; e.change+=int(frame16[i])-int(frame15[i]);
        if(!src[i]) continue;
        double w=src[i];
        e.w+=w; e.x+=w*x; e.y+=w*y; e.z+=w*z;
        e.peak=std::max(e.peak,src[i]*inv);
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
        f[243]=dx*.15f; f[244]=dy*.15f; f[245]=dz*.10f;
        f[246]=std::sqrt(dx*dx+dy*dy)*.125f;
        f[247]=e.peak; f[248]=float(e.w*inv/150);
        f[249]=float(e.mass/(e.w+1)); f[250]=float(e.change*16/(e.w+1));
        f[251]=float(q==0); f[252]=float(multi);
        f[253]=maxv; f[254]=float(e.z*.1);
        f[255]=float(maxv>0);
    }
}
