#include <metal_stdlib>
#pragma clang fp contract(off)
using namespace metal;

// Slots 0..17 hold the common prefix, 18 and 19 the on/off sources.
// Delay d gets branch d+1. Its first divergent output has time d+2.
// Three rings retain each branch's last two inputs and the next output.
inline uint slot(uint t, uint b) {
    return b == 0 || b >= t ? t : 20 + (t % 3) * 16 + b - 1;
}
constant uint P = 34;
constant uint R = 34*34;
constant uint V = 34*34*34;
struct Params { uint t, slices, y0, z0, rows, x0, x1; };

kernel void seed(device ushort *state [[buffer(0)]],
                 device uint2 *masks [[buffer(1)]],
                 const device ushort *input [[buffer(2)]],
                 uint id [[thread_position_in_grid]]) {
    uint c = id / 32768, idx = id % 32768;
    uint x = idx % 32, y = (idx / 32) % 32, z = idx / 1024;
    uint s = c < 2 ? c : c+16;
    uint row = (z+1)*P + y+1;
    ushort a = input[id];
    state[s*V + row*P + x+1] = a;
    uint active = simd_or(uint(a!=0)<<x);
    uint diff = simd_or(uint(c==3 && a!=input[2*32768+idx])<<x);
    if (x==0) masks[s*R+row] = uint2(active,diff);
}

// k-major weight layout. Preserve the Rust model's accumulation order,
// with contraction disabled in the compiler, including the readout sum.
inline ushort infer(device const ushort *old, device const ushort *now,
                    device const ushort *u, constant float4 *w, uint i) {
    float4 a(0),b(0),c(0),d(0);
    #pragma clang loop unroll(full)
    for (uint k=0; k<27; ++k) {
        uint j=i-(R+P+1)+(k/9)*R+(k/3%3)*P+k%3;
        float x=now[j], dx=(x-float(old[j]))*6.0f, action=u[j];
        constant float4 *m = w + 4*k;
        a += x*m[0]+dx*m[108]+action*m[216];
        b += x*m[1]+dx*m[109]+action*m[217];
        c += x*m[2]+dx*m[110]+action*m[218];
        d += x*m[3]+dx*m[111]+action*m[219];
    }
    a=max(a,0.0f)*w[324]; b=max(b,0.0f)*w[325];
    c=max(c,0.0f)*w[326]; d=max(d,0.0f)*w[327];
    float delta=a.x+a.y+a.z+a.w+b.x+b.y+b.z+b.w+c.x+c.y+c.z+c.w+d.x+d.y+d.z+d.w;
    float x=now[i];
    float y=clamp(x+0.65f*(x-float(old[i]))+delta,0.0f,65535.0f);
    uint whole=uint(y);
    return max(u[i],ushort(whole+uint(y-float(whole)>=0.5f)));
}

inline ushort shortInfer(device const ushort *old, device const ushort *now,
                    device const ushort *u, constant float4 *w, uint i) {
    float4 a(0),b(0),c(0),d(0);
    #pragma clang loop unroll_count(3)
    for (uint k=0; k<27; ++k) {
        uint j=i-(R+P+1)+(k/9)*R+(k/3%3)*P+k%3;
        float x=now[j], dx=(x-float(old[j]))*6.0f, action=u[j];
        constant float4 *m = w + 4*k;
        a += x*m[0]+dx*m[108]+action*m[216];
        b += x*m[1]+dx*m[109]+action*m[217];
        c += x*m[2]+dx*m[110]+action*m[218];
        d += x*m[3]+dx*m[111]+action*m[219];
    }
    a=max(a,0.0f)*w[324]; b=max(b,0.0f)*w[325];
    c=max(c,0.0f)*w[326]; d=max(d,0.0f)*w[327];
    float delta=a.x+a.y+a.z+a.w+b.x+b.y+b.z+b.w+c.x+c.y+c.z+c.w+d.x+d.y+d.z+d.w;
    float x=now[i];
    float y=clamp(x+0.65f*(x-float(old[i]))+delta,0.0f,65535.0f);
    uint whole=uint(y);
    return max(u[i],ushort(whole+uint(y-float(whole)>=0.5f)));
}

kernel void collect(device const ushort *state [[buffer(0)]],
                    device ushort *output [[buffer(1)]],
                    constant uint *origin [[buffer(2)]],
                    uint id [[thread_position_in_grid]]) {
    uint d=id/351, j=id%351;
    uint row=(origin[2]+j/117+1)*P + origin[1]+j%13+1;
    uint i=row*P+origin[0]+(j/13)%9+1;
    output[id]=state[slot(17,d==16 ? 0 : d+1)*V+i];
}

