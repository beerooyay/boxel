#include "TarnidMovement.h"
#include "ShoreBed.h"
#include "Serialization/MemoryReader.h"
#include "Misc/FileHelper.h"
#include "Animation/Skeleton.h"
#include "Components/PoseableMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Paths.h"
#include "UnrealClient.h"
#include "HAL/IConsoleManager.h"

namespace {
const TCHAR* Species[]={TEXT("Rivergale"),TEXT("Bracken"),TEXT("Pandan"),TEXT("Ajax")};
const TCHAR* Modes[]={TEXT("Idle"),TEXT("Walk"),TEXT("Trot"),TEXT("Bound"),TEXT("Swim"),TEXT("Upright"),TEXT("TurnLeft"),TEXT("TurnRight"),TEXT("Leap")};

bool IsStride(FName Mode){
    return Mode==TEXT("Walk") || Mode==TEXT("Trot") || Mode==TEXT("Canter") || Mode==TEXT("Bound") ||
           Mode==TEXT("TurnLeft") || Mode==TEXT("TurnRight") || Mode==TEXT("Upright");
}

bool IsUpright(FName Mode){
    return Mode==TEXT("Upright") || Mode==TEXT("UprightIdle");
}

// Pick the closest incoming pose while favouring paws already on the ground.
double MatchStride(const FTarnidClip& Clip,const TArray<FTransform>& Current,const bool* Planted){
    const int32 Bones=Current.Num();
    double Best=MAX_dbl, Phase=0.;
    for(int32 F=0;F<Clip.Frames-1;++F){
        double Cost=0.;
        const double P=double(F)/(Clip.Frames-1);
        for(int32 B=0;B<Bones;++B){
            const double Dot=Current[B].GetRotation()|Clip.Keys[F*Bones+B].GetRotation();
            Cost+=1.-FMath::Square(Dot);
        }
        for(int32 K=0;K<4;++K){
            const bool Loaded=FMath::Fmod(P+Clip.Offsets[K],1.)<Clip.Duty[K];
            if(Loaded!=Planted[K])Cost+=.24;
        }
        if(Cost<Best){Best=Cost;Phase=P;}
    }
    return Phase;
}
}
FTarnidMovement::FTarnidMovement(UWorld* InWorld,const float* Terrain):World(InWorld){
    Bed.Append(Terrain,129*129*2);
    if (!FFileHelper::LoadFileToArray(Relief, *(FPaths::ProjectContentDir()/TEXT("shore-relief.bin"))) || Relief.Num()!=128*128)
        UE_LOG(LogTemp,Fatal,TEXT("Missing 128 x 128 coastal relief"));

    auto* Actor=World->SpawnActor<AActor>();
    Body=NewObject<UPoseableMeshComponent>(Actor);
    Actor->SetRootComponent(Body);Body->RegisterComponent();
    Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
    World->GetFirstPlayerController()->SetShowMouseCursor(false);
    Review=FParse::Value(FCommandLine::Get(),TEXT("TarnidReview="),ReviewDir);
    FString ReviewName;
    if(Review && FParse::Value(FCommandLine::Get(),TEXT("TarnidReviewSpecies="),ReviewName)){
        for(int32 I=0;I<UE_ARRAY_COUNT(Species);++I){
            if(ReviewName.Equals(Species[I],ESearchCase::IgnoreCase))ReviewSpecies=I;
        }
        if(ReviewSpecies==INDEX_NONE)UE_LOG(LogTemp,Fatal,TEXT("Unknown TarnidReviewSpecies %s"),*ReviewName);
    }
    SpringReview=Review && FParse::Param(FCommandLine::Get(),TEXT("TarnidSpringReview"));
    ForeReview=Review && FParse::Param(FCommandLine::Get(),TEXT("TarnidForeReview"));
    ChestReview=ForeReview && FParse::Param(FCommandLine::Get(),TEXT("TarnidChestReview"));
    StrideReview=FParse::Param(FCommandLine::Get(),TEXT("TarnidStrideReview"));
    TracePadSkin=ForeReview && FParse::Param(FCommandLine::Get(),TEXT("TarnidPadTrace"));
    ForeGaits=ForeReview && FParse::Param(FCommandLine::Get(),TEXT("TarnidForeGaits"));
    Record=FParse::Param(FCommandLine::Get(),TEXT("TarnidRecord"));
    if(Review)IFileManager::Get().MakeDirectory(*ReviewDir,true);
    for(int32 I=0;I<4;I++)Load(I);
    Select(0);
}
void FTarnidMovement::Load(int32 SpeciesIndex){
    auto& Library=Libraries[SpeciesIndex];
    FConfigFile Config;
    Config.Read(FPaths::ProjectConfigDir()/TEXT("TarnidLocomotion.ini"));
    FString Path;
    if(!Config.GetString(Species[SpeciesIndex],TEXT("Mesh"),Path))UE_LOG(LogTemp,Fatal,TEXT("Missing Tarnid locomotion mesh for %s"),Species[SpeciesIndex]);
    auto* Mesh=LoadObject<USkeletalMesh>(nullptr,*Path);check(Mesh);
    Library.Mesh.Reset(Mesh);
    const auto& Ref=Mesh->GetRefSkeleton();
    Config.GetDouble(Species[SpeciesIndex],TEXT("Floor"),Library.Floor);
    Library.SwimWaterline=-.13*Library.Floor;
    Config.GetDouble(Species[SpeciesIndex],TEXT("SwimWaterline"),Library.SwimWaterline);
    TArray<uint8> Bytes;
    FString File=FPaths::ProjectContentDir()/TEXT("TarnLocomotion/Data")/(FString(Species[SpeciesIndex])+TEXT(".bin"));
    if(!FFileHelper::LoadFileToArray(Bytes,*File))UE_LOG(LogTemp,Fatal,TEXT("Missing motion data %s"),*File);
    FMemoryReader Reader(Bytes);
    uint32 Magic,Version,Bones,Count;Reader<<Magic<<Version<<Bones<<Count;
    checkf(Magic==0x314e5254 && (Version==1 || Version==2) && Bones==Ref.GetNum() && (Count==UE_ARRAY_COUNT(Modes) || Count==11),TEXT("Incompatible motion library"));
    auto ReadName=[&](){ANSICHAR Text[33]={};Reader.Serialize(Text,32);return FName(ANSI_TO_TCHAR(Text));};
    TArray<int32> Mapping;
    for(uint32 J=0;J<Bones;J++){int32 B=Ref.FindBoneIndex(ReadName());check(B!=INDEX_NONE);Mapping.Add(B);}
    for(uint32 G=0;G<Count;G++){
        auto& Clip=Library.Clips.Add(ReadName());
        float Duration,Stride;Reader<<Clip.Frames<<Duration<<Stride;
        if(Version==1){
            float Shared;Reader<<Shared;
            for(float& Duty:Clip.Duty)Duty=Shared;
        }else Reader.Serialize(Clip.Duty,sizeof(Clip.Duty));
        Reader.Serialize(Clip.Offsets,sizeof(Clip.Offsets));Clip.Duration=Duration;Clip.Stride=Stride;
        check(Clip.Frames>1 && Clip.Frames<1000);
        Clip.Keys.SetNumUninitialized(Clip.Frames*Bones);
        for(int32 F=0;F<Clip.Frames;F++)for(int32 B:Mapping){
            float V[7];Reader.Serialize(V,sizeof(V));
            const auto& Bind=Ref.GetRefBonePose()[B];
            FQuat Q(V[3],V[4],V[5],V[6]);Q.Normalize();
            Clip.Keys[F*Bones+B]=FTransform(Bind.GetRotation()*Q,Bind.GetTranslation()+FVector(V[0],V[1],V[2]),Bind.GetScale3D());
        }
    }
    check(!Reader.IsError() && Reader.AtEnd());
    for(const TCHAR* Required:Modes)check(Library.Clips.Contains(Required));
    FString ProbeFile;
    if (Config.GetString(Species[SpeciesIndex],TEXT("PadProbes"),ProbeFile)) {
        TArray<uint8> Probes;
        if (!FFileHelper::LoadFileToArray(Probes,*(FPaths::ProjectContentDir()/TEXT("TarnLocomotion/Data")/ProbeFile)))
            UE_LOG(LogTemp,Fatal,TEXT("Missing planted paw samples %s"),*ProbeFile);
        FMemoryReader Input(Probes);
        uint32 Header; Input << Header;
        check(Header==0x31444150); // PAD1 in little endian
        for (auto& Pad : Library.PadProbes) {
            uint32 Samples; Input << Samples; check(Samples<=64);
            for (uint32 J=0; J<Samples; ++J) {
                auto& Probe=Pad.AddDefaulted_GetRef();
                uint32 CountBones; Input << CountBones; check(CountBones>0 && CountBones<=12);
                for (uint32 K=0; K<CountBones; ++K) {
                    ANSICHAR Name[33]={}; Input.Serialize(Name,32);
                    const int32 Bone=Ref.FindBoneIndex(FName(ANSI_TO_TCHAR(Name))); check(Bone!=INDEX_NONE);
                    float X,Y,Z,W; Input << X << Y << Z << W;
                    Probe.Add({Bone,FVector(X,Y,Z),W});
                }
            }
        }
        check(!Input.IsError() && Input.AtEnd());
        TArray<FTransform> Bind;
        for (int32 I=0; I<Ref.GetNum(); ++I) {
            const auto& Rest=Ref.GetRefBonePose()[I];
            const int32 Parent=Ref.GetParentIndex(I);
            Bind.Add(Parent==INDEX_NONE ? Rest : Rest*Bind[Parent]);
            Library.InverseBind.Add(Bind[I].Inverse());
        }
    }
}
void FTarnidMovement::Select(int32 NewIndex){
    Index=NewIndex;
    const auto& Library=Libraries[Index];
    Floor=Library.Floor;Body->SetSkinnedAssetAndUpdate(Library.Mesh.Get());
    Speed=0;ChargeTime=0;Age=0;WaterBlend=-1.;Upright=false;OutgoingMode=NAME_None;ApproachSpeed=0.;LastSample=0.;JumpPower=0.;
    const auto& Ref=Library.Mesh->GetRefSkeleton();
    for(bool& Held:Planted)Held=false;
    Mode=NAME_None;Blend=1;Phase=0;JumpTime=-1;TransitionFrom.Reset();
    UprightFraming=0.;
    UE_LOG(LogTemp,Display,TEXT("TARNID_READY %s bones=%d"),Species[Index],Ref.GetNum());
}
double FTarnidMovement::HeightAt(FVector2D XY,int32 Channel)const{
    return SampleShoreBed(Bed, Relief, XY, false)[Channel];
}
void FTarnidMovement::Tick(double Dt){
    auto* PC=World->GetFirstPlayerController();
    double Move=FMath::Clamp(double(PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftY))+(PC->IsInputKeyDown(EKeys::W)?1.:0.)-(PC->IsInputKeyDown(EKeys::S)?1.:0.),-1.,1.);
    double Turn=FMath::Clamp(double(PC->GetInputAnalogKeyState(EKeys::Gamepad_LeftX))+
        (PC->IsInputKeyDown(EKeys::D)?1.:0.)-(PC->IsInputKeyDown(EKeys::A)?1.:0.),-1.,1.);
    if(PC->WasInputKeyJustPressed(EKeys::Three))GEngine->SetMaxFPS(30);
    if(PC->WasInputKeyJustPressed(EKeys::Six))GEngine->SetMaxFPS(60);
    if(!Review && PC->WasInputKeyJustPressed(EKeys::P)){
        IConsoleVariable* Scale=IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage"));
        if(Scale){
            const float Percent=Scale->GetFloat()>0.f && Scale->GetFloat()<=75.f?100.f:75.f;
            Scale->Set(Percent,ECVF_SetByConsole);
            UE_LOG(LogTemp,Display,TEXT("TARNID_RENDER_SCALE %.0f"),Scale->GetFloat());
            GEngine->AddOnScreenDebugMessage(805,2.f,FColor::White,FString::Printf(TEXT("Render scale  %.0f%%"),Percent));
        }
    }
    bool Run=PC->IsInputKeyDown(EKeys::LeftShift),Fast=PC->IsInputKeyDown(EKeys::LeftControl);
    bool Canter=PC->IsInputKeyDown(EKeys::R);
    bool Held=PC->IsInputKeyDown(EKeys::SpaceBar);
    bool Jump=PC->WasInputKeyJustReleased(EKeys::SpaceBar);
    if(PC->WasInputKeyJustPressed(EKeys::Tab)){Select((Index+1)%4);Jump=false;}
    if(PC->WasInputKeyJustPressed(EKeys::B))Upright=!Upright;
    if(SpringReview){
        constexpr double ShotSeconds=13.;
        const int32 Shot=FMath::FloorToInt((ReviewSeconds+1.e-6)/ShotSeconds);
        if(Shot>=(ReviewSpecies==INDEX_NONE?4:1)){FPlatformMisc::RequestExit(false);return;}
        const double T=ReviewSeconds-Shot*ShotSeconds;
        if(ReviewFrame==0 || T<Dt*.5){
            Select(ReviewSpecies==INDEX_NONE?Shot:ReviewSpecies);
            Position=FVector2D(-455.,-115.);Yaw=12.4;Eye=FVector::ZeroVector;
        }
        Move=(T<.25 || (T>=7.65 && T<9.4) || T>12.30)?0.:1.;Turn=0.;
        Run=T>=1.55 && T<2.85;Canter=T>=2.85 && T<4.15;Fast=T>=4.15 && T<7.65;
        Held=(T>=5.55 && T<6.18) || (T>=8.15 && T<8.25);
        Jump=!Held && ChargeTime>0.;
        Upright=T>=9.15 && T<12.65;
        ReviewSeconds+=Dt;
    }else if(Review){
        const int32 ShotFrames=ChestReview?120:ForeReview?210:StrideReview?300:270;
        int32 Frame=ReviewFrame%ShotFrames;
        if(Frame==0){
            const int32 Shot=ReviewFrame/ShotFrames;
            if(Shot>=(ReviewSpecies==INDEX_NONE?UE_ARRAY_COUNT(Species):1)){FPlatformMisc::RequestExit(false);return;}
            Select(ReviewSpecies==INDEX_NONE?Shot:ReviewSpecies);Position=(StrideReview||ForeReview)?FVector2D(-550,-132):FVector2D(-410,-95);Yaw=ForeGaits?11.:0.;Eye=FVector::ZeroVector;Speed=0;
        }
        Move=Frame<10?0.:Frame<20?-1.:1.;Turn=Frame>=30&&Frame<50?.65:Frame>=50&&Frame<70?-.65:0.;Run=Frame>=65&&Frame<100;Fast=Frame>=100&&Frame<135;
        Jump=Frame==136;if(Jump)ChargeTime=.2*Index;Upright=Frame>=200&&Frame<235;
        if(StrideReview){
            Move=1.;Turn=0.;Run=false;Fast=false;Upright=false;
            Jump=Frame==144;
            if(Jump)ChargeTime=.16+.12*Index;
        }
        if(ForeReview){
            Move=1.;Turn=0.;Run=false;Fast=false;Upright=false;Jump=Frame==124;
            if(Jump)ChargeTime=.32;
        }
        if(ForeGaits){
            Run=Frame<70;Fast=Frame>=70 && Frame<140;Jump=false;ChargeTime=0;
        }
        if((ForeGaits && Frame==140) || (!ForeReview && Frame==(StrideReview?230:235))){
            int32 Best=0;float Depth=0;
            for(int32 I=0;I<129*129;I++)if(Bed[2*I+1]-Bed[2*I]>Depth){Depth=Bed[2*I+1]-Bed[2*I];Best=I;}
            Position=FVector2D((Best%129-64)*50,(Best/129-64)*50);Eye=FVector::ZeroVector;WaterBlend=-1.;
        }
    }
    double Ground=Height(0),Water=Height(1);
    const auto& Clips=Libraries[Index].Clips;
    const auto& Leap=Clips.FindChecked(TEXT("Leap"));
    const bool EnterWater=JumpTime<0. || JumpTime/Leap.Duration>=.698;
    Swimming=EnterWater && Water-Ground>(Swimming?.30:.43)*(-Floor);
    if(Swimming){ChargeTime=0.;JumpTime=-1.;}
    if(Held && !Swimming && JumpTime<0){
        if(ChargeTime==0.)ApproachSpeed=Speed;
        ChargeTime=FMath::Min(.8,ChargeTime+Dt);
    }
    const bool Loading=Held && ChargeTime>0. && JumpTime<0;
    const auto Preload=[](double HeldSeconds){return .115*FMath::SmoothStep(0.,.8,HeldSeconds);};
    if(Jump && !Swimming && JumpTime<0){
        JumpTime=Leap.Duration*Preload(ChargeTime);
        JumpPower=FMath::Clamp(ChargeTime/.8,0.,1.);
        if(Review)UE_LOG(LogTemp,Display,TEXT("TARN_RELEASE %s charge=%.4f"),Species[Index],JumpPower);
        ChargeTime=0.;
    }
    FName Next=TEXT("Idle");
    if(JumpTime>=0 || Loading)Next=TEXT("Leap");
    else if(Swimming)Next=TEXT("Swim");
    else if(Upright)Next=FMath::Abs(Move)<.01 && Clips.Contains(TEXT("UprightIdle"))?TEXT("UprightIdle"):TEXT("Upright");
    else if(Fast && Move>0)Next=TEXT("Bound");
    else if(Canter && Move>0 && Clips.Contains(TEXT("Canter")))Next=TEXT("Canter");
    else if(Run && Move>0)Next=TEXT("Trot");
    else if(FMath::Abs(Turn)>.1)Next=Turn<0?TEXT("TurnLeft"):TEXT("TurnRight");
    else if(FMath::Abs(Move)>.01)Next=TEXT("Walk");
    if(Next!=Mode){
        const bool Striding=IsStride(Mode);
        OutgoingMode=Striding && Blend>=1.?Mode:NAME_None;
        OutgoingPhase=LastSample;
        if(IsStride(Next) && (Striding || Mode==TEXT("Leap") || Mode==TEXT("UprightIdle")))
            Phase=MatchStride(Clips.FindChecked(Next),Body->BoneSpaceTransforms,Planted);
        if((!Striding || !IsStride(Next)) && !(IsUpright(Mode) && IsUpright(Next)))
            for(bool& Contact:Planted)Contact=false;
        // Raising the chest through a full rear takes longer than changing
        // footfall timing once the animal is already standing on its hinds.
        const double RemainingBlend=BlendSeconds*(1.-Blend);
        BlendSeconds=(IsUpright(Next)!=IsUpright(Mode))?.46:FMath::Max(.16,RemainingBlend);
        TransitionFrom=Body->BoneSpaceTransforms;Blend=Mode.IsNone()?1.:0.;Mode=Next;
        UE_LOG(LogTemp,Display,TEXT("TARNID_STATE %s %s"),Species[Index],*Mode.ToString());
    }
    const auto& C=Libraries[Index].Clips.FindChecked(Mode);
    double TargetSpeed=Move*C.Stride/C.Duration;
    if(Loading)TargetSpeed=0.;
    if(JumpTime>=0){
        // Gather while charging. Recover the approach velocity through push-off.
        TargetSpeed=FMath::Abs(Move)>.01?ApproachSpeed:0.;
        if(FMath::Abs(TargetSpeed)<1.)TargetSpeed=Move*Clips.FindChecked(TEXT("Walk")).Stride/Clips.FindChecked(TEXT("Walk")).Duration;
    }
    if(JumpTime<0 || JumpTime/Leap.Duration<.308)
        Speed=FMath::Lerp(Speed,TargetSpeed,1.-FMath::Exp(-Dt*(Loading?16.:9.)));
    Yaw+=Turn*Dt*(Move>0?75.:105.);
    FVector Heading(FMath::Cos(FMath::DegreesToRadians(Yaw)),FMath::Sin(FMath::DegreesToRadians(Yaw)),0);
    Position+=FVector2D(Heading)*Speed*Dt;
    Position.X=FMath::Clamp(Position.X,-3090.,3090.);Position.Y=FMath::Clamp(Position.Y,-3090.,3090.);
    double Rate=(Mode==TEXT("Idle")||Mode==TEXT("UprightIdle")||Swimming)?1./C.Duration:
        FMath::Max(C.Stride>0?FMath::Abs(Speed)/C.Stride:0.,FMath::Abs(Turn)*.65/C.Duration);
    Phase=FMath::Fmod(Phase+1.+(Speed<-.1?-1.:1.)*Dt*Rate,1.);
    double Sample=Loading?Preload(ChargeTime):JumpTime>=0?FMath::Min(JumpTime/C.Duration,1.):Phase;
    LastSample=Sample;
    double Frame=Sample*(C.Frames-1);int32 A=(int32)Frame,B=FMath::Min(A+1,C.Frames-1);
    Blend=FMath::Min(1.,Blend+Dt/BlendSeconds);double Ease=Blend*Blend*(3-2*Blend);
    auto& Local=Body->BoneSpaceTransforms;int32 N=Local.Num();
    check(C.Keys.Num()==C.Frames*N);
    const FTarnidClip* Out=Blend<1.?Clips.Find(OutgoingMode):nullptr;
    double OutFrame=0.;
    if(Out){
        OutgoingPhase=FMath::Frac(OutgoingPhase+1.+Dt*Speed/Out->Stride);
        OutFrame=OutgoingPhase*(Out->Frames-1);
    }
    double JumpPoseStrength=1.;
    if(Mode==TEXT("Leap")){
        // Sample the same contact sequence at different effort levels.
        // A tap needs less crouch and recoil and a smaller airborne tuck.
        const double Effort=Loading?ChargeTime/.8:JumpPower;
        const double Gather=1.-FMath::SmoothStep(.14,.30,Sample);
        const double Recoil=FMath::SmoothStep(.74,.86,Sample);
        const double Reduction=.18+.32*FMath::Max(Gather,Recoil);
        JumpPoseStrength-=Reduction*(1.-FMath::SmoothStep(0.,.75,Effort));
    }
    for(int32 I=0;I<N;I++){
        FTransform T;T.Blend(C.Keys[A*N+I],C.Keys[B*N+I],Frame-A);
        if(JumpPoseStrength<1.){
            const FTransform FullPose=T;
            T.Blend(C.Keys[I],FullPose,JumpPoseStrength);
        }
        if(Blend<1){
            FTransform From=TransitionFrom[I];
            if(Out){
                const int32 F=FMath::FloorToInt(OutFrame);
                From.Blend(Out->Keys[F*N+I],Out->Keys[(F+1)*N+I],OutFrame-F);
            }
            Local[I].Blend(From,T,Ease);
        }else Local[I]=T;
    }
    if(Mode!=TEXT("TurnLeft") && Mode!=TEXT("TurnRight")){
        for(const TCHAR* Joint:{TEXT("Chest"),TEXT("Neck")}){
            int32 I=Body->GetBoneIndex(Joint);
            if(I!=INDEX_NONE) Local[I].SetRotation(FQuat(FVector::UpVector,FMath::DegreesToRadians(Turn*3.))*Local[I].GetRotation());
        }
    }
    constexpr double LiftOff=.308,Touchdown=.698;
    const double Apex=(-Floor)*(.20+.85*JumpPower);
    const double FlightSeconds=FMath::Sqrt(8.*Apex/980.);
    if(JumpTime>=0){
        // Integrate piecewise so crossing lift-off or touchdown inside a tick
        // gives the same release and landing times at 30 and 60 Hz.
        double Elapsed=Dt;
        for(const double End:{LiftOff,Touchdown,1.}){
            const double Remaining=End*C.Duration-JumpTime;
            if(Remaining<=0.)continue;
            const double Scale=End==Touchdown?FlightSeconds/((Touchdown-LiftOff)*C.Duration):1.;
            const double Used=FMath::Min(Elapsed,Remaining*Scale);
            JumpTime+=Used/Scale;Elapsed-=Used;
        }
        if(JumpTime>=C.Duration-1.e-8)JumpTime=-1.;
    }
    double Buoyancy=Swimming?1.:0.;
    WaterBlend=WaterBlend<0.?Buoyancy:FMath::FInterpTo(WaterBlend,Buoyancy,Dt,9.);
    double Z=FMath::Lerp(Height(0)-Floor,Height(1)-Libraries[Index].SwimWaterline,WaterBlend);
    if(Mode==TEXT("Leap")){
        double Air=FMath::Clamp((Sample-LiftOff)/(Touchdown-LiftOff),0.,1.);
        Z+=4.*Air*(1.-Air)*Apex;
    }
    // Pitch the body with the bank before solving individual paws. Otherwise
    // the elbow absorbs the full shore incline on every stride.
    const double Span=FMath::Clamp(-Floor*.65,25.,60.);
    auto Slope=[&](FVector2D Offset){
        return (HeightAt(Position+Offset,0)-HeightAt(Position-Offset,0))/(2*Span);
    };
    FVector2D Gradient(Slope({Span,0}),Slope({0,Span}));
    Gradient=Gradient.GetClampedToMaxSize(.40);
    const FVector Normal=FVector(-Gradient.X,-Gradient.Y,1.).GetSafeNormal();
    // Keep the bank under the loaded limbs. Level out in flight and
    // recover the bank normal before the leading forepaw takes weight.
    const double AirTilt=Mode==TEXT("Leap")?FMath::SmoothStep(.20,.36,Sample)*(1.-FMath::SmoothStep(.57,.70,Sample)):0.;
    const FVector TargetUp=Swimming?FVector::UpVector:FMath::Lerp(Normal,FVector::UpVector,AirTilt).GetSafeNormal();
    SurfaceUp=Age==0?TargetUp:FMath::VInterpTo(SurfaceUp,TargetUp,Dt,12.).GetSafeNormal();
    const FQuat Orientation=FRotationMatrix::MakeFromZY(SurfaceUp,Heading).ToQuat();
    FVector Base(Position.X,Position.Y,Z);
    Base+=(SurfaceUp-FVector::UpVector)*(-Floor);
    Body->SetWorldLocationAndRotation(Base,Orientation);
    if(Review && ReviewFrame<65 && ReviewFrame%4==0){
        const auto& Ref=Body->GetSkinnedAsset()->GetRefSkeleton();
        int32 P=Ref.FindBoneIndex(TEXT("Pelvis"));
        UE_LOG(LogTemp,Display,TEXT("TARN_GROUND_TEST f=%d Z=%.1f H=%.1f root=%.1f ref=%.1f pelvis=%.1f cliproot=%.1f"),ReviewFrame,Z,Height(0),Local[0].GetTranslation().Z,Ref.GetRefBonePose()[0].GetTranslation().Z,Local[P].GetTranslation().Z,C.Keys[A*N].GetTranslation().Z);
    }
    auto TraceArm=[&](const TCHAR* Stage){
        const auto& Ref=Body->GetSkinnedAsset()->GetRefSkeleton();
        TArray<FTransform,TInlineAllocator<64>> Component;
        for(int32 I=0;I<Local.Num();++I){
            const int32 Parent=Ref.GetParentIndex(I);
            Component.Add(Parent==INDEX_NONE?Local[I]:Local[I]*Component[Parent]);
        }
        if (TracePadSkin && FCString::Strcmp(Stage,TEXT("terrain"))==0 && Mode==TEXT("Walk") && ReviewFrame%3==0) {
            const FTransform Model = Body->GetComponentTransform();
            TArray<FTransform,TInlineAllocator<64>> Bind;
            for (int32 I=0; I<Local.Num(); ++I) {
                const int32 Parent = Ref.GetParentIndex(I);
                const FTransform Rest = Ref.GetRefBonePose()[I];
                Bind.Add(Parent==INDEX_NONE ? Rest : Rest*Bind[Parent]);
                const FTransform Skin = Bind[I].Inverse()*Component[I]*Model;
                const FQuat Q = Skin.GetRotation();
                const FVector T = Skin.GetTranslation();
                const FVector S = Skin.GetScale3D();
                UE_LOG(LogTemp,Display,TEXT("TARN_PAD_SKIN %d %s %.7f %s %.7f %.7f %.7f %.7f %.5f %.5f %.5f %.5f %.5f %.5f"),
                    ReviewFrame,Species[Index],Sample,*Ref.GetBoneName(I).ToString(),
                    Q.X,Q.Y,Q.Z,Q.W,T.X,T.Y,T.Z,S.X,S.Y,S.Z);
            }
        }
        for(const TCHAR* Name:{TEXT("Chest"),TEXT("Scapula_R"),TEXT("UpperFore_R"),TEXT("LowerFore_R"),TEXT("Carpus_R"),TEXT("ForePaw_R")}){
            const int32 I=Ref.FindBoneIndex(Name);
            if(I==INDEX_NONE)continue;
            const FVector V=Component[I].GetLocation();
            UE_LOG(LogTemp,Display,TEXT("TARN_FORE %d %s %s %.7f %.4f %s %s %.4f %.4f %.4f"),ReviewFrame,Species[Index],*Mode.ToString(),Sample,Ease,Stage,Name,V.X,V.Y,V.Z);
        }
        // Measure both upper arms in rib-cage space, including the side facing the
        // camera. A forearm can track its bone perfectly while its elbow rides up.
        const int32 Chest=Ref.FindBoneIndex(TEXT("Chest"));
        if(Chest==INDEX_NONE)return;
        for(const TCHAR* SideName:{TEXT("L"),TEXT("R")}){
            const int32 Shoulder=Ref.FindBoneIndex(FName(FString(TEXT("UpperFore_"))+SideName));
            const int32 Elbow=Ref.FindBoneIndex(FName(FString(TEXT("LowerFore_"))+SideName));
            if(Shoulder==INDEX_NONE||Elbow==INDEX_NONE)continue;
            const FVector Arm=Component[Chest].InverseTransformVectorNoScale(Component[Elbow].GetLocation()-Component[Shoulder].GetLocation());
            UE_LOG(LogTemp,Display,TEXT("TARN_UPPER %d %s %s %.7f %s %s %.3f %.3f %.3f"),
                ReviewFrame,Species[Index],*Mode.ToString(),Sample,Stage,SideName,
                FMath::RadiansToDegrees(FMath::Atan2(-Arm.Y,-Arm.Z)),-Arm.Y,-Arm.Z);
        }
    };
    const bool Trace=ForeReview;
    if(Trace)TraceArm(TEXT("authored"));
    PlaceFeet(Ease,Sample);
    if(Trace)TraceArm(TEXT("terrain"));
    if(SpringReview){
        const auto& Library=Libraries[Index];
        const auto& Ref=Body->GetSkinnedAsset()->GetRefSkeleton();
        TArray<FTransform,TInlineAllocator<64>> Bones;
        TArray<FTransform,TInlineAllocator<64>> Skin;
        for(int32 I=0;I<N;++I){
            const int32 Parent=Ref.GetParentIndex(I);
            Bones.Add(Parent<0?Local[I]:Local[I]*Bones[Parent]);
            if(!Library.InverseBind.IsEmpty())Skin.Add(Library.InverseBind[I]*Bones[I]*Body->GetComponentTransform());
        }
        for(const TCHAR* Name:{TEXT("Pelvis"),TEXT("Chest"),TEXT("Neck"),TEXT("Head")}){
            const FVector V=Bones[Ref.FindBoneIndex(FName(Name))].GetTranslation();
            UE_LOG(LogTemp,Display,TEXT("TARN_SPRING_JOINT %d %s %.4f %.4f %.4f"),ReviewFrame,Name,V.X,V.Y,V.Z);
        }
        for(int32 K=0;K<4;++K){
            TArray<double,TInlineAllocator<64>> Gaps;
            for(const auto& Probe:Library.PadProbes[K]){
                FVector V=FVector::ZeroVector;
                for(const auto& Influence:Probe)V+=Influence.Weight*Skin[Influence.Bone].TransformPosition(Influence.Point);
                Gaps.Add(V.Z-SampleShoreBed(Bed,Relief,FVector2D(V),true).X);
            }
            if(!Gaps.IsEmpty()){
                Gaps.Sort();
                UE_LOG(LogTemp,Display,TEXT("TARN_SPRING_PAD %d %d %d %.4f %.4f"),ReviewFrame,K,int(Planted[K]),Gaps[Gaps.Num()/10],Gaps[Gaps.Num()/2]);
            }
        }
    }
    Body->MarkRefreshTransformDirty();
    FVector Side(-Heading.Y,Heading.X,0);
    const bool OnHindFeet=IsUpright(Mode);
    UprightFraming=FMath::Lerp(UprightFraming,OnHindFeet?1.:0.,1.-FMath::Exp(-Dt*9.));
    FVector Look=Base+FVector(0,0,-Floor*(.08+.48*UprightFraming));
    FVector Desired=Look-Heading*160.-Side*(320.-Floor*.6*UprightFraming)+FVector(0,0,105);
    if(Review){
        // Drift behind the animal during the bound and takeoff to expose spine yaw.
        const double FrameInShot=ReviewFrame%270;
        const double Rear=FMath::SmoothStep(50.,135.,FrameInShot)*(1.-FMath::SmoothStep(185.,235.,FrameInShot));
        const double ViewAngle=FMath::DegreesToRadians(70.+85.*Rear);
        Desired=Look+340.*(Heading*FMath::Cos(ViewAngle)-Side*FMath::Sin(ViewAngle))+FVector(0,0,105.+55.*Rear);
    }
    if(SpringReview){
        Desired=Look+Heading*65.-Side*(FMath::Clamp(-Floor*4.7,260.,455.)-Floor*.8*UprightFraming)+FVector(0,0,52.);
        UE_LOG(LogTemp,Display,TEXT("TARN_SPRING %d %s %s %.6f %.4f %.4f %.3f %.3f %.3f"),ReviewFrame,Species[Index],*Mode.ToString(),Sample,ChargeTime,JumpPower,Speed,Z-Height(0)+Floor,Ease);
    }
    if(Review && StrideReview){
        const double F=ReviewFrame%300;
        const double Angle=FMath::DegreesToRadians(55.+43.*FMath::SmoothStep(12.,110.,F));
        const double Distance=FMath::Clamp(285.-.85*Floor,315.,375.);
        Desired=Look+Distance*(Heading*FMath::Cos(Angle)-Side*FMath::Sin(Angle))+FVector(0,0,84.);

    }
    if(ForeReview){
        // Frame the shoulder attachment through the toes in the same shot on
        // all four rigs. Frame against the bind pose so the camera never
        // cancels out the very elbow and shoulder motion we want to inspect.
        const auto* Mesh=Body->GetSkinnedAsset();
        const auto Bind=[Mesh](const TCHAR* Bone){
            return Mesh->GetComposedRefPoseMatrix(FName(Bone)).GetOrigin();
        };
        const FVector Blade=Bind(TEXT("Scapula_L")),Paw=Bind(TEXT("ForePaw_L"));
        const double Height=FMath::Abs(Blade.Z-Paw.Z);
        FVector DetailCenter=FMath::Lerp(Paw,Blade,.48);
        if(SpringReview){
            const FVector HindCenter=FMath::Lerp(Bind(TEXT("HindPaw_L")),Bind(TEXT("Pelvis")),.53);
            DetailCenter=FMath::Lerp(DetailCenter,HindCenter,UprightFraming);
        }
        Look=Body->GetComponentTransform().TransformPosition(DetailCenter);
        const double Angle=FMath::DegreesToRadians(ForeGaits?90.:75.+16.*FMath::SmoothStep(8.,95.,double(ReviewFrame%210)));
        Desired=Look+FMath::Max(80.,Height*1.92)*(Heading*FMath::Cos(Angle)-Side*FMath::Sin(Angle))+FVector(0,0,Height*.16);
        if(ChestReview){
            // Keep the camera on the bind frame so it shows the chest rolling
            // and the neck stabilizing above it during left and right support.
            Look=Body->GetComponentTransform().TransformPosition(FMath::Lerp(Bind(TEXT("Chest")),Bind(TEXT("Neck")),.25));
            Desired=Look+Height*(2.65*Heading-1.05*Side+FVector(0,0,.62));
        }
    }
    Eye=Eye.IsNearlyZero()?Desired:FMath::VInterpTo(Eye,Desired,Dt,7.);
    if(Trace){
        const FRotationMatrix Camera((Look-Eye).Rotation());
        const FVector Right=Camera.GetUnitAxis(EAxis::Y),Up=Camera.GetUnitAxis(EAxis::Z),Forward=Camera.GetUnitAxis(EAxis::X);
        const auto& Ref=Body->GetSkinnedAsset()->GetRefSkeleton();
        TArray<FTransform,TInlineAllocator<64>> Pose;
        for(int32 I=0;I<Local.Num();++I){
            const int32 P=Ref.GetParentIndex(I);
            Pose.Add(P<0?Local[I]:Local[I]*Pose[P]);
        }
        for(const TCHAR* Name:{TEXT("Scapula_L"),TEXT("UpperFore_L"),TEXT("LowerFore_L"),TEXT("Carpus_L"),TEXT("ForePaw_L"),TEXT("ForeKnuckle_L")}){
            const int32 I=Ref.FindBoneIndex(Name);
            if(I<0)continue;
            const FVector V=Body->GetComponentTransform().TransformPosition(Pose[I].GetLocation())-Eye;
            const double Size=2*FMath::Tan(FMath::DegreesToRadians(21.5))*FVector::DotProduct(Forward,V);
            UE_LOG(LogTemp,Display,TEXT("TARN_FORE_UV %d %s %.6f %.6f"),ReviewFrame,Name,.5+FVector::DotProduct(Right,V)/Size,.5-FVector::DotProduct(Up,V)/Size);
        }
    }
    PC->GetViewTarget()->SetActorLocationAndRotation(Eye,(Look-Eye).Rotation());
    Age+=Dt;
    if(!Review && Age<7. && GEngine)GEngine->AddOnScreenDebugMessage(804,0.12f,FColor::White,
        FString::Printf(TEXT("%s   |   W/S move   A/D turn   Shift jog   R run   Ctrl sprint   hold/release Space jump   B upright   Tab switch   3/6 fps cap   P render scale"),Species[Index]));
    if(Review){
        if((Record || ReviewFrame%15==10) && !FParse::Param(FCommandLine::Get(),TEXT("TarnidNoShots")))FScreenshotRequest::RequestScreenshot(ReviewDir/FString::Printf(TEXT("review-%04d.png"),ReviewFrame),false,false);
        ReviewFrame++;
    }
}

