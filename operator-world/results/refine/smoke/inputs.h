#pragma once
#include <cstdint>
#include <algorithm>
#include <cmath>
#include <array>

// Summaries use only the controlled plume's own quadrant for four emitters.
// Frame 1 is the known inflow. Frame 15 and 16 give the vertical displacement.
constexpr int dim = 84;
using Vec = std::array<double,dim>;
inline Vec summarize(const uint16_t *init, const uint16_t *a, const uint16_t *b,
                     bool multi, int cx, int cy, int cz) {
    const int end=multi ? 16 : 32;
    double ox=0,oy=0;
    double mass[3]{}, mz[3]{}, mzz[3]{}, mr[3]{}, mx=0,my=0;
    uint16_t peak=0;
    double apex[3]={},upper[3]={},moment[3]={};
    for(int z=0;z<32;z++) for(int y=0;y<end;y++) {
        for(int x=0;x<end;x++) {
            int i=(z*32+y)*32+x;
            if(!(init[i]|a[i]|b[i])) continue;
            const double d[]={double(init[i]),double(a[i]),double(b[i])};
            peak=std::max(peak,init[i]);
            ox+=x*d[2];oy+=y*d[2];
            mx+=x*d[0];my+=y*d[0];
            for(int k=0;k<3;k++) {
                if(z>=cz) {
                    apex[k]+=double(z*z*z*z)*d[k];
                    upper[k]+=d[k];
                    moment[k]+=(z-cz)*(z-cz)*d[k];
                }
                mass[k]+=d[k];mz[k]+=z*d[k];mzz[k]+=z*z*d[k];
                mr[k]+=((x-cx)*(x-cx)+(y-cy)*(y-cy))*d[k];
            }
        }
    }
    for(int k=0;k<3;k++){
        mz[k]/=mass[k];mzz[k]=mzz[k]/mass[k]-mz[k]*mz[k];
        mr[k]/=mass[k];
    }
    double dx=mx/mass[0]-cx, dy=my/mass[0]-cy;
    Vec f={mass[0]/peak,peak/65535.,mz[0]-cz,mz[2]-mz[0],mz[2]-mz[1],
           mass[2]/mass[0],(mass[2]-mass[1])/mass[0],mzz[0],mzz[2],mzz[2]-mzz[1],
           mr[0]-dx*dx-dy*dy,mr[2],mr[2]-mr[1],dx*dx,dy*dy,mz[0],
           double(multi),mass[0]/65535.,mass[2]/65535.,mr[0]};
    double sum[3]={},maxz=0;
    for(int h=0;h<8;h++){
        double row[3]={};
        for(int x=cx-4;x<=cx+4;x++){
            unsigned v[3]={};
            for(int y=cy-6;y<=cy+6;y++){
                int i=((cz+h)*32+y)*32+x;
                v[0]+=init[i];v[1]+=a[i];v[2]+=b[i];
            }
            for(int k=0;k<3;k++)row[k]+=1-std::exp(-.35*v[k]/65535.);
            maxz+=v[2]*h;
        }
        f[20+h]=row[0]/9;
        f[28+h]=row[2]/9;
        f[36+h]=(row[2]-row[1])/9;
        if(h>=3&&h<=5)for(int k=0;k<3;k++)sum[k]+=row[k];
    }
    f[44]=sum[0]/27; f[45]=sum[2]/27;f[46]=(sum[2]-sum[1])/27;
    f[47]=maxz/mass[0];
    for(int k=0;k<3;k++)apex[k]=std::sqrt(std::sqrt(apex[k]/upper[k]));
    f[48]=apex[2]-apex[0]; f[49]=apex[2]-apex[1];
    f[50]=std::cbrt(f[0]); f[51]=std::sqrt(f[8]); f[52]=f[45]/f[1];
    f[53]=f[45]/f[50]; f[54]=f[45]/f[17]; f[55]=f[46]/f[45];
    f[56]=upper[2]/upper[0]; f[57]=(upper[2]-upper[1])/upper[0];
    f[58]=moment[2]/moment[0]; f[59]=(moment[2]-moment[1])/moment[0];
    f[60]=std::log(f[45]); f[61]=std::log(f[3]);
    f[62]=std::log(f[17]); f[63]=std::sqrt(mr[2]);
    f[26]=std::sqrt(mr[2]+dx*dx+dy*dy-2*(dx*ox/mass[2]-dx*cx+dy*oy/mass[2]-dy*cy));
    return f;
}
