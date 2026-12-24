#include "features.h"
extern "C" void describe(const uint16_t* data, float* out){
    int ids[32768];
    for(int i=0;i<32768;i++) ids[i]=i;
    features(data,data+32768,data+65536,data+98304,ids,32768,out);
}
