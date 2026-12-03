#pragma once

#include "CoreMinimal.h"

class UWorld;
class USkeletalMeshComponent;
class ASkeletalMeshActor;

// Metrics in Unreal centimetres. Paw order matches the skinned mesh bake.
struct FShorePawSoles {
    void Load(const FString& Path);
    float Sample(int32 Paw, double Column, double Row) const;
    int32 Size = 0;
    float Spacing = 0.f;
    float HeightRange = 0.f;
    float CycleSeconds = 0.f;
    float StrideCm = 0.f;
    float Stance[4]{};
    float PhaseOffsets[4]{};
    FVector ModelOffset[4]{};
private:
    TArray<uint8> Samples;
};

struct FShorePawContact {
    FVector Location;
    FVector LeftAxis;
    FVector ForwardAxis;
    float DepthCm;
    int32 Paw;
};

class FShoreWalk {
public:
    static constexpr double WaterEntryAlpha = .39;
    FShoreWalk(UWorld* World, const float* ShoreSamples, bool bSprint = false);
    void Advance(double Seconds, TArray<FShorePawContact>& Out);
    double Duration() const { return RunDuration; }
    FVector2D SampleSurface(const FVector2D& Position) const;
    FVector Center = FVector::ZeroVector;
    FVector Heading = FVector::ForwardVector;
    FShorePawSoles Soles;
private:
    void Pose(double AnimationTime);
    FVector SolePosition(int32 Paw) const;
    FVector2D SampleBed(const FVector2D& Position, bool bRelief) const;
    TArray<float> Heights;
    TArray<uint8> Relief;
    ASkeletalMeshActor* Animal = nullptr;
    USkeletalMeshComponent* Body = nullptr;
    FQuat ModelAxes = FQuat::Identity;
    FVector LocalCenter[4]{};
    FVector LocalLeft[4]{};
    FVector LocalForward[4]{};
    int32 LastPlantCycle[4]{-1,-1,-1,-1};
    double Period = 0.;
    double RunDuration = 14.;
    float GroundOffsetCm = 94.9865f;
    double PreviousSeconds = -1.;
    FVector Support = FVector::ZeroVector;
};
