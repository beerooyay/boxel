#pragma once
#include "CoreMinimal.h"

class FShoreWater;
class FShoreWalk;
struct FShorePawContact;
class UMaterialInstanceDynamic;
class UTexture2D;

// Stores one compressed sole imprint at each actual foot plant. The native
// shore material uses the height gradients to light the banks of the divots.
class FShoreWalkEffects {
    UTexture2D* Tracks;
    FShoreWater* Water;
    UMaterialInstanceDynamic* WaterSurface;
    double Seconds=0.;
    int32 NextRipple=0;
    TArray<uint8> Pixels;
    void Stamp(const FShoreWalk& Walk, const FShorePawContact& Paw, double Load);
public:
    FShoreWalkEffects(UMaterialInstanceDynamic* Surface, FShoreWater* Solver, UMaterialInstanceDynamic* WaterMID);
    void Advance(double Dt);
    void Contact(const FShoreWalk& Walk, const FShorePawContact& Paw);
};
