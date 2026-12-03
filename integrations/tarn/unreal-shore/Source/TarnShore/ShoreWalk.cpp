#include "ShoreWalk.h"
#include "ShoreBed.h"
#include "Animation/AnimSequence.h"
#include "Animation/SkeletalMeshActor.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "ProfilingDebugging/CsvProfiler.h"
#include "Serialization/MemoryReader.h"

CSV_DEFINE_CATEGORY(Rivergale, true);

namespace {
const FString LegacyMeshPath=TEXT("/Game/TarnidLab/MeshyPalmWalk/Rivergale_Meshy_Motion/SkeletalMeshes/Rivergale_Meshy_Motion");
const FName PawNames[]={TEXT("ForePaw_L"),TEXT("ForePaw_R"),TEXT("HindPaw_L"),TEXT("HindPaw_R")};
const FVector2D Start(-435.,-92.);
}

void FShorePawSoles::Load(const FString& Path) {
    TArray<uint8> Bytes;
    checkf(FFileHelper::LoadFileToArray(Bytes,*Path),TEXT("Missing Meshy Rivergale sole bake: %s"),*Path);
    FMemoryReader Reader(Bytes);
    char Magic[4]{}; uint32 Version=0, N=0;
    Reader.Serialize(Magic,4);
    Reader << Version << N << Spacing << HeightRange;
    const uint32 HeaderBytes = Version == 3 ? 108 : 96;
    checkf(!Reader.IsError() && FMemory::Memcmp(Magic,"RGPW",4)==0 && (Version==2 || Version==3) && N>=2 && N<=512
           && Spacing>0 && HeightRange>0 && Bytes.Num()==HeaderBytes+4*N*N,TEXT("Invalid paw sole bake: %s"),*Path);
    Size=int32(N);
    for(FVector& Offset:ModelOffset){
        float X=0,Y=0,Z=0;
        Reader << X << Y << Z;
        // glTF X = animal-left, Y = up, Z = forward for this import.
        Offset=FVector(X,Z,Y);
    }
    Reader << CycleSeconds << StrideCm;
    for (int32 I=0; I<4; ++I) {
        if (Version==3 || I==0) Reader << Stance[I];
        else Stance[I]=Stance[0];
        checkf(Stance[I]>0 && Stance[I]<1,TEXT("Invalid stance duration in %s"),*Path);
    }
    checkf(CycleSeconds>0 && StrideCm>0,TEXT("Invalid locomotion timing in %s"),*Path);
    for(float& Offset:PhaseOffsets){
        Reader << Offset;
        checkf(Offset>=0 && Offset<1,TEXT("Invalid paw phase in %s"),*Path);
    }
    Samples.SetNumUninitialized(4*Size*Size);
    Reader.Serialize(Samples.GetData(),Samples.Num());
}
float FShorePawSoles::Sample(int32 Paw,double Column,double Row) const {
    if(Column<0 || Row<0 || Column>=Size-1 || Row>=Size-1)return 0.f;
    const int32 X=FMath::FloorToInt(Column), Y=FMath::FloorToInt(Row);
    const uint8* P=&Samples[(Paw*Size+Y)*Size+X];
    const float U=float(Column-X), V=float(Row-Y);
    return FMath::Lerp(FMath::Lerp(float(P[0]),float(P[1]),U),
                       FMath::Lerp(float(P[Size]),float(P[Size+1]),U),V)/255.f;
}

