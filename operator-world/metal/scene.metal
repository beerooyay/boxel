#include <metal_stdlib>
using namespace metal;

struct SceneParams { uint side,width,height,mode; float time,angle,step,unused; };
struct Deposit { uint index; uint pad0,pad1,pad2; uint4 amount; };

kernel void deposit_dense(device ushort4 *state [[buffer(0)]],device const Deposit *events [[buffer(1)]],constant uint &count [[buffer(2)]],uint i [[thread_position_in_grid]]){
    if(i>=count)return;
    Deposit e=events[i];state[e.index]=ushort4(min(uint4(state[e.index])+e.amount,uint4(65535)));
}
// The same fourteen feature inputs, unsigned arithmetic and Q8 floor as Rust/Praetor.
kernel void step_dense(device const ushort4 *src [[buffer(0)]],device ushort4 *dst [[buffer(1)]],device const uchar *ids [[buffer(2)]],device const ushort *weights [[buffer(3)]],constant uint &side [[buffer(4)]],uint3 q [[thread_position_in_grid]]){
    if(any(q>=side))return;
    uint w=side+2, p=((q.z+1)*w+q.y+1)*w+q.x+1;
    uint v=(q.z*side+q.y)*side+q.x;
    uint4 centre=uint4(src[p]), xm=uint4(src[p-1]),xp=uint4(src[p+1]),ym=uint4(src[p-w]),yp=uint4(src[p+w]),zm=uint4(src[p-w*w]),zp=uint4(src[p+w*w]);
    uint absorbed=min(centre.z,centre.y),transmitted=centre.z-absorbed,evaporating=min(centre.y,centre.x),remaining=centre.y-evaporating;
    uint o=uint(ids[v])*56;
    ushort4 out;
    for(uint c=0;c<4;c++){
        uint r=o+c*14;
        uint total=uint(weights[r])*centre.x+uint(weights[r+1])*centre.y+uint(weights[r+2])*centre.z+uint(weights[r+3])*centre.w+
            uint(weights[r+4])*xm[c]+uint(weights[r+5])*xp[c]+uint(weights[r+6])*ym[c]+uint(weights[r+7])*yp[c]+uint(weights[r+8])*zm[c]+uint(weights[r+9])*zp[c]+
            uint(weights[r+10])*absorbed+uint(weights[r+11])*transmitted+uint(weights[r+12])*evaporating+uint(weights[r+13])*remaining;
        out[c]=ushort(total>>8);
    }
    dst[p]=out;
}

constant float3 sunDir=float3(-0.52f,0.76f,0.39f);
constant float groundY=-5.5f;

