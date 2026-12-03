#pragma once
#include "CoreMinimal.h"

// Share the same waterline and slope rules between the terrain tint and the distant tufts.
inline float MeadowCover(float AboveWater,float Up){
    return FMath::SmoothStep(.25f,1.0f,AboveWater)*FMath::SmoothStep(.69f,.92f,Up);
}