FShoreWalk::FShoreWalk(UWorld* World,const float* ShoreSamples,bool bSprint) {
    Heights.Append(ShoreSamples,129*129*2);
    checkf(FFileHelper::LoadFileToArray(Relief,*(FPaths::ProjectContentDir()/TEXT("shore-relief.bin")))&&Relief.Num()==128*128,
           TEXT("Missing relief map for Rivergale paw contacts"));
    Animal=World->SpawnActor<ASkeletalMeshActor>();
    Body=Animal->GetSkeletalMeshComponent();
    Body->SetMobility(EComponentMobility::Movable);
    FString MeshPath=LegacyMeshPath;
    FString WalkPath=LegacyMeshPath+TEXT("LowWalk");
    FString SolePath=TEXT("rivergale-paw-soles.bin");
    const FString MotionConfig=FPaths::ProjectConfigDir()/TEXT("TarnRivergaleMotion.ini");
    FConfigFile Motion;
    if (FPaths::FileExists(MotionConfig)) {
        Motion.Read(MotionConfig);
        const TCHAR* Section=TEXT("RivergaleMotion");
        const bool HasMesh=Motion.GetString(Section,TEXT("Mesh"),MeshPath);
        const bool HasWalk=Motion.GetString(Section,bSprint?TEXT("Sprint"):TEXT("Walk"),WalkPath);
        const bool HasSoles=Motion.GetString(Section,bSprint?TEXT("SprintSoles"):TEXT("Soles"),SolePath);
        Motion.GetFloat(Section,TEXT("GroundOffsetCm"),GroundOffsetCm);
        checkf(HasMesh && HasWalk && HasSoles,TEXT("Incomplete Rivergale motion install: %s"),*MotionConfig);
    }
    else checkf(!bSprint,TEXT("Install the shared Rivergale sprint before playing it"));
    Soles.Load(FPaths::ProjectContentDir()/SolePath);
    auto* Mesh=LoadObject<USkeletalMesh>(nullptr,*MeshPath);
    auto* Walk=LoadObject<UAnimSequence>(nullptr,*WalkPath);
    checkf(Mesh && Walk && FMath::IsNearlyEqual(Walk->GetPlayLength(),Soles.CycleSeconds,.001f),
           TEXT("Rivergale walk and its paw contact data must have the same period: %s"),*WalkPath);
    Body->SetSkeletalMesh(Mesh);
    Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Body->VisibilityBasedAnimTickOption=EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
    Body->bEnableUpdateRateOptimizations=false;
    Body->SetAnimationMode(EAnimationMode::AnimationSingleNode);
    Body->SetAnimation(Walk);
    Body->SetPlayRate(0.f);
    Body->SetComponentTickEnabled(false);
    Period=Walk->GetPlayLength();
    if (bSprint) RunDuration=760. * Period / Soles.StrideCm;
    const FVector ModelForward=FVector::RightVector; // +Y on the imported mesh
    const FVector ModelLeft=FVector::ForwardVector;  // +X
    ModelAxes=FRotationMatrix::MakeFromXZ(ModelForward,FVector::UpVector).ToQuat();
    Heading=FVector(1.,-10./1080.,0.).GetSafeNormal();
    for(int32 I=0;I<4;++I){
        checkf(Body->GetBoneIndex(PawNames[I])!=INDEX_NONE,TEXT("Missing paw %s"),*PawNames[I].ToString());
        const FTransform Ref(Mesh->GetComposedRefPoseMatrix(PawNames[I]));
        LocalCenter[I]=Ref.InverseTransformVector(Soles.ModelOffset[I]);
        // The stamp grid is rasterized in the horizontal plane at mid-stance.
        Pose(FMath::Fmod(1.-Soles.PhaseOffsets[I]+.5*Soles.Stance[I],1.)*Period);
        const FTransform AtPlant=Body->GetSocketTransform(PawNames[I]);
        LocalForward[I]=AtPlant.InverseTransformVector(ModelForward);
        LocalLeft[I]=AtPlant.InverseTransformVector(ModelLeft);
    }
    Pose(0.);
    UE_LOG(LogTemp,Display,TEXT("SHOREWALK_MESH %s clip=%s cycle=%.3f stride=%.2f cm mask=%dx%d"),
           *Mesh->GetName(),*Walk->GetName(),Period,Soles.StrideCm,Soles.Size,Soles.Size);
}
void FShoreWalk::Pose(double AnimationTime) {
    Body->SetPosition(float(AnimationTime),false);
    Body->TickAnimation(0.f,false);
    Body->RefreshBoneTransforms();
}
FVector FShoreWalk::SolePosition(int32 Paw) const {
    return Body->GetSocketTransform(PawNames[Paw]).TransformPosition(LocalCenter[Paw]);
}

FVector2D FShoreWalk::SampleSurface(const FVector2D& Position) const {
    return SampleBed(Position,true);
}

FVector2D FShoreWalk::SampleBed(const FVector2D& Position,bool bRelief) const {
    return SampleShoreBed(Heights, Relief, Position, bRelief);
}

