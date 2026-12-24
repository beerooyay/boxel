#include "inputs.h"

extern "C" void summary(uint16_t *v,int multi,int x,int y,int z,double *out) {
    auto features = summarize(v,v+32768,v+65536,multi,x,y,z);
    double sourceOpacity = 0;
    for (int i=x-4;i<=x+4;i++) {
        unsigned chord = 0;
        for (int j=y-6;j<=y+6;j++) chord += v[((z+6)*32+j)*32+i];
        sourceOpacity += 1-std::exp(-.35*chord/65535.);
    }
    features[26] = sourceOpacity/9;
    std::copy_n(features.begin(),64,out);
}
