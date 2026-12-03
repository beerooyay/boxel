#include "ShoreWater.h"
#include "Engine/Texture2D.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "RHICommandList.h"
#include "TextureResource.h"

static FString ToText(JSContextRef C,JSValueRef V){
    auto S=JSValueToStringCopy(C,V,nullptr);
    TArray<char> B;B.SetNumUninitialized(JSStringGetMaximumUTF8CStringSize(S));
    JSStringGetUTF8CString(S,B.GetData(),B.Num());JSStringRelease(S);
    return UTF8_TO_TCHAR(B.GetData());
}
JSValueRef FShoreWater::Eval(const char* Source){
    auto Text=JSStringCreateWithUTF8CString(Source);JSValueRef Error=nullptr;
    auto Value=JSEvaluateScript(Context,Text,nullptr,nullptr,1,&Error);JSStringRelease(Text);
    if(Error)UE_LOG(LogTemp,Fatal,TEXT("Water script: %s"),*ToText(Context,Error));
    return Value;
}
FShoreWater::FShoreWater(){
    FString Program;
    if(!FFileHelper::LoadFileToString(Program,*(FPaths::ProjectContentDir()/TEXT("water.js"))))
        UE_LOG(LogTemp,Fatal,TEXT("Missing exported water solver"));
    Eval(TCHAR_TO_UTF8(*Program));Step=JSValueToObject(Context,Eval("stepWater"),nullptr);
}
void FShoreWater::Touch(double X,double Z){
    const FString Script=FString::Printf(TEXT("sim.touch(%.8f,%.8f,.75,.52)"),X,Z);
    Eval(TCHAR_TO_UTF8(*Script));
}
void FShoreWater::StartLiveContacts(){
    Eval("startLiveWater()");
}
bool FShoreWater::PawTouch(double X,double Z,double Level,double Strength){
    const FString Script=FString::Printf(TEXT("sim.touchShore(%.8f,%.8f,%.8f,%.8f,.08)"),X,Z,Level,Strength);
    return JSValueToBoolean(Context,Eval(TCHAR_TO_UTF8(*Script)));
}
FString FShoreWater::Measurements(){return ToText(Context,Eval("measurements.join('\\n')"));}
void FShoreWater::Advance(UTexture2D* Target){
    JSValueRef Error=nullptr;
    auto Value=JSObjectCallAsFunction(Context,Step,nullptr,0,nullptr,&Error);
    if(Error) UE_LOG(LogTemp,Fatal,TEXT("Water tick: %s"),*ToText(Context,Error));
    auto View=JSValueToObject(Context,Value,nullptr);
    auto Buffer=JSObjectGetTypedArrayBuffer(Context,View,nullptr);
    const auto Offset=JSObjectGetTypedArrayByteOffset(Context,View,nullptr);
    const auto Size=JSObjectGetTypedArrayByteLength(Context,View,nullptr);
    check(Size==128*96*4);
    TArray<uint8> Bytes;
    Bytes.Append(static_cast<uint8*>(JSObjectGetArrayBufferBytesPtr(Context,Buffer,nullptr))+Offset,Size);
    FTextureRHIRef Tex=Target->GetResource()->TextureRHI;
    ENQUEUE_RENDER_COMMAND(TarnWaterUpload)([Tex,Data=MoveTemp(Bytes)](FRHICommandListImmediate& Cmd){
        Cmd.UpdateTexture2D(Tex,0,FUpdateTextureRegion2D(0,0,0,0,128,96),128*4,Data.GetData());
    });
}