inline float4 dense_voxel(device const ushort4 *data,int3 p,uint n){
    if(any(p<0)||any(p>=int(n)))return float4(0);
    uint3 q=uint3(p)+1;uint w=n+2;return float4(data[(q.z*w+q.y)*w+q.x])*(1.f/65535.f);
}
inline uint page_id(device const uint *pages,uint3 b,uint n){uint w=n/8;return pages[(b.z*w+b.y)*w+b.x];}
inline uint read16(device const uchar *p){return uint(p[0])|(uint(p[1])<<8);}
inline uint read32(device const uchar *p){return read16(p)|(read16(p+2)<<16);}
inline ushort4 compact_voxel(device const ushort4 *data,uint slot,uint cell){
    device const uchar *record=(device const uchar*)data+slot;
    if(record[0]==0)return ((device const ushort4*)(record+8))[cell];
    device const uchar *offsets=record+8;
    uint lane=cell%64,slice=(cell/64)*4;
    ushort4 result=0;
    for(uint c=0;c<4;c++){
        device const uchar *p=offsets+64+read16(offsets+2*(slice+c));
        uint tag=uint(*p++),bits=tag&31,base=0,rank=lane;
        if(tag&32){base=read16(p);p+=2;}
        if(tag&64){
            uint lo=read32(p),hi=read32(p+4);p+=8;
            uint mask=lane<32?lo:hi,bit=1u<<(lane%32);
            if(!(mask&bit))continue;
            rank=popcount(mask&(bit-1))+(lane<32?0u:popcount(lo));
        }
        if(bits==0){result[c]=ushort(base);continue;}
        uint start=rank*bits,shift=start%8,count=(shift+bits+7)/8;
        p+=start/8;
        uint word=uint(p[0]);
        if(count>1)word|=uint(p[1])<<8;
        if(count>2)word|=uint(p[2])<<16;
        result[c]=ushort(base+((word>>shift)&((1u<<bits)-1)));
    }
    return result;
}
kernel void unpack_compact_atlas(device const ushort4 *records [[buffer(0)]],device const uint *offsets [[buffer(1)]],device ushort4 *out [[buffer(2)]],constant uint &count [[buffer(3)]],uint i [[thread_position_in_grid]]){
    if(i>=count*512u)return;
    out[i]=compact_voxel(records,offsets[i/512u],i%512u);
}
kernel void relocate_compact_pages(device const uchar *records [[buffer(0)]],device uint *pages [[buffer(1)]],constant uint &count [[buffer(2)]],uint i [[thread_position_in_grid]]){
    if(i>=count)return;
    uint offset=pages[i];
    if(offset!=0xffffffffu)pages[i]=read32(records+offset+4);
}
template<bool Compact> inline float4 atlas_voxel(device const ushort4 *data,uint slot,uint cell){
    if(Compact)return float4(compact_voxel(data,slot,cell))*(1.f/65535.f);
    return float4(data[slot*512+cell])*(1.f/65535.f);
}
template<bool Compact> inline float4 sparse_voxel(device const ushort4 *data,device const uint *pages,int3 p,uint n){
    if(any(p<0)||any(p>=int(n)))return float4(0);
    uint3 q=uint3(p),b=q/8,local=q%8;uint slot=page_id(pages,b,n);
    if(slot==0xffffffffu)return float4(0);
    return atlas_voxel<Compact>(data,slot,(local.z*8+local.y)*8+local.x);
}
inline float4 interpolate(float4 a,float4 b,float4 c,float4 d,float4 e,float4 f,float4 g,float4 h,float3 m){
    return mix(mix(mix(a,b,m.x),mix(c,d,m.x),m.y),mix(mix(e,f,m.x),mix(g,h,m.x),m.y),m.z);
}
template<bool Compact> inline float4 atlas_sample(device const ushort4 *data,uint slot,uint3 local,float3 m){
    uint i=(local.z*8+local.y)*8+local.x;
    return interpolate(atlas_voxel<Compact>(data,slot,i),atlas_voxel<Compact>(data,slot,i+1),atlas_voxel<Compact>(data,slot,i+8),atlas_voxel<Compact>(data,slot,i+9),atlas_voxel<Compact>(data,slot,i+64),atlas_voxel<Compact>(data,slot,i+65),atlas_voxel<Compact>(data,slot,i+72),atlas_voxel<Compact>(data,slot,i+73),m);
}
template <bool Sparse, bool Compact=false> inline float4 field(device const ushort4 *data,device const uint *pages,float3 world,uint n){
    float3 q=world+float(n)*0.5f;int3 p=int3(floor(q));float3 m=fract(q);
    if(any(p < -1)||any(p>=int(n)))return float4(0);
    if(Sparse){
        // Most trilinear footprints lie wholly within one brick: one page
        // lookup and eight consecutive atlas addresses. Cross-face samples use
        // individual pages, with absent bricks defined as exactly zero.
        if(all(p>=0)&&all(p+1<int(n))&&all((uint3(p)%8)<7u)){
            uint3 local=uint3(p)%8;uint slot=page_id(pages,uint3(p)/8,n);
            if(slot==0xffffffffu)return float4(0);
            return atlas_sample<Compact>(data,slot,local,m);
        }
        return interpolate(sparse_voxel<Compact>(data,pages,p,n),sparse_voxel<Compact>(data,pages,p+int3(1,0,0),n),sparse_voxel<Compact>(data,pages,p+int3(0,1,0),n),sparse_voxel<Compact>(data,pages,p+int3(1,1,0),n),sparse_voxel<Compact>(data,pages,p+int3(0,0,1),n),sparse_voxel<Compact>(data,pages,p+int3(1,0,1),n),sparse_voxel<Compact>(data,pages,p+int3(0,1,1),n),sparse_voxel<Compact>(data,pages,p+1,n),m);
    }
    if(all(p>=0)&&all(p+1<int(n))){
        uint3 v=uint3(p)+1;uint w=n+2,i=(v.z*w+v.y)*w+v.x;
        constexpr float s=1.f/65535.f;
        return interpolate(float4(data[i])*s,float4(data[i+1])*s,float4(data[i+w])*s,float4(data[i+w+1])*s,float4(data[i+w*w])*s,float4(data[i+w*w+1])*s,float4(data[i+w*w+w])*s,float4(data[i+w*w+w+1])*s,m);
    }
    return interpolate(dense_voxel(data,p,n),dense_voxel(data,p+int3(1,0,0),n),dense_voxel(data,p+int3(0,1,0),n),dense_voxel(data,p+int3(1,1,0),n),dense_voxel(data,p+int3(0,0,1),n),dense_voxel(data,p+int3(1,0,1),n),dense_voxel(data,p+int3(0,1,1),n),dense_voxel(data,p+1,n),m);
}
inline float2 box_hit(float3 ro,float3 rd,float3 lo,float3 hi){
    float3 inv=1.f/rd;float3 a=(lo-ro)*inv,b=(hi-ro)*inv;
    float3 mn=min(a,b),mx=max(a,b);return float2(max(max(mn.x,mn.y),mn.z),min(min(mx.x,mx.y),mx.z));
}
inline float hash31(float3 p){p=fract(p*float3(.1031f,.11369f,.13787f));p+=dot(p,p.yzx+19.19f);return fract((p.x+p.y)*p.z);}
inline float noise3(float3 p){
    float3 b=floor(p),m=fract(p);m=m*m*(3.f-2.f*m);
    return mix(mix(mix(hash31(b),hash31(b+float3(1,0,0)),m.x),mix(hash31(b+float3(0,1,0)),hash31(b+float3(1,1,0)),m.x),m.y),mix(mix(hash31(b+float3(0,0,1)),hash31(b+float3(1,0,1)),m.x),mix(hash31(b+float3(0,1,1)),hash31(b+1.f),m.x),m.y),m.z);
}
inline float3 sky(float3 rd){
    float h=max(rd.y,0.f);float3 base=mix(float3(.27f,.36f,.43f),float3(.035f,.095f,.19f),pow(h,.45f));
    float sunlight=max(dot(rd,normalize(sunDir)),0.f);base+=float3(.75f,.40f,.14f)*pow(sunlight,18.f)+float3(5.2f,3.2f,1.5f)*pow(sunlight,1450.f);
    float cloud=smoothstep(.56f,.83f,noise3(rd*float3(11,23,11))+0.24f*noise3(rd*46.f));
    base=mix(base,float3(.45f,.49f,.52f),cloud*.42f*smoothstep(.015f,.18f,h));
    // Three atmospheric ridges break the horizon and give an unambiguous
    // far-field depth cue in this procedural demonstration.
    float2 horizon=normalize(rd.xz+float2(1e-7f,0));
    float far=.075f+.065f*noise3(float3(horizon*5.f,3))+.035f*noise3(float3(horizon*17.f,2));
    float near=.035f+.055f*noise3(float3(horizon*4.f,8))+.026f*noise3(float3(horizon*19.f,9));
    base=mix(base,float3(.20f,.28f,.34f),1.f-smoothstep(far-.002f,far+.002f,rd.y));
    base=mix(base,float3(.095f,.16f,.19f),1.f-smoothstep(near-.002f,near+.002f,rd.y));
    return base;
}
struct Rock{float3 center;float3 radius;};
constant Rock rocks[6]={
    {float3(-11,-5.6,-3),float3(5.3,2.5,3.6)},
    {float3(-6.8,-5.4,-5),float3(2.8,1.9,3.5)},
    {float3(9.5,-5.7,6.5),float3(4.2,2.3,3.9)},
    {float3(13.7,-5.8,2),float3(2.3,1.5,2.4)},
    {float3(-14,-5.7,7),float3(2.1,1.6,2.5)},
    {float3(3,-5.8,-11),float3(4.8,2.4,3)}};
