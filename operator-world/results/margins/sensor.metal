#include <metal_stdlib>
using namespace metal;

constant uint Q = 65536u;
struct Settings { uint n,depth,coefficient; };
struct Context {
    device const ushort *full;
    device const uchar *index;
    device const uchar *high;
    constant uint2 *lut;
    Settings p;
};
inline uint apply(uint t, uint s, uint x) {
    return ((Q-t)*s+t*x)>>16;
}
template<bool Same> inline uint2 coeff(thread const Context &ctx, uint j) {
    return ctx.lut[Same ? ctx.p.coefficient : uint(ctx.index[j])];
}
template<bool Same, bool High>
inline uint fold(thread const Context &ctx, uint i, uint start, uint stop, uint bg) {
    uint x=bg;
    for(uint k=stop;k>start;--k){
        uint j=(k-1)*ctx.p.n+i;
        uint s=High ? (uint(ctx.high[j])<<8) : uint(ctx.full[j]);
        x=apply(coeff<Same>(ctx,j).x,s,x);
    }
    return x;
}
// 0 dense, 1 trimmed, 2 bracket, 3 inverse, 4 Shave, 5 hybrid,
// 6 division, 7 short high-byte bracket, 8 longer bracket
template<bool Same, uint Mode>
inline bool decide(thread const Context &ctx, uint i, ushort4 m) {
    uint bg=m.x, need=m.y;
    uint a=Mode==0 ? 0u : uint(m.z), b=Mode==0 ? ctx.p.depth : uint(m.w);
    if(a==b || need==0) return bg>=need;
    if(Mode==0 || Mode==1) return fold<Same,false>(ctx,i,a,b,bg)>=need;
    if(Mode==4){
        uint l=fold<Same,true>(ctx,i,a,b,bg);
        if(l>=need || l+255<need) return l>=need;
        return fold<Same,false>(ctx,i,a,b,bg)>=need;
    }
    if(Mode==2 || Mode==7 || Mode==8){
        uint stop=min(b,a+(Mode==8 ? 64u:16u));
        if(stop==b && Mode!=7) return fold<Same,false>(ctx,i,a,b,bg)>=need;
        uint lo=stop==b ? bg:0u, hi=stop==b ? bg:Q-1;
        for(uint k=stop;k>a;--k){
            uint j=(k-1)*ctx.p.n+i;
            uint t=coeff<Same>(ctx,j).x;
            uint s=Mode==7 ? (uint(ctx.high[j])<<8):uint(ctx.full[j]);
            lo=apply(t,s,lo);
            hi=apply(t,Mode==7 ? s+255:s,hi);
        }
        if(lo>=need || hi<need) return lo>=need;
        return fold<Same,false>(ctx,i,a,b,bg)>=need;
    }
    uint stop=Mode==5 ? min(b,a+16u):b;
    for(uint k=a;k<stop;++k){
        uint j=k*ctx.p.n+i;
        uint2 tr=coeff<Same>(ctx,j);
        uint t=tr.x;
        uint c=(Q-t)*uint(ctx.full[j]);
        uint rhs=need<<16;
        if(rhs<=c) return true;
        if(rhs>c+t*(Q-1)) return false;
        uint u=rhs-c-1;
        if(Mode==6){
            need=1+u/t;
        }else{
            // tr.y = floor(2^32/t), t >= 2 in this LUT. The
            // unsigned high product misses by at most one.
            uint d=mulhi(u,tr.y);
            need=d+1+uint(u-d*t>=t);
        }
    }
    if(Mode==5) return fold<Same,false>(ctx,i,stop,b,bg)>=need;
    return bg>=need;
}
#define MAKE(NAME,SAME,MODE) \
kernel void NAME(device const ushort *v [[buffer(0)]], device const uchar *id [[buffer(1)]], \
                 device const uchar *hi [[buffer(2)]], constant uint2 *lut [[buffer(3)]], \
                 device const ushort4 *meta [[buffer(4)]], device uchar *result [[buffer(5)]], \
                 constant Settings &p [[buffer(6)]], uint i [[thread_position_in_grid]]) { \
    if(i>=p.n) return; Context ctx={v,id,hi,lut,p}; \
    result[i]=uchar(decide<SAME,MODE>(ctx,i,meta[i])); \
}
#define MODES(prefix,same) \
MAKE(prefix##dense,same,0) \
MAKE(prefix##span,same,1) \
MAKE(prefix##bracket,same,2) \
MAKE(prefix##inverse,same,3) \
MAKE(prefix##shave,same,4) \
MAKE(prefix##hybrid,same,5) \
MAKE(prefix##divide,same,6) \
MAKE(prefix##short_shave,same,7) \
MAKE(prefix##long_bracket,same,8)
MODES(ray_,false)
MODES(wet_,true)
