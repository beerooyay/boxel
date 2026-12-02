#include "ShoreWalk.h"
#include "Animation/AnimSequence.h"
#include "Animation/SkeletalMeshActor.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/MemoryReader.h"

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
    checkf(!Reader.IsError() && FMemory::Memcmp(Magic,"RGPW",4)==0 && Version==2 && N>=2 && N<=512
           && Spacing>0 && HeightRange>0 && Bytes.Num()==96+4*N*N,TEXT("Invalid paw sole bake: %s"),*Path);
    Size=int32(N);
    for(FVector& Offset:ModelOffset){
        float X=0,Y=0,Z=0;
        Reader << X << Y << Z;
        // glTF X = animal-left, Y = up, Z = forward for this import.
        Offset=FVector(X,Z,Y);
    }
    Reader << CycleSeconds << StrideCm << Stance;
    checkf(CycleSeconds>0 && StrideCm>0 && Stance>0 && Stance<1,TEXT("Invalid walk timing in %s"),*Path);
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

FShoreWalk::FShoreWalk(UWorld* World,const float* ShoreSamples) {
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
        const bool HasWalk=Motion.GetString(Section,TEXT("Walk"),WalkPath);
        const bool HasSoles=Motion.GetString(Section,TEXT("Soles"),SolePath);
        checkf(HasMesh && HasWalk && HasSoles,TEXT("Incomplete Rivergale motion install: %s"),*MotionConfig);
    }
    Soles.Load(FPaths::ProjectContentDir()/SolePath);
    auto* Mesh=LoadObject<USkeletalMesh>(nullptr,*MeshPath);
    auto* Walk=LoadObject<UAnimSequence>(nullptr,*WalkPath);
    checkf(Mesh && Walk && FMath::IsNearlyEqual(Walk->GetPlayLength(),Soles.CycleSeconds,.001f),
           TEXT("Rivergale walk and its paw contact data must have the same period: %s"),*WalkPath);
    Body->SetSkeletalMesh(Mesh);
    Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    Body->VisibilityBasedAnimTickOption=EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
    Body->SetAnimationMode(EAnimationMode::AnimationSingleNode);
    Body->SetAnimation(Walk);
    Body->SetPlayRate(0.f);
    Body->SetComponentTickEnabled(false);
    Period=Walk->GetPlayLength();
    const FVector ModelForward=FVector::RightVector; // +Y on the imported mesh
    const FVector ModelLeft=FVector::ForwardVector;  // +X
    ModelAxes=FRotationMatrix::MakeFromXZ(ModelForward,FVector::UpVector).ToQuat();
    Heading=FVector(1.,-10./1080.,0.).GetSafeNormal();
    for(int32 I=0;I<4;++I){
        checkf(Body->GetBoneIndex(PawNames[I])!=INDEX_NONE,TEXT("Missing paw %s"),*PawNames[I].ToString());
        const FTransform Ref(Mesh->GetComposedRefPoseMatrix(PawNames[I]));
        LocalCenter[I]=Ref.InverseTransformVector(Soles.ModelOffset[I]);
        // The stamp grid is rasterized in the horizontal plane at mid-stance.
        Pose(FMath::Fmod(1.-Soles.PhaseOffsets[I]+.5*Soles.Stance,1.)*Period);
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
    const double X=FMath::Clamp(64.+Position.X/50.,0.,127.9999);
    const double Y=FMath::Clamp(64.+Position.Y/50.,0.,127.9999);
    // Use the same triangles and shore-relief samples as BuildShoreGround.
    auto Vertex=[&](double VX,double VY) {
        const int I=FMath::Min(127,FMath::FloorToInt(VX)),J=FMath::Min(127,FMath::FloorToInt(VY));
        const double U=VX-I,V=VY-J;
        FVector2D P;
        for(int C=0;C<2;++C) {
            const float* H=&Heights[2*(J*129+I)+C];
            P[C]=100.*(U+V<1. ? H[0]+U*(H[2]-H[0])+V*(H[258]-H[0])
                               : H[260]+(1.-U)*(H[258]-H[260])+(1.-V)*(H[2]-H[260]));
        }
        const int RX=FMath::RoundToInt(VX*32)%128, RY=FMath::RoundToInt(VY*32)%128;
        const double Fade=FMath::Clamp((8.-FMath::Max(FMath::Abs(VX-64.),FMath::Abs(VY-64.)))*.5,0.,1.);
        P.X+=(Relief[RY*128+RX]/255.-.5)*5.*Fade*FMath::Clamp(FMath::Abs(P.X-P.Y)/6.,0.,1.);
        return P;
    };
    const double SX=(X>=56. && X<72.)?1./16.:1., SY=(Y>=56. && Y<72.)?1./16.:1.;
    const double X0=FMath::FloorToDouble(X/SX)*SX, Y0=FMath::FloorToDouble(Y/SY)*SY;
    const double U=(X-X0)/SX,V=(Y-Y0)/SY;
    const FVector2D B=Vertex(X0+SX,Y0),C=Vertex(X0,Y0+SY);
    if(U+V<1.) {const auto A=Vertex(X0,Y0);return A+U*(B-A)+V*(C-A);}
    const auto D=Vertex(X0+SX,Y0+SY);
    return D+(1.-U)*(C-D)+(1.-V)*(B-D);
}