void FTarnidMovement::PlaceFeet(double Weight, double Sample){
    if(Mode==TEXT("Swim") || (Mode==TEXT("Leap") && Libraries[Index].Clips.FindChecked(Mode).Duty[0]>=1.f))return;
    auto& Local=Body->BoneSpaceTransforms;
    const auto& Ref=Body->GetSkinnedAsset()->GetRefSkeleton();
    TArray<FTransform,TInlineAllocator<64>> Pose;
    Pose.SetNumUninitialized(Local.Num());
    for(int32 I=0;I<Local.Num();I++){
        int32 Parent=Ref.GetParentIndex(I);Pose[I]=Parent>=0?Local[I]*Pose[Parent]:Local[I];
    }
    const FTransform Model=Body->GetComponentTransform();
    const auto& Clip=Libraries[Index].Clips.FindChecked(Mode);
    const auto& Library=Libraries[Index];
    const bool SettlePads=Mode==TEXT("Leap") || IsUpright(Mode) || Mode==TEXT("Idle") || Mode==TEXT("Walk") || Mode==TEXT("TurnLeft") || Mode==TEXT("TurnRight");
    TArray<FTransform,TInlineAllocator<64>> Skin;
    if (SettlePads && !Library.InverseBind.IsEmpty()) {
        for (int32 I=0; I<Pose.Num(); ++I)
            Skin.Add(Library.InverseBind[I]*Pose[I]*Model);
    }
    for(int32 K=0;K<4;K++){
        bool Front=(K%2)==1;
        if(Front && IsUpright(Mode)){Planted[K]=false;continue;}
        FString Suffix=K<2?TEXT("_L"):TEXT("_R");
        auto Bone=[&](const TCHAR* Stem){return Ref.FindBoneIndex(FName(FString(Stem)+Suffix));};
        int32 Hip=Bone(Front?TEXT("UpperFore"):TEXT("Thigh"));
        int32 Elbow=Bone(Front?TEXT("LowerFore"):TEXT("Shin"));
        int32 Ankle=Bone(Front?TEXT("Carpus"):TEXT("Hock"));
        int32 Paw=Bone(Front?TEXT("ForePaw"):TEXT("HindPaw"));
        if(Ankle==INDEX_NONE){
            Ankle=Paw;
            const int32 Toe=Front?Bone(TEXT("ForeKnuckle")):INDEX_NONE;
            if(Toe!=INDEX_NONE)Paw=Toe;
        }
        if(Hip<0||Elbow<0||Paw<0)continue;
        FVector Tip=Model.TransformPosition(Pose[Paw].GetLocation());

        const double Clock=FMath::Fmod(Sample+Clip.Offsets[K],1.);
        bool Contact=Clock<Clip.Duty[K] || Mode==TEXT("Idle");
        if(Contact && !Planted[K])Anchors[K]=Tip;
        Planted[K]=Contact;
        // Ease into the planted interval. The baked sole already rolls from
        // the rear pad onto the toes and supplies its own vertical clearance.
        const double Stance=Clock/Clip.Duty[K];
        const double Lock=(Mode==TEXT("Idle") || Mode==TEXT("UprightIdle"))?1.:Contact?
            FMath::SmoothStep(0.,.14,Stance)*(1.-FMath::SmoothStep(.74,1.,Stance)):0.;
        if(Mode==TEXT("Leap") && !Contact)continue;
        FVector Goal=Contact?FMath::Lerp(Tip,Anchors[K],Lock):Tip;
        const FVector2D Offset=FVector2D(Goal)-Position;
        const double PlaneHeight=Height(0)-(SurfaceUp.X*Offset.X+SurfaceUp.Y*Offset.Y)/SurfaceUp.Z;
        // The torso follows the bank, while the pad meets the detailed
        // triangles used to render the ground at its planted position.
        Goal.Z=Tip.Z+SampleShoreBed(Bed, Relief, FVector2D(Goal), true).X-PlaneHeight;
        // The heel can roll while the toes still push against the bank.
        // Relax the horizontal anchor first and keep vertical support to toe-off.
        const bool JumpSupport=Mode==TEXT("Leap") && Contact;
        const double SoleWeight=JumpSupport?FMath::SmoothStep(0.,.08,Stance)*
            (1.-FMath::SmoothStep(.93,1.,Stance)):Lock;
        if (SoleWeight>0. && !Skin.IsEmpty() && !Library.PadProbes[K].IsEmpty()) {
            // Fit the bearing surface to the ground underneath each pad sample.
            // A toe hinge alone can be several centimetres above the palm.
            TArray<double,TInlineAllocator<64>> Gaps;
            for (const auto& Probe : Library.PadProbes[K]) {
                FVector Point=Goal-Tip;
                for (const auto& Influence : Probe)
                    Point+=Influence.Weight*Skin[Influence.Bone].TransformPosition(Influence.Point);
                Gaps.Add(Point.Z-SampleShoreBed(Bed, Relief, FVector2D(Point), true).X);
            }
            Gaps.Sort();
            const int32 Last=Gaps.Num()-1;
            const double Bearing=FMath::Min(Gaps[FMath::RoundToInt(.26*Last)], Gaps[FMath::RoundToInt(.04*Last)]+.30);
            const double Budget=JumpSupport?7.:1.2;
            Goal.Z-=SoleWeight*FMath::Clamp(Bearing,-Budget,Budget);
        }
        FVector Correction=Model.InverseTransformVectorNoScale(Goal-Tip).GetClampedToMaxSize(12.)*Weight;
        if(Correction.IsNearlyZero(.02))continue;
        FVector H=Pose[Hip].GetLocation(),E=Pose[Elbow].GetLocation(),A=Pose[Ankle].GetLocation();
        FVector Delta=A+Correction-H;
        double L1=(E-H).Length(),L2=(A-E).Length();
        // Near extension even a small terrain offset can straighten the entire
        // elbow. Keep the contact correction local to the authored bend.
        double MinReach=FMath::Abs(L1-L2)+.02,MaxReach=L1+L2-.02;
        if(Front){
            const double Angle=FMath::Acos(FMath::Clamp(FVector::DotProduct((H-E).GetSafeNormal(),(A-E).GetSafeNormal()),-1.,1.));
            const double Budget=FMath::DegreesToRadians(12.);
            auto Reach=[L1,L2](double Bend){return FMath::Sqrt(L1*L1+L2*L2-2*L1*L2*FMath::Cos(Bend));};
            MinReach=FMath::Max(MinReach,Reach(FMath::Max(.01,Angle-Budget)));
            MaxReach=FMath::Min(MaxReach,Reach(FMath::Min(Angle+Budget,FMath::Max(Angle,FMath::DegreesToRadians(160.)))));
        }
        if(JumpSupport && Delta.SizeSquared()>MaxReach*MaxReach){
            // The body can drive beyond a short leg's planted anchor on launch.
            // Keep the pad at ground level and release only the excess reach.
            const FVector Up=Model.InverseTransformVectorNoScale(FVector::UpVector);
            const double Vertical=FMath::Clamp(FVector::DotProduct(Delta,Up),-MaxReach,MaxReach);
            const FVector Horizontal=FVector::VectorPlaneProject(Delta,Up);
            Delta=Vertical*Up+Horizontal.GetClampedToMaxSize(
                FMath::Sqrt(FMath::Max(0.,MaxReach*MaxReach-Vertical*Vertical)));
        }
        const FVector Axis=Delta.GetSafeNormal();
        double D=FMath::Clamp(Delta.Length(),MinReach,MaxReach);
        // Carry forward the authored hinge plane when the contact target moves.
        // Reprojecting the elbow onto a new axis near extension can flip it.
        const FVector Hinge=FVector::CrossProduct(A-H,E-H).GetSafeNormal();
        FVector Plane=FVector::CrossProduct(Hinge,Axis).GetSafeNormal();
        if(Plane.IsNearlyZero())continue;
        double Along=(L1*L1-L2*L2+D*D)/(2*D);
        FVector NewE=H+Along*Axis+FMath::Sqrt(FMath::Max(0.,L1*L1-Along*Along))*Plane;
        FQuat Upper=FQuat::FindBetweenNormals((E-H).GetSafeNormal(),(NewE-H).GetSafeNormal())*Pose[Hip].GetRotation();
        FQuat Lower=FQuat::FindBetweenNormals((A-E).GetSafeNormal(),(H+D*Axis-NewE).GetSafeNormal())*Pose[Elbow].GetRotation();
        Local[Hip].SetRotation(Pose[Ref.GetParentIndex(Hip)].GetRotation().Inverse()*Upper);
        Local[Elbow].SetRotation(Upper.Inverse()*Lower);
        Local[Ankle].SetRotation(Lower.Inverse()*Pose[Ankle].GetRotation());
    }
}
