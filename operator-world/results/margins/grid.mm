#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#include "bridge.hpp"
#include <cstring>
#include <utility>

using Buffer=id<MTLBuffer>;
using Pipe=id<MTLComputePipelineState>;
struct Query { uint32_t site, threshold; };
struct Dispatch { double gpu; int fallback; };
constexpr int count=256;
struct Gpu {
    id<MTLDevice> dev=MTLCreateSystemDefaultDevice();
    id<MTLCommandQueue> queue=[dev newCommandQueue];
    Buffer seed, rain, query, out, a, b, offsets;
    Pipe step,test,gather;
    Buffer alloc(int bytes){
        auto buf=[dev newBufferWithLength:bytes options:MTLResourceStorageModeShared];
        assert(buf);
        return buf;
    }
    Gpu(){
        NSError *err=nil;
        auto src=[NSString stringWithContentsOfFile:@"grid.metal" encoding:NSUTF8StringEncoding error:&err];
        auto lib=[dev newLibraryWithSource:src options:nil error:&err];
        if(!lib){NSLog(@"%@",err); std::exit(1);}
        auto pipe=[&](NSString *name){
            auto ps=[dev newComputePipelineStateWithFunction:[lib newFunctionWithName:name] error:nil];
            assert(ps && ps.maxTotalThreadsPerThreadgroup>=256);
            return ps;
        };
        step=pipe(@"denseStep");test=pipe(@"localTest");gather=pipe(@"gather");
        seed=alloc(N*2);rain=alloc(N*H*2);query=alloc(count*sizeof(Query));out=alloc(count);
        // All offsets at distance <= r are a contiguous prefix.
        offsets=alloc(613*4);
        auto xy=(int16_t*)offsets.contents;
        int m=0;
        for(int d=0;d<=17;d++) for(int y=-d;y<=d;y++) for(int x=-d;x<=d;x++){
            if(std::abs(x)+std::abs(y)==d) {xy[m++]=x;xy[m++]=y;}
        }
        assert(m==613*2);
        a=alloc(N*2);b=alloc(N*2);
        fprintf(stderr,"%s\n",dev.name.UTF8String);
    }
    static double finish(id<MTLCommandBuffer> cb){
        [cb commit]; [cb waitUntilCompleted];
        assert(cb.status==MTLCommandBufferStatusCompleted);
        return (cb.GPUEndTime-cb.GPUStartTime)*1e6;
    }
    double dense(int gain){
        auto cb=[queue commandBuffer];
        auto enc=[cb computeCommandEncoder];
        [enc setComputePipelineState:step];
        [enc setBytes:&gain length:sizeof(gain) atIndex:3];
        for(int t=H-1;t>=0;t--){
            [enc setBuffer:(t==H-1?seed:(t&1?a:b)) offset:0 atIndex:0];
            [enc setBuffer:(t&1?b:a) offset:0 atIndex:1];
            [enc setBuffer:rain offset:t*N*2 atIndex:2];
            [enc dispatchThreads:MTLSizeMake(N,1,1) threadsPerThreadgroup:MTLSizeMake(256,1,1)];
        }
        [enc setComputePipelineState:gather];
        [enc setBuffer:a offset:0 atIndex:0];
        [enc setBuffer:query offset:0 atIndex:1];
        [enc setBuffer:out offset:0 atIndex:2];
        [enc dispatchThreads:MTLSizeMake(count,1,1) threadsPerThreadgroup:MTLSizeMake(256,1,1)];
        [enc endEncoding];
        return finish(cb);
    }
    Dispatch run(int gain,int mode,Query *queries){
        memcpy(query.contents,queries,sizeof(Query)*count);
        if(!mode) return {dense(gain),0};
        auto cb=[queue commandBuffer];
        auto enc=[cb computeCommandEncoder];
        const int starts[]={0,128,4,-128,-4,-64};
        int params[2]={gain,starts[mode]};
        [enc setBuffer:offsets offset:0 atIndex:4];
        [enc setComputePipelineState:test];
        [enc setBuffer:rain offset:0 atIndex:0];
        [enc setBuffer:query offset:0 atIndex:1];
        [enc setBuffer:out offset:0 atIndex:2];
        [enc setBytes:params length:sizeof(params) atIndex:3];
        [enc dispatchThreadgroups:MTLSizeMake(count,1,1) threadsPerThreadgroup:MTLSizeMake(128,1,1)];
        [enc endEncoding];
        double gpu=finish(cb);
        auto answer=(uint8_t*)out.contents;
        int n=0;
        for(int i=0;i<count;++i) n+=answer[i]==2;
        if(n) gpu+=dense(gain);
        return {gpu,n};
    }
};
int main(int argc,char **argv){ @autoreleasepool {
    assert(argc==2);
    Gpu device;
    const char *labels[]={"dense","fixed","adaptive","packed_fixed","packed","packed64"};
    puts("phase,gain,threshold,batch,method,position,hits,fallback,wall_us,gpu_us,mismatches");
    uint32_t seed=7735468;
    for(int phase=0;phase<3;++phase){
        World w((std::string(argv[1])+"/phase"+std::to_string(phase)+".bin").c_str());
        memcpy(device.seed.contents,w.initial.data(),2*N);
        memcpy(device.rain.contents,w.input.data(),2*N*H);
        for(int gain:{224,248,256}){
            w.dense(gain);
            uint32_t stress=997;
            for(int k:{39321,52428,-1}) for(int batch=0;batch<3;batch++){
                Query probes[count];
                auto &state=k<0 ? stress : seed;
                for(auto &p:probes){
                    state=state*1664525u+1013904223u;
                    p.site=state>>14;
                    p.threshold=k<0 ? w.a[p.site]:k;
                }
                for(int j=(k==39321 && batch==0 ? -6 : 0);j<6;j++) @autoreleasepool {
                    int mode=(j+batch+phase+(k==52428 ? 3:0)+6)%6;
                    memset(device.out.contents,255,count);
                    auto start=Clock::now();
                    auto [gpu,n]=device.run(gain,mode,probes);
                    double wall=us(start);
                    auto answer=(uint8_t*)device.out.contents;
                    int hits=0;
                    for(int i=0;i<count;i++){
                        assert(answer[i]==(w.a[probes[i].site]>=probes[i].threshold));
                        hits+=answer[i];
                    }
                    if(!mode || n) assert(!memcmp(device.a.contents,w.a.data(),N*2));
                    if(j>=0) printf("%d,%d,%d,%d,%s,%d,%d,%d,%.4f,%.4f,0\n",phase,gain,k,batch,labels[mode],j,hits,n,wall,gpu);
                }
                fflush(stdout);
            }
        }
    }
    return 0;
}}
