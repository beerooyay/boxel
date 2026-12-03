#pragma once
#include "CoreMinimal.h"
#include "UObject/StrongObjectPtr.h"
#include "Engine/SkeletalMesh.h"
class UPoseableMeshComponent;
class UWorld;

struct FTarnidClip {
    TArray<FTransform> Keys;
    int32 Frames=0;
    double Duration=0, Stride=0;
    float Duty[4]={}, Offsets[4]={};
};

struct FTarnidPadInfluence {
    int32 Bone;
    FVector Point;
    double Weight;
};
using FTarnidPadProbe = TArray<FTarnidPadInfluence,TInlineAllocator<4>>;

struct FTarnidLibrary {
    TArray<FTarnidPadProbe> PadProbes[4];
    TArray<FTransform> InverseBind;
    TStrongObjectPtr<USkeletalMesh> Mesh;
    TMap<FName,FTarnidClip> Clips;
    double Floor=0, SwimWaterline=0;
};

// One shared phase clock keeps alternating contacts aligned across speed changes.
class FTarnidMovement {
public:
    FTarnidMovement(UWorld* World,const float* Terrain);
    void Tick(double Dt);
private:
    void Load(int32 SpeciesIndex);
    void Select(int32 NewIndex);
    double HeightAt(FVector2D XY,int32 Channel) const;
    double Height(int32 Channel) const { return HeightAt(Position,Channel); }
    void PlaceFeet(double Weight, double Sample);
    FVector Anchors[4];
    bool Planted[4]={};
    bool Record=false, StrideReview=false, ForeReview=false, ForeGaits=false, ChestReview=false;
    UWorld* World;
    UPoseableMeshComponent* Body;
    TArray<float> Bed;
    TArray<uint8> Relief;
    bool TracePadSkin=false;
    FTarnidLibrary Libraries[4];
    TArray<FTransform> TransitionFrom;
    FVector2D Position{-410.,-95.};
    FVector SurfaceUp=FVector::UpVector;
    FVector Eye=FVector::ZeroVector;
    FName Mode=NAME_None, OutgoingMode=NAME_None;
    double OutgoingPhase=0., LastSample=0., BlendSeconds=.16, ApproachSpeed=0.;
    bool SpringReview=false;
    double ReviewSeconds=0.;
    double UprightFraming=0.;
    double WaterBlend=-1.,Phase=0,Age=0,Yaw=0,JumpTime=-1,Blend=1,Floor=0,Speed=0,ChargeTime=0,JumpPower=0;
    int32 Index=0,ReviewFrame=0,ReviewSpecies=INDEX_NONE;
    bool Upright=false,Swimming=false,Review=false;
    FString ReviewDir;
};
