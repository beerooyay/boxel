#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#include <stdint.h>
#include <string.h>
#include <time.h>

// ABI matches src/metal.rs. Params are grouped in 16-byte vectors for Metal.
typedef struct { uint32_t side,width,height,mode; float time,angle,step,unused; } SceneParams;
typedef struct { double transfer_ms,encode_ms,simulation_ms,render_ms,read_ms; } MetalMetrics;
static double now_ms(void){return (double)clock_gettime_nsec_np(CLOCK_UPTIME_RAW)/1e6;}
static double gpu_ms(id<MTLCommandBuffer> cb){return (cb.GPUEndTime-cb.GPUStartTime)*1000.;}
static id<MTLBuffer> buffer(id<MTLDevice> dev, size_t len){return [dev newBufferWithLength:MAX(len,(size_t)16) options:MTLResourceStorageModeShared];}
static id<MTLComputePipelineState> pipeline(id<MTLDevice> d,id<MTLLibrary> lib,NSString *name){
    NSError *error=nil;id<MTLFunction> f=[lib newFunctionWithName:name];
    if(!f){fprintf(stderr,"Missing Metal function %s\n",name.UTF8String);return nil;}
    id<MTLComputePipelineState> p=[d newComputePipelineStateWithFunction:f error:&error];
    if(!p)fprintf(stderr,"Metal pipeline: %s\n",error.localizedDescription.UTF8String);return p;
}
@interface BoxelPreview:NSObject
@property id<MTLDevice> device;
@property id<MTLCommandQueue> queue;
@property id<MTLComputePipelineState> denseRender,sparseRender,transport,deposit,surfaceDense,surfaceSparse,lowDense,lowSparse,compositeDense,compositeSparse;
@property id<MTLBuffer> denseA,denseB,hostDense,pages,atlas,materials,weights,events,output,surface,low,lowDepth;
@property uint32_t side,width,height;
@property BOOL flip;
@end
@implementation BoxelPreview
@end