inline float ellipsoid(float3 ro,float3 rd,Rock rock){
    float3 a=(ro-rock.center)/rock.radius,b=rd/rock.radius;
    float A=dot(b,b),B=dot(a,b),C=dot(a,a)-1.f,D=B*B-A*C;
    if(D<0.f)return 1e6f;float t=(-B-sqrt(D))/A;return t>.001f?t:1e6f;
}
inline float rock_shadow(float3 p,float3 l){
    float shade=1.f;for(uint i=0;i<6;i++){float d=ellipsoid(p+l*.05f,l,rocks[i]);if(d<60.f)shade=.20f;}return shade;
}
inline float3 rock_color(float3 p,float3 normal,float3 rd,float4 f){
    float n=noise3(p*1.3f)*.6f+noise3(p*4.1f)*.3f+noise3(p*12.5f)*.1f;
    float3 stone=mix(float3(.035f,.046f,.054f),float3(.27f,.23f,.17f),n);
    normal=normalize(normal+float3(noise3(p*7.4f+float3(2,3,0))-.5f,noise3(p*7.4f+float3(0,5,7))-.5f,noise3(p*7.4f+float3(8,0,3))-.5f)*.18f);
    float wet=clamp(f.y*.6f+.30f*exp(-abs(p.y-groundY)),0.f,1.f);
    float3 l=normalize(sunDir);float nd=max(dot(normal,l),0.f)*rock_shadow(p+normal*.03f,l);
    float spec=pow(max(dot(normal,normalize(l-rd)),0.f),20.f+wet*75.f)*(.04f+wet*.3f);
    return stone*(.19f+nd*.75f)*(1.f-.35f*wet)+spec*float3(1,.82f,.62f)+f.x*.12f*float3(1,.24f,.035f)+f.z*.16f*float3(.25f,.65f,1);
}
inline float2 wave_gradient(float2 x,float t){
    float2 warp=float2(noise3(float3(x*.15f,t*.06f)),noise3(float3(x*.12f+17.f,t*.07f)))*3.f;
    x+=warp;
    constexpr float2 d1=float2(.43f,.29f),d2=float2(-.74f,.58f),d3=float2(1.81f,-1.29f),d4=float2(-3.21f,-.82f),d5=float2(.63f,4.12f);
    return .14f*d1*cos(dot(x,d1)+t*1.9f)+.079f*d2*cos(dot(x,d2)-t*2.4f)+.036f*d3*cos(dot(x,d3)+t*3.1f)+.019f*d4*cos(dot(x,d4)+t*2.8f)+.012f*d5*cos(dot(x,d5)-t*3.4f);
}
inline float3 water_color(float3 p,float3 rd,float t,float4 f){
    float2 x=p.xz;float2 gradient=wave_gradient(x,t);float gx=gradient.x,gz=gradient.y;
    // Local Boxel state modulates the water normal, scattering and glow.
    float agitation=1.f+2.f*f.y+f.w;
    float3 n=normalize(float3(-gx*agitation,1,-gz*agitation));
    float fresnel=.02f+.98f*pow(1.f-max(dot(-rd,n),0.f),5.f);
    float3 reflected=sky(reflect(rd,n)),l=normalize(sunDir);
    float3 reflectedRay=reflect(rd,n);float best=1e6;int hit=-1;
    for(uint i=0;i<6;i++){float tt=ellipsoid(p+float3(0,.06f,0),reflectedRay,rocks[i]);if(tt<best){best=tt;hit=int(i);}}
    if(hit>=0){float3 hp=p+reflectedRay*best;float3 hn=normalize((hp-rocks[hit].center)/(rocks[hit].radius*rocks[hit].radius));reflected=rock_color(hp,hn,reflectedRay,float4(0));}
    float depth=.8f+2.2f*noise3(float3(x*.21f,0.5f));float ripple=sin(dot(x,float2(2.3f,1.4f))+t*1.2f)*sin(dot(x,float2(-1.3f,2.1f))-t*1.7f);
    float3 bottom=mix(float3(.037f,.074f,.08f),float3(.18f,.21f,.13f),noise3(float3(x*.56f,1)));
    float3 refracted=float3(.012f,.055f,.064f)+bottom*exp(-depth*.78f)*(.56f+.12f*ripple);
    float g=pow(max(dot(reflectedRay,l),0.f),220.f/(1.f+f.w*3.f));
    float nearRock=0.f;for(uint i=0;i<6;i++){float2 d=(p.xz-rocks[i].center.xz)/rocks[i].radius.xz;nearRock=max(nearRock,1.f-smoothstep(.85f,1.28f,length(d)));}
    float foam=smoothstep(.68f,.90f,noise3(float3(x*.95f,t*.3f))+.4f*f.w)*nearRock*.38f;
    float3 shaded=mix(refracted,reflected,fresnel)+float3(1.9f,1.17f,.49f)*g*.60f+foam*float3(.35f,.48f,.48f)+f.z*float3(.025f,.13f,.23f);
    return mix(shaded,sky(rd),smoothstep(55.f,500.f,length(p.xz)));
}
inline float3 tonemap(float3 x){x=max(x,float3(0));float3 a=x*(2.51f*x+.03f)/(x*(2.43f*x+.59f)+.14f);return pow(clamp(a,0.f,1.f),float3(1.f/2.2f));}

