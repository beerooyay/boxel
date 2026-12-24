#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#import <pthread/qos.h>
#include <algorithm>
#include <array>
#include <bit>
#include <chrono>
#include <cmath>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <stdexcept>

using U = uint32_t;
using Sample = uint16_t;
using Output = std::array<Sample, 17*351>;
using Scores = std::array<double, 17>;
using Weights = std::array<float, 1312>;
using Clock = std::chrono::steady_clock;
using Device = id<MTLDevice>;
using Buffer = id<MTLBuffer>;
using Pipeline = id<MTLComputePipelineState>;
extern "C" void *load_seed(const char *, size_t, const float *, U *, Sample *);
extern "C" void direct_seed(const void *, Sample *);
extern "C" void write_seed(const void *, Sample *);
extern "C" void drop_seed(void *);

void check(bool cond, const char *message) {
    if (!cond) throw std::runtime_error(message);
}
double ms(Clock::time_point a, Clock::time_point b) {
    return std::chrono::duration<double, std::milli>(b-a).count();
}

Weights frozen_weights(const char *path) {
    Weights w;
    std::ifstream file(path,std::ios::binary);
    file.read(reinterpret_cast<char *>(w.data()),sizeof(w));
    check(file.good() && file.peek()==EOF, "bad weights");
    return w;
}

Scores opacity(const Sample *vals) {
    Scores scores{};
    for (int d=0; d<17; ++d) {
        for (int r=0; r<27; ++r) {
            U sum=0;
            for (int j=0; j<13; ++j) sum+=*vals++;
            scores[d]+=1.-std::exp(-0.35*double(sum)/65535.);
        }
        scores[d]/=27.;
    }
    return scores;
}

struct Case {
    U origin[3];
    Output reference;
    void *seed;
    Case(const char *root, int sid, const Weights &w) :
        seed(load_seed(root,sid,w.data(),origin,reference.data())) {
        std::array<Sample, 4*32768> a,b;
        direct_seed(seed,a.data()); write_seed(seed,b.data());
        check(a==b,"direct seed mismatch");
    }
    ~Case() { drop_seed(seed); }
};

struct Params { U t, slices, y0, z0, rows, x0, x1; };
struct Trial { double elapsed, restore, encode, gpu, score; Scores scores; Output samples; };
enum Method { Original, Direct, Tiled, Pipe, TiledUnroll, Count };
const char *methods[Count]={"packed-slice","direct","tiled","pipeline","tiled-unroll"};

struct DeviceRun {
    Device dev;
    id<MTLCommandQueue> queue;
    Pipeline init, packed, collect, tiled, pipeline, tiledUnroll;
    Buffer state, masks, input, weights, output;

    explicit DeviceRun(const Weights &w) {
        dev = MTLCreateSystemDefaultDevice();
        check(dev,"Metal unavailable");
        queue = [dev newCommandQueue];
        NSError *error=nil;
        NSString *src = [NSString stringWithContentsOfFile:@"smoke.metal" encoding:NSUTF8StringEncoding error:&error];
        check(src,"failed to load smoke.metal");
        auto opts=[MTLCompileOptions new];
        opts.mathMode=MTLMathModeSafe;
        opts.mathFloatingPointFunctions=MTLMathFloatingPointFunctionsPrecise;
        auto lib=[dev newLibraryWithSource:src options:opts error:&error];
        if (!lib) throw std::runtime_error(error.localizedDescription.UTF8String);
        auto pipeline = [&](NSString *name) {
            NSError *e=nil;
            auto fn=[lib newFunctionWithName:name];
            auto p=[dev newComputePipelineStateWithFunction:fn error:&e];
            if (!p) throw std::runtime_error(e.localizedDescription.UTF8String);
            check(p.threadExecutionWidth==32,"requires a 32-lane SIMD group");
            return p;
        };
        init=pipeline(@"seed"); collect=pipeline(@"collect");
        packed=pipeline(@"packed");
        tiled=pipeline(@"tiled"); this->pipeline=pipeline(@"pipeline"); tiledUnroll=pipeline(@"tiledUnroll");
        auto alloc=[&](size_t n) {
            Buffer b=[dev newBufferWithLength:n options:MTLResourceStorageModeShared];
            check(b,"cannot allocate buffer");
            std::memset(b.contents,0,n);
            return b;
        };
        state=alloc(68*34*34*34*sizeof(Sample));
        masks=alloc(68*34*34*2*sizeof(U));
        input=alloc(4*32768*sizeof(Sample));
        weights=alloc(sizeof(w));
        output=alloc(sizeof(Output));
        auto dst=static_cast<float *>(weights.contents);
        for (unsigned k=0; k<81; ++k)
            for (unsigned h=0; h<16; ++h) dst[k*16+h]=w[h*81+k];
        std::copy(w.begin()+81*16,w.end(),dst+81*16);
        std::cerr << dev.name.UTF8String << " buffers "
                  << state.length+masks.length+input.length+weights.length+output.length << " bytes\n";
    }

