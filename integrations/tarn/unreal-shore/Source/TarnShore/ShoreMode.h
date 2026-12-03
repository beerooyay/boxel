#pragma once
#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "ShoreMode.generated.h"
class UProceduralMeshComponent;
class UMaterialInstanceDynamic;
struct FShoreReplay;
class FShoreWater;
class FShoreWalk;
class FShoreWalkEffects;
UCLASS()
class AShoreMode : public AGameModeBase {
    GENERATED_BODY()
public:
    AShoreMode();
    virtual void StartPlay() override;
    virtual void Tick(float Dt) override;
    virtual void EndPlay(const EEndPlayReason::Type Reason) override;
private:
    UPROPERTY() TObjectPtr<UProceduralMeshComponent> Shore;
    UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> Surface;
    UPROPERTY() TObjectPtr<UTexture2D> Wet;
    FShoreReplay* Replay=nullptr;
    int32 Frame=0, Age=0;
    double Clock=0;
    bool Sparse=true, Auto=false;
    FShoreWater* WaterSolver=nullptr;
    FShoreWalk* Walk=nullptr;
    class FTarnidMovement* Tarnids=nullptr;
    FShoreWalkEffects* WalkEffects=nullptr;
    int32 WalkFrame=0, WalkFrameCap=0;
    bool RecordWalk=false, CheckWalk=false, WalkOverview=false;
    FString WalkOutput;
    TOptional<FVector> WalkPrintFocus;
    double WalkSeconds=0., PreviousWalkSeconds=-1., WalkWarmup=.35;
    void FrameShoreWalk(float Dt);
    UPROPERTY() TObjectPtr<UTexture2D> Waves;
    TArray<double> WaterTimes;
    double WaterClock=0;
    UPROPERTY() TObjectPtr<class UPointLightComponent> SoilFill;
    int32 TrackTick=0, ReelAge=0;
    bool ShoreReel=false,ReelCheck=false;
    void FrameShoreReel();
    double RiverY=-4460.;
    void FollowRiver(double Y);
    bool WaterProof=false;
    bool LakeProof=false,LakeFilm=false;
    TArray<double> LakeFrames;
    double LastLakeFrame=0;
    UPROPERTY() class UPointLightComponent* PortraitLight=nullptr;
    UPROPERTY() UProceduralMeshComponent* Rivergale=nullptr;
    FTransform LeafView,TrunkView;
    int LakeView=0;
    void SetLakeView(int Index);
    void ResetReplay();
    void Benchmark();
};