void FShoreWalk::Advance(double Seconds, TArray<FShorePawContact>& Out) {
    Out.Reset();
    Seconds=FMath::Clamp(Seconds,0.,Duration);
    const FVector2D XY=Start+FVector2D(Heading)*(Soles.StrideCm*Seconds/Period);
    const auto Surface=SampleSurface(XY);
    // Smooth the terrain normal over a paw span so a pebble cannot pitch the whole body.
    constexpr double HalfSpan=24.;
    const double Dx=(SampleSurface(XY+FVector2D(HalfSpan,0)).X-SampleSurface(XY-FVector2D(HalfSpan,0)).X)/(2.*HalfSpan);
    const double Dy=(SampleSurface(XY+FVector2D(0,HalfSpan)).X-SampleSurface(XY-FVector2D(0,HalfSpan)).X)/(2.*HalfSpan);
    const FVector Up=FVector(-Dx,-Dy,1.).GetSafeNormal();
    const FQuat Rotation=FRotationMatrix::MakeFromZX(Up,Heading).ToQuat()*ModelAxes.Inverse();
    Center=FVector(XY,Surface.X);
    Animal->SetActorLocationAndRotation(Center,Rotation);
    Pose(FMath::Fmod(Seconds,Period));

    // Fit the support plane to the soles of the currently loaded paws.
    const FVector Side=FVector::CrossProduct(FVector::UpVector,Heading);
    FVector2D Arm[4];
    double Gap[4],Weight[4],Total=0.,MeanGap=0.;
    FVector2D MeanArm(0.,0.);
    const double Phase=FMath::Fmod(Seconds/Period,1.);
    for(int I=0;I<4;++I) {
        const FVector Sole=SolePosition(I);
        const FVector Relative=Sole-Center;
        Arm[I]=FVector2D(FVector::DotProduct(Relative,Heading),FVector::DotProduct(Relative,Side));
        Gap[I]=Sole.Z-SampleSurface(FVector2D(Sole)).X;
        const double FootPhase=FMath::Fmod(Phase+Soles.PhaseOffsets[I],1.);
        Weight[I]=.025+FMath::SmoothStep(0.,.085,FootPhase)*(1.-FMath::SmoothStep(Soles.Stance-.14,double(Soles.Stance),FootPhase));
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
    Center.Z-=MeanGap+Pitch*MeanArm.X+Roll*MeanArm.Y;
    const FVector SupportUp=(Up-Heading*Pitch-Side*Roll).GetSafeNormal();
    Animal->SetActorLocationAndRotation(Center,FRotationMatrix::MakeFromZX(SupportUp,Heading).ToQuat()*ModelAxes.Inverse());
    // Follow the bank slope through the shot without riding individual pebbles.
    const FVector2D Rail=FVector2D(Heading)*20.;
    Center.Z=(SampleSurface(XY-2.*Rail).X+4.*SampleSurface(XY-Rail).X+
              6.*Surface.X+4.*SampleSurface(XY+Rail).X+SampleSurface(XY+2.*Rail).X)/16.;
    for(int32 I=0;I<4;++I){
        const double Cycle=Seconds/Period+Soles.PhaseOffsets[I];
        const int32 Plant=FMath::FloorToInt(Cycle);
        const double FootPhase=Cycle-Plant;
        if(Plant==LastPlantCycle[I] || FootPhase>=Soles.Stance || (Plant==0 && Soles.PhaseOffsets[I]>0))continue;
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