inline float2 screen_uv(float2 pixel,constant SceneParams &params){float2 uv=(pixel+.5f-float2(params.width,params.height)*.5f)/float(params.height);uv.y=-uv.y;return uv;}
inline float3 camera_ray(float2 pixel,constant SceneParams &params,thread float3 &eye){
    float2 uv=screen_uv(pixel,params);eye=float3(35.f*sin(params.angle),10.4f,35.f*cos(params.angle));
    float3 aim=float3(0.f,1.6f,0.f);float3 forward=normalize(aim-eye),right=normalize(cross(forward,float3(0,1,0))),up=cross(right,forward);
    return normalize(forward+uv.x*right*1.03f+uv.y*up*1.03f);
}
inline float surface_distance(float3 eye,float3 rd){
    float far=600.f;if(rd.y<-.0001f){float t=(groundY-eye.y)/rd.y;if(t>0.f&&t<far)far=t;}
    for(uint i=0;i<6;i++)far=min(far,ellipsoid(eye,rd,rocks[i]));return far;
}
template <bool Sparse, bool Compact=false> inline float4 surface_trace(device const ushort4 *data,device const uint *pages,constant SceneParams &params,float3 eye,float3 rd){
    float3 color=sky(rd);float far=600.f;int rock=-1;
    if(rd.y<-.0001f){float t=(groundY-eye.y)/rd.y;if(t>0.f&&t<far){far=t;float3 p=eye+rd*t;color=water_color(p,rd,params.time,field<Sparse,Compact>(data,pages,p+float3(0,1,0),params.side));}}
    for(uint i=0;i<6;i++){float t=ellipsoid(eye,rd,rocks[i]);if(t<far){far=t;rock=int(i);}}
    if(rock>=0){float3 p=eye+rd*far;float3 n=normalize((p-rocks[rock].center)/(rocks[rock].radius*rocks[rock].radius));color=rock_color(p,n,rd,field<Sparse,Compact>(data,pages,p+n*.5f,params.side));}
    return float4(color,far);
}
template <bool Sparse, bool Compact=false> inline float4 volume_trace(device const ushort4 *data,device const uint *pages,constant SceneParams &params,float3 eye,float3 rd,float far){
    // The ray domain is the same for all pipelines and encompasses the
    // visible sources. The full simulation can span a much larger cube.
    float2 hit=box_hit(eye,rd,float3(-25,-5.5,-23),float3(25,25,23));
    float start=max(hit.x,0.f),end=min(hit.y,far);float trans=1.f;float3 glow=0.f;
    constexpr float3 warm=float3(1.f,.32f,.09f),cool=float3(.25f,.77f,1.f),steam=float3(.66f,.76f,.79f);
    for(uint i=0;i<128&&trans>.012f;){
        // Integer sample index guarantees identical positions whether a zero
        // ray interval is skipped or evaluated one sample at a time.
        float t=start+float(i)*params.step;
        if(t>=end)break;
        float3 p=eye+rd*(t+params.step*.5f);
        float4 f;bool fetched=false;
        if(Sparse){
            float3 q=p+float(params.side)*.5f;int3 v=int3(floor(q));
            if(all(v>=0)&&all(v+1<int(params.side))&&all((uint3(v)%8)<7u)){
                uint3 brick=uint3(v)/8;
                uint slot=page_id(pages,brick,params.side);
                if(slot==0xffffffffu){
                    // A trilinear footprint remains in this empty brick up
                    // to its last-cell layer. Never jump the layer bordering
                    // a neighbor: it could interpolate a nonzero sample.
                    float3 lo=float3(brick*8),hi=lo+7.f;
                    float3 boundary=select(lo,hi,rd>0.f);
                    float3 distance=(boundary-q)/rd;
                    distance=select(distance,float3(1e9f),abs(rd)<1e-6f);
                    float safe=min(distance.x,min(distance.y,distance.z));
                    i+=max(1u,uint(max(0.f,floor((safe-.002f)/params.step))));
                    continue;
                }
                f=atlas_sample<Compact>(data,slot,uint3(v)%8,fract(q));fetched=true;
            }
        }
        i++;
        if(!fetched)f=field<Sparse,Compact>(data,pages,p,params.side);
        float density=f.w*.94f+f.y*.32f+f.x*.10f+f.z*.08f;
        if(density<.00025f)continue;
        float detail=.25f+.75f*noise3(p*.85f+float3(-params.time*.33f,params.time*.55f,.4f));
        detail*=.65f+.35f*noise3(p*2.3f+float3(params.time*.48f,-params.time*.7f,.6f));
        density*=detail;
        float4 sunSample=field<Sparse,Compact>(data,pages,p+normalize(sunDir)*1.8f,params.side);
        float shadow=exp(-(sunSample.w*1.45f+sunSample.y*.43f)*2.2f);
        float alpha=1.f-exp(-density*params.step*1.55f);
        float3 emission=(warm*f.x*.46f+cool*f.z*.61f+steam*(f.w*.43f+f.y*.16f)*(.28f+.72f*shadow))/(density+.0001f);
        glow+=trans*alpha*emission;trans*=1.f-alpha;
    }
    return float4(glow,trans);
}
inline uchar4 finish_pixel(float3 color,float2 pixel,constant SceneParams &params){
    float2 uv=screen_uv(pixel,params);float vignette=1.f-.20f*min(dot(uv,uv),1.f);
    return uchar4(uchar3(round(tonemap(color*vignette)*255.f)),255);
}
template <bool Sparse, bool Compact=false> inline uchar4 render_pixel(device const ushort4 *data,device const uint *pages,constant SceneParams &params,uint2 pixel){
    float3 eye;float3 rd=camera_ray(float2(pixel),params,eye);
    float4 surface=surface_trace<Sparse,Compact>(data,pages,params,eye,rd);
    float4 volume=volume_trace<Sparse,Compact>(data,pages,params,eye,rd,surface.w);
    return finish_pixel(volume.xyz+volume.w*surface.xyz,float2(pixel),params);
}
kernel void render_dense(device const ushort4 *state [[buffer(0)]],device const uint *pages [[buffer(1)]],device uchar4 *output [[buffer(2)]],constant SceneParams &params [[buffer(3)]],uint2 p [[thread_position_in_grid]]){
    if(p.x<params.width&&p.y<params.height)output[p.y*params.width+p.x]=render_pixel<false>(state,pages,params,p);
}
kernel void render_sparse(device const ushort4 *state [[buffer(0)]],device const uint *pages [[buffer(1)]],device uchar4 *output [[buffer(2)]],constant SceneParams &params [[buffer(3)]],uint2 p [[thread_position_in_grid]]){
    if(p.x<params.width&&p.y<params.height)output[p.y*params.width+p.x]=render_pixel<true>(state,pages,params,p);
}