void *boxel_metal_create(const char *src,size_t len,uint32_t side,uint32_t width,uint32_t height,const uint8_t *material,size_t material_len,const uint16_t *weights,size_t weight_len){
    @autoreleasepool {
        BoxelPreview *ctx=[BoxelPreview new]; ctx.device=MTLCreateSystemDefaultDevice();
        if(!ctx.device){fprintf(stderr,"No Metal device\n");return NULL;}
        ctx.queue=[ctx.device newCommandQueue];ctx.side=side;ctx.width=width;ctx.height=height;
        NSError *error=nil;
        NSString *source=[[NSString alloc] initWithBytes:src length:len encoding:NSUTF8StringEncoding];
        MTLCompileOptions *options=[MTLCompileOptions new];options.fastMathEnabled=NO;
        id<MTLLibrary> lib=[ctx.device newLibraryWithSource:source options:options error:&error];
        if(!lib){fprintf(stderr,"Metal shader: %s\n",error.localizedDescription.UTF8String);return NULL;}
        ctx.denseRender=pipeline(ctx.device,lib,@"render_dense");ctx.sparseRender=pipeline(ctx.device,lib,@"render_sparse");
        ctx.transport=pipeline(ctx.device,lib,@"step_dense");ctx.deposit=pipeline(ctx.device,lib,@"deposit_dense");
        ctx.surfaceDense=pipeline(ctx.device,lib,@"surface_dense");ctx.surfaceSparse=pipeline(ctx.device,lib,@"surface_sparse");
        ctx.lowDense=pipeline(ctx.device,lib,@"volume_dense_low");ctx.lowSparse=pipeline(ctx.device,lib,@"volume_sparse_low");
        ctx.compositeDense=pipeline(ctx.device,lib,@"composite_dense");ctx.compositeSparse=pipeline(ctx.device,lib,@"composite_sparse");
        if(!ctx.denseRender||!ctx.sparseRender||!ctx.transport||!ctx.deposit||!ctx.surfaceDense||!ctx.surfaceSparse||!ctx.lowDense||!ctx.lowSparse||!ctx.compositeDense||!ctx.compositeSparse)return NULL;
        size_t w=side+2,dense_bytes=w*w*w*8;
        // Keep the reference GPU state resident between frames; the CPU paths
        // need a separate staging buffer and only allocate it on first use.
        ctx.weights=buffer(ctx.device,weight_len*2);
        ctx.output=buffer(ctx.device,(size_t)width*height*4);
        if(!ctx.weights||!ctx.output)return NULL;
        // A sparse-only scene carries no dense GPU volume or dense material map.
        if(material_len){
            ctx.denseA=buffer(ctx.device,dense_bytes);ctx.denseB=buffer(ctx.device,dense_bytes);ctx.materials=buffer(ctx.device,material_len);
            if(!ctx.denseA||!ctx.denseB||!ctx.materials)return NULL;
            memcpy(ctx.materials.contents,material,material_len);memcpy(ctx.weights.contents,weights,weight_len*2);
            memset(ctx.denseA.contents,0,dense_bytes);memset(ctx.denseB.contents,0,dense_bytes);
        }
        fprintf(stderr,"Metal device: %s\n",ctx.device.name.UTF8String);
        return (__bridge_retained void*)ctx;
    }
}
void boxel_metal_destroy(void *ptr){@autoreleasepool { (void)CFBridgingRelease(ptr); }}
static BOOL ensure_buffer(id<MTLDevice> d,id<MTLBuffer> __strong *b,size_t size){
    if(!*b||(*b).length<MAX(size,(size_t)16)){size_t cap=MAX(size,(size_t)16);*b=buffer(d,cap);}
    return *b!=nil;
}
void boxel_metal_reset(void *ptr){@autoreleasepool {
    BoxelPreview *ctx=(__bridge BoxelPreview*)ptr;
    if(ctx.denseA){memset(ctx.denseA.contents,0,ctx.denseA.length);memset(ctx.denseB.contents,0,ctx.denseB.length);}ctx.flip=NO;
}}
// mode: 0 CPU dense, 1 CPU sparse atlas, 2 GPU dense step and render.
int boxel_metal_frame(void *ptr,uint32_t mode,const uint16_t *samples,size_t sample_count,const uint32_t *pages,size_t page_count,const uint32_t *events,size_t event_count,const SceneParams *params,uint8_t *rgba,MetalMetrics *metrics){
    @autoreleasepool {
        BoxelPreview *ctx=(__bridge BoxelPreview*)ptr;double begin=now_ms();
        id<MTLBuffer> state=nil;id<MTLCommandBuffer> sim=nil;
        if(mode==0){
            id<MTLBuffer> b=ctx.hostDense;if(!ensure_buffer(ctx.device,&b,sample_count*2))return -1;ctx.hostDense=b;
            memcpy(b.contents,samples,sample_count*2);state=b;
        }else if(mode==1){
            id<MTLBuffer> b=ctx.pages,a=ctx.atlas;
            if(!ensure_buffer(ctx.device,&b,page_count*4)||!ensure_buffer(ctx.device,&a,sample_count*2))return -1;
            ctx.pages=b;ctx.atlas=a;
            memcpy(b.contents,pages,page_count*4);if(sample_count)memcpy(a.contents,samples,sample_count*2);state=a;
        }else{
            if(!ctx.denseA||!ctx.denseB||!ctx.materials)return -3;
            id<MTLBuffer> e=ctx.events;if(!ensure_buffer(ctx.device,&e,event_count*32))return -1;ctx.events=e;
            if(event_count)memcpy(e.contents,events,event_count*32);
        }
        metrics->transfer_ms=now_ms()-begin;begin=now_ms();
        if(mode==2){
            id<MTLBuffer> previous=ctx.flip?ctx.denseB:ctx.denseA,next=ctx.flip?ctx.denseA:ctx.denseB;
            sim=[ctx.queue commandBuffer];
            if(event_count){
                id<MTLComputeCommandEncoder> enc=[sim computeCommandEncoder];
                [enc setComputePipelineState:ctx.deposit];[enc setBuffer:previous offset:0 atIndex:0];[enc setBuffer:ctx.events offset:0 atIndex:1];
                uint32_t count=(uint32_t)event_count;[enc setBytes:&count length:4 atIndex:2];
                [enc dispatchThreads:MTLSizeMake(event_count,1,1) threadsPerThreadgroup:MTLSizeMake(64,1,1)];[enc endEncoding];
            }
            id<MTLComputeCommandEncoder> enc=[sim computeCommandEncoder];[enc setComputePipelineState:ctx.transport];
            [enc setBuffer:previous offset:0 atIndex:0];[enc setBuffer:next offset:0 atIndex:1];[enc setBuffer:ctx.materials offset:0 atIndex:2];[enc setBuffer:ctx.weights offset:0 atIndex:3];
            uint32_t side=ctx.side;[enc setBytes:&side length:4 atIndex:4];
            [enc dispatchThreads:MTLSizeMake(side,side,side) threadsPerThreadgroup:MTLSizeMake(8,8,2)];[enc endEncoding];
            [sim commit];state=next;ctx.flip=!ctx.flip;
        }
        id<MTLCommandBuffer> render=[ctx.queue commandBuffer];
        // The dense pipeline does not access the page buffer; bind a valid dummy.
        id<MTLBuffer> table=mode==1?ctx.pages:ctx.weights;
        id<MTLComputePipelineState> direct=mode==1?ctx.sparseRender:ctx.denseRender;
        if(params->mode==1){
            size_t loW=(ctx.width+1)/2,loH=(ctx.height+1)/2;
            if(!ctx.surface)ctx.surface=buffer(ctx.device,(size_t)ctx.width*ctx.height*16);
            if(!ctx.low)ctx.low=buffer(ctx.device,loW*loH*16);
            if(!ctx.lowDepth)ctx.lowDepth=buffer(ctx.device,loW*loH*4);
            if(!ctx.surface||!ctx.low||!ctx.lowDepth)return -1;
            id<MTLComputeCommandEncoder> s=[render computeCommandEncoder];
            [s setComputePipelineState:mode==1?ctx.surfaceSparse:ctx.surfaceDense];
            [s setBuffer:state offset:0 atIndex:0];[s setBuffer:table offset:0 atIndex:1];[s setBuffer:ctx.surface offset:0 atIndex:2];[s setBytes:params length:sizeof(*params) atIndex:3];
            [s dispatchThreads:MTLSizeMake(ctx.width,ctx.height,1) threadsPerThreadgroup:MTLSizeMake(8,8,1)];[s endEncoding];
            id<MTLComputeCommandEncoder> l=[render computeCommandEncoder];
            [l setComputePipelineState:mode==1?ctx.lowSparse:ctx.lowDense];[l setBuffer:state offset:0 atIndex:0];[l setBuffer:table offset:0 atIndex:1];[l setBuffer:ctx.low offset:0 atIndex:2];[l setBytes:params length:sizeof(*params) atIndex:3];[l setBuffer:ctx.lowDepth offset:0 atIndex:4];
            [l dispatchThreads:MTLSizeMake(loW,loH,1) threadsPerThreadgroup:MTLSizeMake(8,8,1)];[l endEncoding];
            id<MTLComputeCommandEncoder> c=[render computeCommandEncoder];
            [c setComputePipelineState:mode==1?ctx.compositeSparse:ctx.compositeDense];[c setBuffer:state offset:0 atIndex:0];[c setBuffer:table offset:0 atIndex:1];[c setBuffer:ctx.output offset:0 atIndex:2];[c setBytes:params length:sizeof(*params) atIndex:3];[c setBuffer:ctx.surface offset:0 atIndex:4];[c setBuffer:ctx.low offset:0 atIndex:5];[c setBuffer:ctx.lowDepth offset:0 atIndex:6];
            [c dispatchThreads:MTLSizeMake(ctx.width,ctx.height,1) threadsPerThreadgroup:MTLSizeMake(8,8,1)];[c endEncoding];
        }else{
            id<MTLComputeCommandEncoder> enc=[render computeCommandEncoder];[enc setComputePipelineState:direct];
            [enc setBuffer:state offset:0 atIndex:0];[enc setBuffer:table offset:0 atIndex:1];[enc setBuffer:ctx.output offset:0 atIndex:2];[enc setBytes:params length:sizeof(*params) atIndex:3];
            [enc dispatchThreads:MTLSizeMake(ctx.width,ctx.height,1) threadsPerThreadgroup:MTLSizeMake(8,8,1)];[enc endEncoding];
        }
        [render commit];
        metrics->encode_ms=now_ms()-begin;
        [render waitUntilCompleted];
        if(render.status!=MTLCommandBufferStatusCompleted||(sim&&sim.status!=MTLCommandBufferStatusCompleted)){
            fprintf(stderr,"Metal execution: %s %s\n",render.error.localizedDescription.UTF8String,sim.error.localizedDescription.UTF8String);return -2;
        }
        metrics->simulation_ms=sim?gpu_ms(sim):0;metrics->render_ms=gpu_ms(render);
        begin=now_ms();if(rgba)memcpy(rgba,ctx.output.contents,(size_t)ctx.width*ctx.height*4);metrics->read_ms=now_ms()-begin;
        return 0;
    }
}
int boxel_metal_read_state(void *ptr,uint16_t *out,size_t count){@autoreleasepool {
    BoxelPreview *ctx=(__bridge BoxelPreview*)ptr;id<MTLBuffer> state=ctx.flip?ctx.denseB:ctx.denseA;
    if(!state||count*2!=state.length)return -1;memcpy(out,state.contents,count*2);return 0;
}}

size_t boxel_metal_buffers(void *ptr){@autoreleasepool{
    BoxelPreview *c=(__bridge BoxelPreview*)ptr;
    return c.denseA.length+c.denseB.length+c.hostDense.length+c.pages.length+c.atlas.length+c.materials.length+c.weights.length+c.events.length+c.output.length+c.surface.length+c.low.length+c.lowDepth.length;
}}