    Trial run(const Case &c, Method method) {
        @autoreleasepool {
            Trial result;
            auto start=Clock::now();
            (method==Original ? write_seed : direct_seed)(c.seed,static_cast<Sample *>(input.contents));
            auto ready=Clock::now();
            auto command=[queue commandBuffer];
            auto enc=[command computeCommandEncoder];
            [enc setBuffer:state offset:0 atIndex:0];
            [enc setBuffer:masks offset:0 atIndex:1];
            [enc setBuffer:input offset:0 atIndex:2];
            [enc setComputePipelineState:init];
            [enc dispatchThreads:MTLSizeMake(4*32768,1,1) threadsPerThreadgroup:MTLSizeMake(128,1,1)];
            [enc setBuffer:weights offset:0 atIndex:2];
            [enc setComputePipelineState:method==Tiled ? tiled : method==Pipe ? pipeline : method==TiledUnroll ? tiledUnroll : packed];
            bool tile=method>=Tiled;
            Params pair[2]{};
            U lastGridY=0;
            for (U t=2;t<=17+U(method==Pipe);++t) {
                U radius = t<=17 ? 17-t : 0;
                U lo[3],hi[3];
                constexpr U extent[3]={9,13,3};
                for(int i=0;i<3;++i) {
                    lo[i]=std::max(c.origin[i],radius)-radius;
                    hi[i]=std::min(31u,c.origin[i]+extent[i]-1+radius);
                }
                U ny=hi[1]-lo[1]+1, nz=hi[2]-lo[2]+1;
                U gridY=((ny+3)/4)*(tile ? (nz+1)/2 : nz);
                pair[1]=pair[0];
                pair[0]={t,nz,lo[1],lo[2],ny,lo[0],hi[0]};
                if(method==Pipe) std::swap(gridY,lastGridY);
                if(t==2 && method==Pipe) gridY=lastGridY;
                [enc setBytes:pair length:sizeof(Params)*(method==Pipe ? 2:1) atIndex:3];
                [enc dispatchThreads:MTLSizeMake(32,gridY,t-U(method==Pipe))
                     threadsPerThreadgroup:MTLSizeMake(32,4,1)];
            }
            [enc setComputePipelineState:collect];
            [enc setBuffer:output offset:0 atIndex:1];
            [enc setBytes:c.origin length:sizeof(c.origin) atIndex:2];
            [enc dispatchThreads:MTLSizeMake(17*351,1,1) threadsPerThreadgroup:MTLSizeMake(128,1,1)];
            [enc endEncoding];
            auto encoded=Clock::now();
            [command commit];
            [command waitUntilCompleted];
            auto finished=Clock::now();
            if(command.status!=MTLCommandBufferStatusCompleted)
                throw std::runtime_error(command.error.localizedDescription.UTF8String);
            auto ptr=static_cast<const Sample *>(output.contents);
            result.scores=opacity(ptr);
            auto end=Clock::now();
            result.elapsed=ms(start,end);
            result.restore=ms(start,ready);
            result.encode=ms(ready,encoded);
            result.gpu=(command.GPUEndTime-command.GPUStartTime)*1e3;
            result.score=ms(finished,end);
            std::copy_n(ptr,17*351,result.samples.begin());
            return result;
        }
    }
};

int main(int argc, char **argv) {
    @autoreleasepool {
        pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED,0);
        id activity = [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep reason:@"Measure synchronous Prism observer latency"];
        check(argc>=6 && argc<=8,"usage: run input-dir trials predictions.csv max-scenes-per-group weights.f32 [candidate [B|D]]");
        std::string group=argc==8 ? argv[7] : "B";
        check(group=="B" || group=="D","unknown group");
        const int first=group=="D" ? 130 : 110;
        Method shortlist=Count;
        if(argc>=7) {
            for(int m=1;m<Count;++m) if(std::string(argv[6])==methods[m]) shortlist=Method(m);
            check(shortlist!=Count,"invalid candidate, choose direct/tiled/tiled-unroll/pipeline");
        }
        const int count=shortlist==Count ? Count : 2;
        auto w=frozen_weights(argv[5]);
        DeviceRun device(w);
        int trials=std::stoi(argv[2]), cases=std::stoi(argv[4]);
        check(cases>0 && cases<=10 && trials>0,"invalid count");
        check(trials%count==0,"trials must cover full mode rotations");
        std::ofstream pred(argv[3]);
        check(pred.good(),"bad prediction path");
        pred << std::setprecision(17) << "sid,delay,gpu,cpu\n";
        std::cout << std::setprecision(8)
                  << "sid,trial,method,wall_ms,restore_ms,encode_ms,gpu_ms,score_ms,cpu_diffs,max_abs_error\n";
        for (int i=0;i<cases;++i) for (int sid : {first+i,first+100+i}) {
            Case c(argv[1],sid,w);
            auto cpu=opacity(c.reference.data());
            Output base{};
            for(int rep=-1;rep<=trials;++rep) {
                for(int k=0;k<count;++k) {
                    int index=rep<0 ? k : (k+rep+sid)%count;
                    Method m=(shortlist!=Count && index==1) ? shortlist : Method(index);
                    Trial v=device.run(c,m);
                    if(rep==-1 && m==Original) {
                        base=v.samples;
                        for(int d=0;d<17;++d)
                            pred <<sid<<','<<d<<','<<v.scores[d]<<','<<cpu[d]<<'\n';
                    }
                    int mismatches=0, maxerr=0;
                    for(size_t j=0;j<base.size();++j) {
                        if (base[j]!=v.samples[j]) {
                            std::cerr <<sid<<" mode "<<methods[m]<<" sample "<<j<<" packed-slice "<<base[j]<<" vs "<<v.samples[j]<<"\n";
                            throw std::runtime_error("Metal mode mismatch");
                        }
                        mismatches += v.samples[j]!=c.reference[j];
                        maxerr=std::max(maxerr,std::abs(int(v.samples[j])-int(c.reference[j])));
                    }
                    check(mismatches==0 && v.scores==cpu,"GPU mismatch vs Rust");
                    if(rep>0)
                        std::cout <<sid<<','<<rep<<','<<methods[m]<<','<<v.elapsed<<','<<v.restore<<','
                            <<v.encode<<','<<v.gpu<<','<<v.score<<','<<mismatches<<','<<maxerr<<'\n';
                }
            }
            std::cerr << "verified " <<sid<<"\n";
        }
        [NSProcessInfo.processInfo endActivity:activity];
    }
}