kernel void render_compact(device const ushort4 *state [[buffer(0)]],device const uint *pages [[buffer(1)]],device uchar4 *output [[buffer(2)]],constant SceneParams &params [[buffer(3)]],uint2 p [[thread_position_in_grid]]){
    if(p.x<params.width&&p.y<params.height)output[p.y*params.width+p.x]=render_pixel<true,true>(state,pages,params,p);
}

// Experimental reconstruction: surface shading stays full resolution. Only
// volume scattering is evaluated on a half-resolution grid. Depth-aware
// reconstruction respects silhouettes; unresolved depth edges use full rays.
#define SURFACE_KERNEL(NAME,SPARSE,COMPACT) \
kernel void NAME(device const ushort4 *state [[buffer(0)]],device const uint *pages [[buffer(1)]],device float4 *out [[buffer(2)]],constant SceneParams &params [[buffer(3)]],uint2 p [[thread_position_in_grid]]){ \
    if(p.x>=params.width||p.y>=params.height)return;float3 eye;float3 rd=camera_ray(float2(p),params,eye); \
    out[p.y*params.width+p.x]=surface_trace<SPARSE,COMPACT>(state,pages,params,eye,rd); }
SURFACE_KERNEL(surface_dense,false,false)
SURFACE_KERNEL(surface_sparse,true,false)
SURFACE_KERNEL(surface_compact,true,true)
#define LOW_KERNEL(NAME,SPARSE,COMPACT) \
kernel void NAME(device const ushort4 *state [[buffer(0)]],device const uint *pages [[buffer(1)]],device float4 *out [[buffer(2)]],constant SceneParams &params [[buffer(3)]],device float *depth [[buffer(4)]],uint2 p [[thread_position_in_grid]]){ \
    uint2 size=(uint2(params.width,params.height)+1)/2;if(any(p>=size))return; \
    float2 full=min(float2(p)*2.f+.5f,float2(params.width-1,params.height-1));float3 eye;float3 rd=camera_ray(full,params,eye); \
    float far=surface_distance(eye,rd);uint index=p.y*size.x+p.x;depth[index]=far;out[index]=volume_trace<SPARSE,COMPACT>(state,pages,params,eye,rd,far); }
