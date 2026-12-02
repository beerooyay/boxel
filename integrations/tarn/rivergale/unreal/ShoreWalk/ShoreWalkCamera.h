#pragma once

#include "CoreMinimal.h"
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

inline constexpr int32 ShorePrintFirstFrame = 308;
inline constexpr int32 ShorePrintEndFrame = 354;

inline void TarnShoreWalkView(ACameraActor* Camera, const FVector& PawGround, const FVector& Forward,
                              float FilmAlpha, float WaterEntryAlpha, const FVector* SandMark = nullptr)
{
    const FVector Along = Forward.GetSafeNormal2D();
    const FVector WaterSide = FVector::CrossProduct(Along, FVector::UpVector);
    const float Entry = FMath::Clamp(WaterEntryAlpha, .28f, .74f);
    const float Progress = FMath::Clamp(FilmAlpha, 0.f, 1.f);
    const auto FromBed = [&](const FVector& Local)
    {
        return Along * Local.X + WaterSide * Local.Y + FVector::UpVector * Local.Z;
    };
    static const bool Overview = FParse::Param(FCommandLine::Get(), TEXT("ShoreWalkOverview"));
    if (Overview)
    {
        const float Sweep = FMath::SmoothStep(.05f, .95f, Progress);
        const FVector Eye = PawGround + FromBed(FMath::Lerp(FVector(135, 405, 156), FVector(96, 505, 167), Sweep));
        const FVector Look = PawGround + FromBed(FVector(-6, 0, 106));
        Camera->SetActorLocationAndRotation(Eye, (Look - Eye).Rotation());
        Camera->GetCameraComponent()->SetFieldOfView(FMath::Lerp(53.f, 54.f, Sweep));
        return;
    }
    const float Detail = FMath::SmoothStep(Entry * .26f, Entry * .73f, Progress);
    const float Crossing = FMath::SmoothStep(Entry - .095f, Entry + .005f, Progress);
    const float Widen = FMath::SmoothStep(.70f, .92f, Progress);

    // Shoot back towards the grove. The taller bank grasses sit behind the paws.
    FVector Eye = FMath::Lerp(FVector(70, 380, 177), FVector(-41, 146, 173), Detail);
    FVector Look = FMath::Lerp(FVector(0, 0, 59), FVector(-43, 10, 7), Detail);
    Eye = FMath::Lerp(Eye, FVector(68, 149, 159), Crossing);
    Look = FMath::Lerp(Look, FVector(10, 10, 14), Crossing);
    Eye = FMath::Lerp(Eye, FVector(101, 350, 178), Widen);
    Look = FMath::Lerp(Look, FVector(-16, 0, 56), Widen);

    FVector WorldEye = PawGround + FromBed(Eye);
    FVector WorldLook = PawGround + FromBed(Look);
    float FieldOfView = 53.f - 5.f * Detail + 3.f * Widen;
    if (SandMark && Progress >= (ShorePrintFirstFrame/30.)/14. - .00001
        && Progress < (ShorePrintEndFrame/30.)/14. - .00001)
    {
        // Inspect an actual, already uncovered print. The crossing continues in real time.
        const float Dolly=FMath::SmoothStep(ShorePrintFirstFrame/30.f,ShorePrintEndFrame/30.f,Progress*14.f);
        WorldLook=*SandMark+FromBed(FVector(2.f*Dolly,1.,0.));
        WorldEye=*SandMark+FromBed(FVector(-23.f+5.f*Dolly,56.f,77.f-5.f*Dolly));
        FieldOfView=43.f;
    }
    Camera->SetActorLocationAndRotation(WorldEye, (WorldLook - WorldEye).Rotation());
    Camera->GetCameraComponent()->SetFieldOfView(FieldOfView);
}
