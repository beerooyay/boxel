#pragma once
#include "CoreMinimal.h"
#include "Mac/MacSystemIncludes.h"
#include <JavaScriptCore/JSContextRef.h>
#include <JavaScriptCore/JSStringRef.h>
#include <JavaScriptCore/JSTypedArray.h>

// Run Tarn's original wet-tile solver in the Mac process; only the renderer changes.
class FShoreWater {
    JSGlobalContextRef Context=JSGlobalContextCreate(nullptr);
    JSObjectRef Step=nullptr;
    JSValueRef Eval(const char* Source);
public:
    FShoreWater();
    ~FShoreWater(){JSGlobalContextRelease(Context);}
    void Advance(UTexture2D* Target);
    void Touch(double X,double Z);
    void StartLiveContacts();
    bool PawTouch(double X,double Z,double Level,double Strength);
    FString Measurements();
};