LOW_KERNEL(volume_dense_low,false,false)
LOW_KERNEL(volume_sparse_low,true,false)
LOW_KERNEL(volume_compact_low,true,true)
template<bool Sparse, bool Compact=false> inline uchar4 reconstruct_pixel(device const ushort4 *state,device const uint *pages,device const float4 *surface,device const float4 *low,device const float *depth,constant SceneParams &params,uint2 p){
    uint2 size=(uint2(params.width,params.height)+1)/2;float4 s=surface[p.y*params.width+p.x];
    float2 q=(float2(p)+.5f)*.5f-.5f;int2 corner=int2(floor(q));float2 f=fract(q);float4 volume=0.f;float weights=0.f,nearest=1e6f;
    for(int y=0;y<2;y++)for(int x=0;x<2;x++){
        uint2 point=uint2(clamp(corner+int2(x,y),int2(0),int2(size)-1));uint i=point.y*size.x+point.x;
        float difference=abs(depth[i]-s.w);nearest=min(nearest,difference);
        float w=(x?f.x:1.f-f.x)*(y?f.y:1.f-f.y)*exp(-difference*.6f);
        volume+=w*low[i];weights+=w;
    }
    // A missing depth match matters only if the volume could be visible. Rays
    // that miss its bounding box can keep transparent volume at no extra cost.
    if(weights<.02f||nearest>1.7f){float3 eye;float3 rd=camera_ray(float2(p),params,eye);
        volume=volume_trace<Sparse,Compact>(state,pages,params,eye,rd,s.w);
    }else{volume/=weights;}
    return finish_pixel(volume.xyz+volume.w*s.xyz,float2(p),params);
}
#define COMPOSITE_KERNEL(NAME,SPARSE,COMPACT) \
kernel void NAME(device const ushort4 *state [[buffer(0)]],device const uint *pages [[buffer(1)]],device uchar4 *output [[buffer(2)]],constant SceneParams &params [[buffer(3)]],device const float4 *surface [[buffer(4)]],device const float4 *low [[buffer(5)]],device const float *depth [[buffer(6)]],uint2 p [[thread_position_in_grid]]){ \
    if(p.x<params.width&&p.y<params.height)output[p.y*params.width+p.x]=reconstruct_pixel<SPARSE,COMPACT>(state,pages,surface,low,depth,params,p); }
COMPOSITE_KERNEL(composite_dense,false,false)
COMPOSITE_KERNEL(composite_sparse,true,false)
COMPOSITE_KERNEL(composite_compact,true,true)