void FShoreWalk::Advance(double Seconds, TArray<FShorePawContact>& Out) {
    Out.Reset();
    Seconds=FMath::Clamp(Seconds,0.,RunDuration);
    const FVector2D XY=Start+FVector2D(Heading)*(Soles.StrideCm*Seconds/Period);
    const auto BedZ=[this](const FVector2D& P) { return SampleBed(P,false).X; };
    const FVector2D Rail=FVector2D(Heading)*20.;
    const double RailZ=(BedZ(XY-2.*Rail)+4.*BedZ(XY-Rail)+6.*BedZ(XY)+4.*BedZ(XY+Rail)+BedZ(XY+2.*Rail))/16.;
    // Follow the bank at body scale. Paw marks still use the detailed bed.
    constexpr double HalfSpan=24.;
    const double Dx=(BedZ(XY+FVector2D(HalfSpan,0))-BedZ(XY-FVector2D(HalfSpan,0)))/(2.*HalfSpan);
    const double Dy=(BedZ(XY+FVector2D(0,HalfSpan))-BedZ(XY-FVector2D(0,HalfSpan)))/(2.*HalfSpan);
    const FVector Up=FVector(-Dx,-Dy,1.).GetSafeNormal();
    const FQuat Rotation=FRotationMatrix::MakeFromZX(Up,Heading).ToQuat()*ModelAxes.Inverse();
    const FVector Base(XY,RailZ+GroundOffsetCm);
    Animal->SetActorLocationAndRotation(Base,Rotation);
    Pose(FMath::Fmod(Seconds,Period));

    // Only loaded paws steer the torso. Fade out the fit over the sprint's flight phases.
    const FVector Side=FVector::CrossProduct(FVector::UpVector,Heading);
    const FVector2D Across=FVector2D(Side)*7.;
    const FVector2D Along=FVector2D(Heading)*7.;
    FVector2D Arm[4];
    double Gap[4],Weight[4],Total=0.,Load=0.,MeanGap=0.;
    FVector2D MeanArm(0.,0.);
    const double Phase=FMath::Fmod(Seconds/Period,1.);
    for(int I=0;I<4;++I) {
        const FVector Sole=SolePosition(I);
        const FVector Relative=Sole-Base;
        Arm[I]=FVector2D(FVector::DotProduct(Relative,Heading),FVector::DotProduct(Relative,Side));
        const FVector2D P(Sole);
        const double Floor=(2.*SampleSurface(P).X+SampleSurface(P+Across).X+SampleSurface(P-Across).X+
                            SampleSurface(P+Along).X+SampleSurface(P-Along).X)/6.;
        Gap[I]=Sole.Z-Floor;
        const double FootPhase=FMath::Fmod(Phase+Soles.PhaseOffsets[I],1.);
        const double Stance=Soles.Stance[I];
        const double Loading=FMath::SmoothStep(0.,Stance*.15,FootPhase)*
                             (1.-FMath::SmoothStep(Stance*.76,Stance,FootPhase));
        Load+=Loading;
        Weight[I]=.01+Loading;
        Total+=Weight[I]; MeanArm+=Arm[I]*Weight[I]; MeanGap+=Gap[I]*Weight[I];
    }
    MeanArm/=Total;MeanGap/=Total;
    double XX=75.,YY=28.,XYMix=0.,XG=0.,YG=0.;
    for(int I=0;I<4;++I) {
        const FVector2D A=Arm[I]-MeanArm;
        const double W=Weight[I], G=Gap[I]-MeanGap;
        XX+=W*A.X*A.X;YY+=W*A.Y*A.Y;XYMix+=W*A.X*A.Y;
        XG+=W*A.X*G;YG+=W*A.Y*G;
    }
    const double Det=XX*YY-XYMix*XYMix;
    const double Pitch=FMath::Clamp((-XG*YY+YG*XYMix)/Det,-.065,.065);
    const double Roll=FMath::Clamp((-YG*XX+XG*XYMix)/Det,-.12,.12);
    const FVector Loaded(-MeanGap-Pitch*MeanArm.X-Roll*MeanArm.Y,Pitch,Roll);
    const FVector Target=Loaded*FMath::SmoothStep(0.,.58,Load);
    // Time-based filtering keeps brief terrain corrections from jerking the body at either frame rate.
    const double Blend=PreviousSeconds<0. || Seconds<PreviousSeconds ? 1. :
        1.-FMath::Exp(-(Seconds-PreviousSeconds)/.072);
    Support=FMath::Lerp(Support,Target,Blend);
    PreviousSeconds=Seconds;
    const FVector SupportUp=(Up-Heading*Support.Y-Side*Support.Z).GetSafeNormal();
    Animal->SetActorLocationAndRotation(Base+FVector::UpVector*Support.X,
        FRotationMatrix::MakeFromZX(SupportUp,Heading).ToQuat()*ModelAxes.Inverse());
    Center=FVector(XY,RailZ);
    CSV_CUSTOM_STAT(Rivergale, MotionSeconds, Seconds, ECsvCustomStatOp::Set);
    CSV_CUSTOM_STAT(Rivergale, BodyCorrectionCm, Support.X, ECsvCustomStatOp::Set);
    CSV_CUSTOM_STAT(Rivergale, RawCorrectionCm, Target.X, ECsvCustomStatOp::Set);
    CSV_CUSTOM_STAT(Rivergale, RollRadians, Support.Z, ECsvCustomStatOp::Set);
    CSV_CUSTOM_STAT(Rivergale, RawRollRadians, Target.Z, ECsvCustomStatOp::Set);
    for(int32 I=0;I<4;++I){
        const double Cycle=Seconds/Period+Soles.PhaseOffsets[I];
        const int32 Plant=FMath::FloorToInt(Cycle);
        const double FootPhase=Cycle-Plant;
        if(Plant==LastPlantCycle[I] || FootPhase>=Soles.Stance[I] || (Plant==0 && Soles.PhaseOffsets[I]>0))continue;
        const FVector Sole=SolePosition(I);
        const FVector2D Bed=SampleSurface(FVector2D(Sole));
        const double SoleGap=Sole.Z-Bed.X;
        if(SoleGap>1.45)continue;
        const FTransform Paw=Body->GetSocketTransform(PawNames[I]);
        Out.Add({FVector(Sole.X,Sole.Y,Bed.X),Paw.TransformVector(LocalLeft[I]),
                 Paw.TransformVector(LocalForward[I]),float(Bed.Y-Bed.X),I});
        LastPlantCycle[I]=Plant;
        UE_LOG(LogTemp,Display,TEXT("SHOREWALK_PLANT %.3f %s (%.2f, %.2f, %.2f) depth %.2f cm sole gap %.2f cm"),
               Seconds,*PawNames[I].ToString(),Sole.X,Sole.Y,Bed.X,Bed.Y-Bed.X,SoleGap);
    }
}