// One SIMD group owns 4 adjacent x rows. Pack only active jobs in x,y
// order before calling the network. This reduces idle lanes in sparse rows.
template<bool recheck, bool cone>
inline void pack_step(device ushort *state, device uint2 *masks, constant float4 *weights,
                      constant Params &p, uint3 pos, uint x, threadgroup ushort *jobs,
                      threadgroup ushort *values) {
    uint t=p.t, b=pos.z;
    uint o=slot(t-2,b), n=slot(t-1,b), u=b ? 19 : 18, dest=slot(t,b);
    uint group_rows=(p.rows+3u)/4u;
    uint y0=(pos.y%group_rows)*4u, z=p.z0+pos.y/group_rows;
    uint r=(z+1)*P+p.y0+y0+1;
    uint2 req(0u);
    // Lanes 0..17 span the 6x3 neighboring yz rows for this tile.
    if (x<18 && y0+(x%6)<=p.rows+1) {
        uint row = r-P-1+(x/6)*P+x%6;
        req = masks[o*R+row] | masks[n*R+row] | masks[u*R+row];
    }
    req= req | (req>>1u) | (req<<1u);
    uint2 horizontal= req | simd_shuffle_down(req,1) | simd_shuffle_down(req,2);
    uint2 area=horizontal | simd_shuffle_down(horizontal,6) | simd_shuffle_down(horizontal,12);
    uint mask=(~0u<<p.x0)&(~0u>>(31u-p.x1));
    uint active=area.x & mask & (recheck ? area.y : ~0u);
    uint count=0, exists=min(4u,p.rows-y0);
    uint to_compute=0, changed=0;
    #pragma clang loop unroll(full)
    for (uint j=0;j<4;++j) {
        uint need=simd_broadcast(active,j);
        uint diff=simd_broadcast(area.y,j);
        if (j>=exists) need=0;
        if ((need>>x)&1u) {
            jobs[count+popcount(need&((1u<<x)-1u))]=ushort(32*j+x);
            to_compute |= 1u<<j;
        }
        changed |= ((diff>>x)&1u)<<j;
        count+=popcount(need);
    }
    simdgroup_barrier(mem_flags::mem_threadgroup);
    for (uint j=x;j<count;j+=32) {
        uint id=jobs[j], i=(r+id/32)*P + (id%32)+1;
        values[id]=infer(state+o*V,state+n*V,state+u*V,weights,i);
    }
    simdgroup_barrier(mem_flags::mem_threadgroup);
    for (uint j=0;j<exists;++j) {
        uint i=(r+j)*P+x+1;
        ushort base=recheck ? state[t*V+i] : 0;
        ushort v=recheck && !((changed>>j)&1u) ? base : 0;
        if ((to_compute>>j)&1u) v=values[32*j+x];
        state[dest*V+i]=v;
        uint nz=simd_or(uint(v!=0)<<x);
        uint d=simd_or(uint(cone ? ((changed>>j)&1u) && x>=p.x0 && x<=p.x1 : recheck && v!=base)<<x);
        if (x==0) masks[dest*R+r+j]=uint2(nz,d);
    }
}
#define PACKED(NAME, RECHECK, CONE) \
kernel void NAME(device ushort *s [[buffer(0)]],device uint2 *m [[buffer(1)]], \
                 constant float4 *w [[buffer(2)]],constant Params &p [[buffer(3)]], \
                 uint3 pos [[thread_position_in_grid]],uint x [[thread_index_in_simdgroup]], \
                 uint g [[simdgroup_index_in_threadgroup]]) { \
    threadgroup ushort scratch[4*256]; \
    pack_step<RECHECK,CONE>(s,m,w,p,pos,x,scratch+256*g,scratch+256*g+128); \
}
PACKED(packed,false,false)
// One 4 x 2 tile of rows per SIMD. Its 6 x 4 halo fits the same SIMD.
template<uint mode, bool recheck=false>
inline void tile_step(device ushort *state, device uint2 *masks, constant float4 *weights,
                      constant Params &p, uint3 pos, uint x, threadgroup ushort *jobs,
                      threadgroup ushort *values) {
    uint t=p.t, b=pos.z;
    uint o=slot(t-2,b), n=slot(t-1,b), u=b ? 19 : 18, dest=slot(t,b);
    uint group_rows=(p.rows+3u)/4u;
    uint y0=(pos.y%group_rows)*4u, z0=(pos.y/group_rows)*2u;
    uint r=(p.z0+z0+1)*P+p.y0+y0+1;
    uint2 req(0u);
    if (x<24 && y0+x%6<=p.rows+1 && z0+x/6<=p.slices+1) {
        uint row = r-P-1+(x/6)*P+x%6;
        req=masks[u*R+row]|masks[o*R+row]|masks[n*R+row];
    }
    req=req | (req>>1u) | (req<<1u);
    uint2 horizontal= req | simd_shuffle_down(req,1) | simd_shuffle_down(req,2);
    uint2 area=horizontal | simd_shuffle_down(horizontal,6) | simd_shuffle_down(horizontal,12);
    uint mask=(~0u<<p.x0)&(~0u>>(31u-p.x1));
    uint count=0, to_compute=0, changed=0;
    #pragma clang loop unroll(full)
    for (uint j=0;j<8;++j) {
        uint2 row=simd_broadcast(area,j%4+j/4*6);
        uint need=row.x & mask & (recheck ? row.y : ~0u);
        changed |= ((row.y>>x)&1u)<<j;
        if(y0+j%4>=p.rows || z0+j/4>=p.slices) need=0;
        if ((need>>x)&1u) {
            jobs[count+popcount(need&((1u<<x)-1u))]=ushort(32*j+x);
            to_compute |= 1u<<j;
        }
        count+=popcount(need);
    }
    simdgroup_barrier(mem_flags::mem_threadgroup);
    for (uint j=x;j<count;j+=32) {
        uint id=jobs[j], i=(r+id/128*P+id/32%4)*P+(id%32)+1;
        values[id]=mode==0 ? infer(state+o*V,state+n*V,state+u*V,weights,i)
                           : shortInfer(state+o*V,state+n*V,state+u*V,weights,i);
    }
    simdgroup_barrier(mem_flags::mem_threadgroup);
    #pragma clang loop unroll(full)
    for (uint j=0;j<8;++j) {
        if(y0+j%4>=p.rows || z0+j/4>=p.slices) continue;
        uint row=r+j/4*P+j%4;
        uint i=row*P+x+1;
        ushort base=recheck ? state[t*V+i] : 0;
        ushort v=recheck && !((changed>>j)&1u) ? base : 0;
        if ((to_compute>>j)&1u) v=values[32*j+x];
        state[dest*V+i]=v;
        uint nz=simd_or(uint(v!=0)<<x);
        uint diff=simd_or(uint(recheck && v!=base)<<x);
        if(x==0) masks[dest*R+row]=uint2(nz,diff);
    }
}
#define TILED(NAME, MODE) \
kernel void NAME(device ushort *s [[buffer(0)]],device uint2 *m [[buffer(1)]], \
                 constant float4 *w [[buffer(2)]],constant Params &p [[buffer(3)]], \
                 uint3 pos [[thread_position_in_grid]],uint x [[thread_index_in_simdgroup]], \
                 uint g [[simdgroup_index_in_threadgroup]]) { \
    threadgroup ushort scratch[4*512]; \
    tile_step<MODE>(s,m,w,p,pos,x,scratch+512*g,scratch+512*g+256); \
}
TILED(tiled,0)
TILED(tiledUnroll,1)

// Lead the forked trajectories by one step with the shared reference.
// Group zero advances that reference, groups 1..t-2 read its preceding
// output for unchanged cells. There are no intra-dispatch dependencies.
kernel void pipeline(device ushort *s [[buffer(0)]],device uint2 *m [[buffer(1)]],
                     constant float4 *w [[buffer(2)]],constant Params *p [[buffer(3)]],
                     uint3 pos [[thread_position_in_grid]],uint x [[thread_index_in_simdgroup]],
                     uint g [[simdgroup_index_in_threadgroup]]) {
    threadgroup ushort scratch[4*512];
    if(pos.z==0) {
        uint groups=((p[0].rows+3u)/4u)*((p[0].slices+1u)/2u);
        if(p[0].t<=17u && pos.y<groups)
            tile_step<1,false>(s,m,w,p[0],pos,x,scratch+512*g,scratch+512*g+256);
    } else {
        tile_step<1,true>(s,m,w,p[1],pos,x,scratch+512*g,scratch+512*g+256);
    }
}
