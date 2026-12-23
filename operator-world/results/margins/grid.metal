#include <metal_stdlib>
using namespace metal;
constant int SIDE=512, SIZE=512*512, H=256, P=35, PLANE=P*P;
inline int wrapped(int x,int y){ return (x&511)+((y&511)<<9); }

kernel void denseStep(device const ushort *a [[buffer(0)]], device ushort *b [[buffer(1)]],
                      device const ushort *rain [[buffer(2)]],constant int &g [[buffer(3)]],
                      uint j [[thread_position_in_grid]]){
    int i=int(j), x=i&511,y=i>>9;
    int v=int(a[i])*(g-64)+32*(int(rain[i])-12000);
    v+=16*(int(a[wrapped(x-1,y)])+int(a[wrapped(x+1,y)])+
           int(a[(i-SIDE)&(SIZE-1)])+int(a[(i+SIDE)&(SIZE-1)]));
    b[i]=ushort(clamp(v,0,65535*256)>>8);
}
kernel void gather(device const ushort *a [[buffer(0)]],device const uint2 *query [[buffer(1)]],
                   device uchar *out [[buffer(2)]],uint q [[thread_position_in_grid]]){
    out[q]=uchar(a[query[q].x]>=query[q].y);
}

// Each threadgroup owns one observer. All decisions use the same input
// sequence, with an open diamond boundary at radius max(1,d/8).
kernel void localTest(device const ushort *rain [[buffer(0)]],
                      device const uint2 *query [[buffer(1)]],
                      device uchar *out [[buffer(2)]],constant int2 &params [[buffer(3)]],
                      constant short2 *offsets [[buffer(4)]],
                      uint q [[threadgroup_position_in_grid]],
                      uint tid [[thread_index_in_threadgroup]],
                      uint nt [[threads_per_threadgroup]]){
    threadgroup ushort2 tile[2*PLANE];
    int mid=17*P+17, site=int(query[q].x);
    ushort k=ushort(query[q].y);
    bool packed=params.y<0;
    for(int d=abs(params.y);d<=128;d*=2){
        int r=max(1,d/8), side=2*r+3;
        int n=packed ? 1+2*(r+1)*(r+2) : side*side;
        for(int m=int(tid);m<n;m+=int(nt)){
            int x,y;
            if(packed){ x=offsets[m].x; y=offsets[m].y; }
            else { y=m/side-r-1; x=m%side-r-1; }
            int a=mid+y*P+x;
            tile[a]=ushort2(0,65535);
            tile[a+PLANE]=ushort2(0,65535);
        }
        threadgroup_barrier(mem_flags::mem_threadgroup);
        for(int t=d-1;t>=0;--t){
            int w=min(t,r), b=2*w+1;
            int limit=packed ? 1+2*w*(w+1):b*b;
            for(int m=int(tid);m<limit;m+=int(nt)){
                int x,y;
                if(packed){ x=offsets[m].x; y=offsets[m].y; }
                else {
                    y=m/b-w; x=m%b-w;
                    if(abs(x)+abs(y)>uint(w)) continue;
                }
                int a=mid+y*P+x;
                int j=a+((1-(t&1))*PLANE);
                int i=wrapped((site&511)+x,(site>>9)+y);
                int2 around=int2(tile[j-1])+int2(tile[j+1])+int2(tile[j-P])+int2(tile[j+P]);
                int2 v=(params.x-64)*int2(tile[j])+16*around+32*(int(rain[t*SIZE+i])-12000);
                tile[a+(t&1)*PLANE]=ushort2(clamp(v,int2(0),int2(65535*256))>>8);
            }
            threadgroup_barrier(mem_flags::mem_threadgroup);
        }
        ushort2 answer=tile[mid];
        threadgroup_barrier(mem_flags::mem_threadgroup);
        if(answer.x>=k || answer.y<k){
            if(tid==0) out[q]=uchar(answer.x>=k);
            return;
        }
    }
    if(tid==0) out[q]=2;
}
