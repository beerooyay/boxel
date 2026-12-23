#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#include <chrono>
#include <fstream>
#include <iostream>
#include <vector>
using Pipeline = id<MTLComputePipelineState>;
using Buffer = id<MTLBuffer>;
using Clock = std::chrono::steady_clock;
struct Settings { uint32_t n, depth, coefficient; };
struct Ray { uint16_t bg, threshold, start, stop, truth, reads; };
static_assert(sizeof(Ray)==12);
static void check(bool ok, const char* msg) {
    if (!ok) { std::cerr << msg << "\n"; std::exit(1); }
}
static Buffer alloc(id<MTLDevice> dev, size_t bytes) {
    Buffer b=[dev newBufferWithLength:bytes options:MTLResourceStorageModeShared];
    check(b!=nil,"buffer allocation failed");
    return b;
}
static void readBytes(std::ifstream &in,void* dst,size_t bytes) {
    check(bool(in.read((char*)dst, bytes)), "invalid fixture");
}
static const std::vector<std::string> modes{
    "dense","span","bracket","inverse","shave","hybrid","divide","short_shave","long_bracket"
};
static void run(id<MTLDevice> dev,id<MTLCommandQueue> queue,id<MTLLibrary> lib,
                const std::string &root,const std::string &name,int trials) {
    std::ifstream in(root+"/"+name+".bin",std::ios::binary);
    Settings p; readBytes(in,&p,sizeof(p));
    check(p.depth<=256 && p.n<=655360 && p.coefficient<=255,"unexpected dimensions");
    size_t size=size_t(p.n)*p.depth;
    uint32_t table[256]; readBytes(in,table,sizeof(table));
    std::vector<Ray> rays(p.n); readBytes(in,rays.data(),rays.size()*sizeof(Ray));
    Buffer full=alloc(dev,2*size), idx=alloc(dev,p.coefficient?16:size), high=alloc(dev,size);
    Buffer lut=alloc(dev,2048), meta=alloc(dev,8*p.n), answer=alloc(dev,p.n);
    if (!p.coefficient) readBytes(in,idx.contents,size);
    readBytes(in,full.contents,2*size);
    for(int i=0;i<256;++i) {
        check(table[i]>=2 && table[i]<=65536,"bad transmission LUT");
        ((uint32_t*)lut.contents)[i*2]=table[i];
        ((uint32_t*)lut.contents)[i*2+1]=(1ull<<32)/table[i];
    }
    for(size_t i=0;i<size;++i) ((uint8_t*)high.contents)[i]=((uint16_t*)full.contents)[i]>>8;
    std::vector<uint8_t> reference(p.n);
    for(unsigned i=0;i<p.n;++i) {
        const Ray &r=rays[i];
        check(r.start<=r.stop && r.stop<=p.depth,"bad span");
        memcpy((char*)meta.contents+i*8,&r,8);
        reference[i]=uint8_t(r.truth>=r.threshold);
    }
    std::vector<Pipeline> pipelines;
    for (auto &mode:modes) {
        auto symbol=std::string(p.coefficient?"wet_":"ray_")+mode;
        auto fun=[lib newFunctionWithName:[NSString stringWithUTF8String:symbol.c_str()]];
        check(fun!=nil,"missing shader");
        NSError* err=nil;
        auto ps=[dev newComputePipelineStateWithFunction:fun error:&err];
        if(!ps) {NSLog(@"%@",err); exit(1);}
        pipelines.push_back(ps);
    }
    int count=modes.size();
    for(int r=-3;r<trials;++r) for(int j=0;j<count;++j) @autoreleasepool {
        int which=(j+r+count)%count;
        Pipeline ps=pipelines[which];
        // Poison the output so a missing store cannot pass by coincidence.
        memset(answer.contents,255,p.n);
        auto t0=Clock::now();
        auto cb=[queue commandBuffer];
        auto enc=[cb computeCommandEncoder];
        [enc setComputePipelineState:ps];
        [enc setBuffer:full offset:0 atIndex:0];
        [enc setBuffer:idx offset:0 atIndex:1];
        [enc setBuffer:high offset:0 atIndex:2];
        [enc setBuffer:lut offset:0 atIndex:3];
        [enc setBuffer:meta offset:0 atIndex:4];
        [enc setBuffer:answer offset:0 atIndex:5];
        [enc setBytes:&p length:sizeof(p) atIndex:6];
        [enc dispatchThreads:MTLSizeMake(p.n,1,1) threadsPerThreadgroup:MTLSizeMake(128,1,1)];
        [enc endEncoding];
        [cb commit]; [cb waitUntilCompleted];
        double ms=std::chrono::duration<double,std::milli>(Clock::now()-t0).count();
        if(cb.status!=MTLCommandBufferStatusCompleted){NSLog(@"%@",cb.error);exit(1);}
        double gpu=(cb.GPUEndTime-cb.GPUStartTime)*1000.;
        auto out=(const uint8_t*)answer.contents;
        if (memcmp(out,reference.data(),p.n)!=0) {
            for(unsigned i=0;i<p.n;++i) if(out[i]!=reference[i]) {
                fprintf(stderr,"mismatch %s %s %u %u vs %u\n",name.c_str(),modes[which].c_str(),i,out[i],reference[i]);
                exit(2);
            }
        }
        if(r>=0) printf("%s,%s,%d,%d,%u,%.7f,%.7f,0\n",name.c_str(),modes[which].c_str(),r,j,p.n,ms,gpu);
    }
    fflush(stdout);
}
int main(int argc,char** argv) { @autoreleasepool {
    check(argc==3,"usage: ./benchmark fixture-folder repetitions");
    auto dev=MTLCreateSystemDefaultDevice();
    check(dev!=nil,"missing Metal device");
    auto queue=[dev newCommandQueue];
    NSError *err=nil;
    auto src=[NSString stringWithContentsOfFile:@"sensor.metal" encoding:NSUTF8StringEncoding error:&err];
    check(src!=nil,"run from results/margins");
    auto lib=[dev newLibraryWithSource:src options:nil error:&err];
    if(!lib){NSLog(@"%@",err); return 1;}
    fprintf(stderr,"%s\n",dev.name.UTF8String);
    puts("case,mode,rep,position,count,wall_ms,gpu_ms,mismatch");
    int reps=atoi(argv[2]);
    if(reps>0) for(auto name:{"smoke","stack","slow","rain","fast","ties"})
        @autoreleasepool {run(dev,queue,lib,argv[1],name,reps);}
    return 0;
}}
