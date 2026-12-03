#include "ShoreMode.h"
#include "TarnidMovement.h"
#include "boxel.h"
#include "ShoreWater.h"
#include "ShoreWalk.h"
#include "ShoreWalkEffects.h"
#include "ShoreWalkCamera.h"
#include "ShoreGround.h"
#include "LakeGrove.h"
#include "FallsReach.h"
#include "Rivergale.h"
#include "Engine/SkyLight.h"
#include "Components/SkyLightComponent.h"
#include "Engine/DirectionalLight.h"
#include "Engine/PointLight.h"
#include "Components/PointLightComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Camera/CameraComponent.h"
#include "Components/LightComponent.h"
#include "Camera/CameraActor.h"
#include "Components/SceneComponent.h"
#include "ProceduralMeshComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Engine/Texture2D.h"
#include "Engine/TextureRenderTarget2D.h"
#include "Engine/World.h"
#include "Engine/Engine.h"
#include "GameFramework/PlayerController.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/CommandLine.h"
#include "HAL/FileManager.h"
#include "RHICommandList.h"
#include "TextureResource.h"
#include "UnrealClient.h"

namespace {
constexpr float Spread=.2f, Fade=.04f/15, Tolerance=1.f/255;
struct FFootfall {int32 Tick, X, Y, Radius;};
TArray<FFootfall> ReadTrace(int32 N){
    TArray<FString> Lines;
    if(!FFileHelper::LoadFileToStringArray(Lines,*(FPaths::ProjectContentDir()/TEXT("contacts.csv")))) UE_LOG(LogTemp,Fatal,TEXT("Missing Rivergale contact trace"));
    TArray<FFootfall> Result;
    for(const FString& L:Lines){
        TArray<FString> C; L.ParseIntoArray(C,TEXT(",")); check(C.Num()==4);
        Result.Add({FMath::RoundToInt(FCString::Atoi(*C[0])/4.f),
            N/2+FMath::RoundToInt((FCString::Atod(*C[1])-8)*8),
            N/2+FMath::RoundToInt((FCString::Atod(*C[2])-23)*8),
            FMath::Max(1,FMath::RoundToInt(FCString::Atof(*C[3])*8))});
    }
    return Result;
}
FColor Encode(float V){uint8 B=uint8(FMath::Clamp(FMath::RoundToInt(V*255),0,255));return FColor(B,B,B,255);}
UTexture2D* NewFieldTexture(int32 N){
    TArray<FColor> Pixels; Pixels.Init(FColor::Black,N*N);
    UTexture2D* T=UTexture2D::CreateTransient(N,N,PF_B8G8R8A8,NAME_None,
        MakeArrayView(reinterpret_cast<const uint8*>(Pixels.GetData()),Pixels.Num()*4));
    T->SRGB=false;T->NeverStream=true;T->Filter=TF_Bilinear;T->UpdateResource();
    FlushRenderingCommands();return T;
}
struct FPatch { FIntRect Rect; TArray<FColor> Pixels; };
void Upload(UTexture2D* Texture,FPatch&& P,bool Wait){
    if(P.Pixels.IsEmpty())return;
    FTextureRHIRef Tex=Texture->GetResource()->TextureRHI;
    ENQUEUE_RENDER_COMMAND(ShoreUpload)([Tex,Patch=MoveTemp(P),Wait](FRHICommandListImmediate& Cmd){
        const FIntRect& R=Patch.Rect;
        Cmd.UpdateTexture2D(Tex,0,FUpdateTextureRegion2D(R.Min.X,R.Min.Y,0,0,R.Width(),R.Height()),
            R.Width()*4,reinterpret_cast<const uint8*>(Patch.Pixels.GetData()));
        if(Wait)Cmd.SubmitAndBlockUntilGPUIdle();
    });
    if(Wait)FlushRenderingCommands();
}
TArray<FColor> ReadGPU(UTexture2D* Tex,int32 N){
    TArray<FColor> Out;
    FTextureRHIRef R=Tex->GetResource()->TextureRHI;
    ENQUEUE_RENDER_COMMAND(ShoreRead)([R,N,&Out](FRHICommandListImmediate& Cmd){
        FReadSurfaceDataFlags Flags;Flags.SetLinearToGamma(false);
        Cmd.ReadSurfaceData(R,FIntRect(0,0,N,N),Out,Flags);
    });FlushRenderingCommands();check(Out.Num()==N*N);return Out;
}
}

struct FShoreReplay {
    BoxelField* F=nullptr;BoxelGrid* G=nullptr;
    int32 N;TArray<FFootfall> Trace;FIntRect Previous{0,0,0,0};
    FShoreReplay(int32 Size,bool Sparse):N(Size),Trace(ReadTrace(Size)){
        if(Sparse)F=boxel_field_new(Spread,Fade,Tolerance,64);
        else G=boxel_grid_new(Spread,Fade,0,0,N);
        check(F||G);
    }
    ~FShoreReplay(){if(F)boxel_field_free(F);if(G)boxel_grid_free(G);}
    void Step(int32 Tick){
        for(const auto& E:Trace)if(E.Tick==Tick%32){
            if(F)boxel_deposit(F,E.X,E.Y,E.Radius,.85f);
            else boxel_grid_deposit(G,E.X,E.Y,E.Radius,.85f);
        }
        if(F)boxel_step(F,1);else boxel_grid_step(G,1);
    }
    FPatch Pack(const FIntRect* KnownWindow=nullptr){
        FPatch P;
        if(G){
            P.Rect=KnownWindow?*KnownWindow:FIntRect(0,0,N,N);P.Pixels.SetNumUninitialized(P.Rect.Area());
            for(int Y=P.Rect.Min.Y;Y<P.Rect.Max.Y;Y++){
                const float* Row=boxel_grid_row(G,Y);
                for(int X=P.Rect.Min.X;X<P.Rect.Max.X;X++)P.Pixels[(Y-P.Rect.Min.Y)*P.Rect.Width()+X-P.Rect.Min.X]=Encode(Row[X]);
            }
            return P;
        }
        const int Count=boxel_blocks(F);
        FIntRect Active(0,0,0,0);
        for(int I=0;I<Count;I++){
            FIntPoint A(boxel_block_x(F,I)*16,boxel_block_y(F,I)*16);
            FIntRect B(A,A+FIntPoint(16,16));B.Clip(FIntRect(0,0,N,N));
            if(B.Width()<=0||B.Height()<=0)continue;
            if(Active.IsEmpty())Active=B;else Active.Union(B);
        }
        P.Rect=Active;
        if(!Previous.IsEmpty()){if(P.Rect.IsEmpty())P.Rect=Previous;else P.Rect.Union(Previous);}
        Previous=Active;
        P.Pixels.Init(FColor::Black,P.Rect.Area());
        for(int I=0;I<Count;I++){
            int X0=16*boxel_block_x(F,I),Y0=16*boxel_block_y(F,I);
            const float* Values=boxel_block_data(F,I);
            for(int Y=FMath::Max(0,-Y0);Y<FMath::Min(16,N-Y0);Y++)for(int X=FMath::Max(0,-X0);X<FMath::Min(16,N-X0);X++)
                P.Pixels[(Y0+Y-P.Rect.Min.Y)*P.Rect.Width()+X0+X-P.Rect.Min.X]=Encode(Values[Y*16+X]);
        }
        boxel_forget_freed(F);
        return P;
    }
};

AShoreMode::AShoreMode(){PrimaryActorTick.bCanEverTick=true;DefaultPawnClass=nullptr;}
void AShoreMode::StartPlay(){
    Super::StartPlay();Auto=FParse::Param(FCommandLine::Get(),TEXT("ShoreBench"));
    const bool SprintMode=FParse::Param(FCommandLine::Get(),TEXT("RivergaleShoreSprint"));
    const bool WalkMode=SprintMode || FParse::Param(FCommandLine::Get(),TEXT("RivergaleShoreWalk"));
    AActor* Ground=GetWorld()->SpawnActor<AActor>();
    Shore=NewObject<UProceduralMeshComponent>(Ground);Ground->SetRootComponent(Shore);Shore->RegisterComponent();
    TArray<uint8> Data;if(!FFileHelper::LoadFileToArray(Data,*(FPaths::ProjectContentDir()/TEXT("shore.bin")))) UE_LOG(LogTemp,Fatal,TEXT("Missing shoreline terrain"));
    check(Data.Num()==129*129*8);const float* H=reinterpret_cast<const float*>(Data.GetData());
    // Full 64 m terrain. The interactive wetness field spans the same footprint.
    BuildShoreGround(Shore,H);
    TArray<FVector> WaterV,WaterN;TArray<FVector2D> WaterUV;TArray<int32> WaterFaces;TArray<FLinearColor> WaterC;
    for(int Y=0;Y<=128;Y++)for(int X=0;X<=128;X++){
        int I=Y*129+X;float Z=H[I*2],Water=H[I*2+1];
        float Diff=Z-Water;
        WaterV.Add(FVector((X-64)*50,(Y-64)*50,100*Water));WaterN.Add(FVector::UpVector);
        WaterUV.Add(FVector2D((8+(X-64)*.5+7.2)/30.72,(23+(Y-64)*.5-12.4)/23.04));
        WaterC.Add(FLinearColor(FMath::Clamp(-Diff/1.4f,0.f,1.f),0,0,1));
        if(X<128&&Y<128 && (Diff<0 || H[(I+1)*2]<H[(I+1)*2+1] || H[(I+129)*2]<H[(I+129)*2+1] || H[(I+130)*2]<H[(I+130)*2+1]))
            WaterFaces.Append({I,I+129,I+1,I+1,I+129,I+130});
    }
    auto* Mat=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/M_TarnShore.M_TarnShore"));
    checkf(Mat,TEXT("Generate M_TarnShore with Scripts/material.py first"));
    auto* NearGround=WalkMode?LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/M_TarnShoreWalk.M_TarnShoreWalk")):Mat;
    checkf(NearGround,TEXT("Missing shoreline walk ground material"));
    Surface=UMaterialInstanceDynamic::Create(NearGround,this);Shore->SetMaterial(0,Surface);
    ResetReplay();
    Shore->CreateMeshSection_LinearColor(1,WaterV,WaterFaces,WaterN,WaterUV,WaterC,{},false);
    auto* WaterMat=LoadObject<UMaterialInterface>(nullptr,WalkMode?TEXT("/Game/M_TarnWaterWalk.M_TarnWaterWalk"):TEXT("/Game/M_TarnWater.M_TarnWater"));check(WaterMat);
    auto* WaterMID=UMaterialInstanceDynamic::Create(WaterMat,this);Shore->SetMaterial(1,WaterMID);
    if(Auto)WaterMID->SetScalarParameterValue(TEXT("WindRate"),0.f);
    Waves=UTexture2D::CreateTransient(128,96,PF_R8G8B8A8);
    Waves->SRGB=false;Waves->NeverStream=true;Waves->AddressX=TA_Clamp;Waves->AddressY=TA_Clamp;
    Waves->Filter=TF_Bilinear;Waves->UpdateResource();FlushRenderingCommands();
    WaterSolver=new FShoreWater();WaterSolver->Advance(Waves);WaterMID->SetTextureParameterValue(TEXT("Waves"),Waves);
    auto* Sun=GetWorld()->SpawnActor<ADirectionalLight>(FVector(0,0,500),FRotator(-32,48,0));
    Sun->GetLightComponent()->SetMobility(EComponentMobility::Movable);
    Sun->GetLightComponent()->SetIntensity(4.3);Sun->GetLightComponent()->SetLightColor(FLinearColor(1,.91,.78));
    CastChecked<UDirectionalLightComponent>(Sun->GetLightComponent())->SetAtmosphereSunLight(true);
    if(WalkMode || FParse::Param(FCommandLine::Get(),TEXT("TarnidForeReview"))){
        CastChecked<UDirectionalLightComponent>(Sun->GetLightComponent())->SetLightSourceAngle(3.f);
        auto* SkyBounce=GetWorld()->SpawnActor<ADirectionalLight>(FVector(0,0,400),FRotator(-36,-103,0));
        auto* Light=SkyBounce->GetLightComponent();
        Light->SetMobility(EComponentMobility::Movable);
        Light->SetLightColor(FLinearColor(.82,.90,1.));
        Light->SetIntensity(1.7f);
        Light->SetCastShadows(false);
        Light->SetSpecularScale(.12f);
    }
    GetWorld()->SpawnActor<ASkyAtmosphere>();
    WaterProof=FParse::Param(FCommandLine::Get(),TEXT("WaterProof"));
    LakeProof=FParse::Param(FCommandLine::Get(),TEXT("LakeProof"));
    ShoreReel=FParse::Param(FCommandLine::Get(),TEXT("ShoreReel"));
    ReelCheck=FParse::Param(FCommandLine::Get(),TEXT("ReelCheck"));
    LakeFilm=FParse::Param(FCommandLine::Get(),TEXT("LakeFilm"));
    if(!Auto&&!WaterProof){
        BuildFallsReach(Shore,Mat,WaterMID);
        LeafView=BuildLakeGrove(Ground,Shore,Mat,WaterMID,TrunkView);
        auto* Sky=GetWorld()->SpawnActor<ASkyLight>();
        Sky->GetLightComponent()->SetMobility(EComponentMobility::Movable);
        Sky->GetLightComponent()->SetIntensity(1.3f);Sky->GetLightComponent()->RecaptureSky();
    }
    FVector Eye(125,56,210), Target(-8,-128,-4);
    ACameraActor* Cam=GetWorld()->SpawnActor<ACameraActor>(Eye,(Target-Eye).Rotation());
    if(!Auto&&!WaterProof)GetWorld()->GetFirstPlayerController()->SetShowMouseCursor(true);
    const bool ForeCamera=FParse::Param(FCommandLine::Get(),TEXT("TarnidForeReview"));
    if(ForeCamera)Cam->GetCameraComponent()->SetAspectRatio(1.f);
    Cam->GetCameraComponent()->SetFieldOfView(ForeCamera?43.f:63.f);
    GetWorld()->GetFirstPlayerController()->SetViewTarget(Cam);
    if(!Auto&&!WaterProof){
        auto* Fill=GetWorld()->SpawnActor<APointLight>(FVector(-66,100,135),FRotator::ZeroRotator);
        SoilFill=CastChecked<UPointLightComponent>(Fill->GetLightComponent());
        SoilFill->SetMobility(EComponentMobility::Movable);
        SoilFill->SetIntensityUnits(ELightUnits::Candelas);SoilFill->SetIntensity(5.5f);
        SoilFill->SetAttenuationRadius(205);SoilFill->SetSourceRadius(18);
        SoilFill->SetLightColor(FLinearColor(.84,.92,1));SoilFill->SetCastShadows(false);
        auto* Bounce=GetWorld()->SpawnActor<APointLight>(FVector(137,-63,174),FRotator::ZeroRotator);
        PortraitLight=CastChecked<UPointLightComponent>(Bounce->GetLightComponent());
        PortraitLight->SetIntensityUnits(ELightUnits::Candelas);PortraitLight->SetIntensity(.36f);
        PortraitLight->SetAttenuationRadius(280);PortraitLight->SetSourceRadius(8);
        PortraitLight->SetLightColor(FLinearColor(.92,.96,1));PortraitLight->SetCastShadows(false);
        SetLakeView(FParse::Param(FCommandLine::Get(),TEXT("RivergalePortrait"))?8:0);
    }
    if(FParse::Param(FCommandLine::Get(),TEXT("TarnidMovement"))){
        Tarnids=new FTarnidMovement(GetWorld(),H);
    }
    if(WalkMode){
        Walk=new FShoreWalk(GetWorld(),H,SprintMode);
        WalkOverview=SprintMode || FParse::Param(FCommandLine::Get(),TEXT("ShoreWalkOverview"));
        WalkEffects=new FShoreWalkEffects(Surface,WaterSolver,WaterMID);
        Surface->SetScalarParameterValue(TEXT("TrackTick"),-1);
        GetWorld()->GetFirstPlayerController()->SetShowMouseCursor(false);
        RecordWalk=FParse::Param(FCommandLine::Get(),TEXT("RecordShoreWalk"));
        CheckWalk=FParse::Param(FCommandLine::Get(),TEXT("ShoreWalkCheck"));
        int32 RequestedCap=0;
        if(RecordWalk || CheckWalk) WalkWarmup=1.25;
        else if (FParse::Value(FCommandLine::Get(),TEXT("RivergaleFPS="),RequestedCap) &&
                 (RequestedCap==30 || RequestedCap==60)) {
            WalkFrameCap=RequestedCap;
            GEngine->SetMaxFPS(WalkFrameCap);
        }
        if(RecordWalk || CheckWalk){
            WalkOutput=FPaths::ProjectSavedDir()/(CheckWalk?TEXT("ShoreWalkChecks"):TEXT("ShoreWalkFrames"));
            FParse::Value(FCommandLine::Get(),TEXT("ShoreWalkOutput="),WalkOutput);
            IFileManager::Get().MakeDirectory(*WalkOutput,true);
        }
    }
}
void AShoreMode::FrameShoreWalk(float Dt){
    const double Step=FApp::UseFixedTimeStep()?FApp::GetFixedDeltaTime():double(Dt);
    auto* PC=GetWorld()->GetFirstPlayerController();
    if (!RecordWalk && !CheckWalk) {
        const int32 Requested=PC->WasInputKeyJustPressed(EKeys::Three)?30:
            PC->WasInputKeyJustPressed(EKeys::Six)?60:0;
        if (Requested) {
            WalkFrameCap=Requested;
            GEngine->SetMaxFPS(WalkFrameCap);
            UE_LOG(LogTemp,Display,TEXT("RIVERGALE_FRAME_CAP %d"),WalkFrameCap);
        }
        if (WalkFrameCap) GEngine->AddOnScreenDebugMessage(196,1,FColor::White,
            FString::Printf(TEXT("%d fps cap  |  3: 30 fps  6: 60 fps"),WalkFrameCap));
    }
    const double Duration=Walk->Duration();
    if (WalkSeconds>=Duration-1.e-7){
        if(RecordWalk || CheckWalk)FPlatformMisc::RequestExit(false);
        return;
    }

    const bool Warming=WalkWarmup>0.;
    if (!Warming || PreviousWalkSeconds<0.) {
        TArray<FShorePawContact> Contacts;
        Walk->Advance(WalkSeconds,Contacts);
        for(const auto& Paw:Contacts){
            WalkEffects->Contact(*Walk,Paw);
            if(!WalkPrintFocus.IsSet() && Paw.Paw<2 && Paw.DepthCm>=-4.f && Paw.DepthCm<=0.f)
                WalkPrintFocus=Paw.Location;
        }
        auto* Camera=CastChecked<ACameraActor>(PC->GetViewTarget());
        TarnShoreWalkView(Camera,Walk->Center,Walk->Heading,float(WalkSeconds/Duration),
            FShoreWalk::WaterEntryAlpha,WalkOverview,WalkPrintFocus.IsSet()?&WalkPrintFocus.GetValue():nullptr);
        if (!WalkOverview && WalkPrintFocus.IsSet()) {
            for (const double Cut : {ShorePrintFirstFrame/30., ShorePrintEndFrame/30.})
                if (WalkSeconds+1.e-7>=Cut && PreviousWalkSeconds+1.e-7<Cut) PC->PlayerCameraManager->SetGameCameraCutThisFrame();
        }
        PreviousWalkSeconds=WalkSeconds;
    }
    WalkEffects->Advance(Step);
    WaterClock=FMath::Min(WaterClock+Step,3./30.);
    while (WaterClock+1.e-9>=1./30.) { WaterSolver->Advance(Waves); WaterClock-=1./30.; }
    if(Warming){
        WalkWarmup-=Step;
        return;
    }
    const int32 F=WalkFrame++;
    WalkSeconds+=Step;
    if(RecordWalk || (CheckWalk && (F%15==0 || WalkSeconds>=Duration-1.e-7))){
        FScreenshotRequest::RequestScreenshot(WalkOutput/FString::Printf(TEXT("walk-%05d.png"),F),false,false);
    }
}
void AShoreMode::FollowRiver(double Y){
    RiverY=FMath::Clamp(Y,-6500.,-2400.);
    const double z=RiverY/100.+23.;
    const double X=100*(-13.+3.4*FMath::Sin(z*.13)+1.4*FMath::Sin(z*.29+.8));
    const double t=FMath::Clamp((-RiverY-4460.)/1930.,0.,1.);
    const FVector Eye(X+175,RiverY,FMath::Lerp(610.,425.,t));
    const double ahead=FMath::Max(-6880.,RiverY-1100.);
    const double az=ahead/100.+23.;
    const FVector Look(100*(-13.+3.4*FMath::Sin(az*.13)+1.4*FMath::Sin(az*.29+.8)),ahead,FMath::Lerp(140.,245.,t));
    GetWorld()->GetFirstPlayerController()->GetViewTarget()->SetActorLocationAndRotation(Eye,(Look-Eye).Rotation());
}
void AShoreMode::SetLakeView(int Index){
    const FVector Eyes[]={FVector(2270,-560,380),FVector(460,375,205),FVector(125,56,210)};
    const FVector Targets[]={FVector(-1900,-950,180),FVector(-1500,-1350,180),FVector(-8,-128,-4)};
    LakeView=Index;auto* Camera=GetWorld()->GetFirstPlayerController()->GetViewTarget();
    GetWorld()->GetFirstPlayerController()->PlayerCameraManager->SetGameCameraCutThisFrame();
    if(auto* Lens=Cast<ACameraActor>(Camera)){
        auto& Settings=Lens->GetCameraComponent()->PostProcessSettings;
        Settings.bOverride_DepthOfFieldFstop=Settings.bOverride_DepthOfFieldFocalDistance=(Index==8||Index==9);
        Settings.DepthOfFieldFstop=Index==9?2.8f:3.5f;
        Settings.DepthOfFieldFocalDistance=Index==9?72.f:325.f;
    }
    if(SoilFill)SoilFill->SetVisibility(Index==4);
    if((Index==8||Index==9)&&!Rivergale)Rivergale=BuildRivergale(Shore->GetOwner(),Shore);
    if(Rivergale)Rivergale->SetVisibility(Index==8||Index==9);
    if(PortraitLight)PortraitLight->SetVisibility(Index==8||Index==9);
    if(Index==8||Index==9){
        const FVector Eye=Index==8?FVector(205,-262,137):FVector(119,-53,124);
        const FVector Look=Index==8?FVector(-5,0,102):FVector(72,1,109);
        Camera->SetActorLocationAndRotation(Eye,(Look-Eye).Rotation());return;
    }
    if(Index==5){FollowRiver(-4460.);return;}
    if(Index==6){
        const FVector Eye(-719,-6310,345),Look(-1190,-6870,239);
        Camera->SetActorLocationAndRotation(Eye,(Look-Eye).Rotation());return;
    }
    if(Index==4){
        const FVector Eye(-11,141,102), Target(-11,123,64);
        Camera->SetActorLocationAndRotation(Eye,(Target-Eye).Rotation());return;
    }
    if(Index==7){Camera->SetActorTransform(TrunkView);return;}
    if(Index==3){Camera->SetActorTransform(LeafView);return;}
    Camera->SetActorLocationAndRotation(Eyes[Index],(Targets[Index]-Eyes[Index]).Rotation());
}
void AShoreMode::FrameShoreReel(){
    const int F=ReelAge++-179;
    if(F<0)return;
    if(F==0)SetLakeView(1);
    if(ReelCheck && F==80)SetLakeView(8);
    if(ReelCheck && F==140)SetLakeView(9);
    if(ReelCheck && F==185)SetLakeView(1);
    if(F==270)SetLakeView(7);
    if(F==390)SetLakeView(3);
    if(F==540)SetLakeView(4);
    if(F==720)SetLakeView(2);
    if(F==960)SetLakeView(5);
    if(F==1170)SetLakeView(6);
    if(F>=1440){FPlatformMisc::RequestExit(false);return;}
    // A slow sideways drift reveals overlap and depth in the individual blades.
    if(F<540){
        auto* Camera=GetWorld()->GetFirstPlayerController()->GetViewTarget();
        Camera->AddActorLocalOffset(FVector(0,F<270?.21:.27,0));
    }
    if(F>=960&&F<1170){
        double t=(F-960)/210.;t=t*t*(3-2*t);
        FollowRiver(FMath::Lerp(-4460.,-6390.,t));
    }
    if(F>=1170)GetWorld()->GetFirstPlayerController()->GetViewTarget()->AddActorLocalOffset(FVector(0,-.18,0));
    if(ReelCheck && F==1340){
        const FVector Eye(-890,-6410,408),Look(-1150,-6625,122);
        GetWorld()->GetFirstPlayerController()->GetViewTarget()->SetActorLocationAndRotation(Eye,(Look-Eye).Rotation());
    }
    if(!ReelCheck||F==120||F==170||F==1050||F==1220||F==1350||F==210||F==320||F==420||F==542||F==580||F==722||F==754){
        FScreenshotRequest::RequestScreenshot(FPaths::ProjectSavedDir()/FString::Printf(TEXT("shore-reel-%04d.png"),F),false,false);
        if(ReelCheck)UE_LOG(LogTemp,Display,TEXT("Reel sample %d track tick %d"),F,TrackTick);
    }
}
void AShoreMode::ResetReplay(){
    delete Replay;Replay=new FShoreReplay(512,Sparse);Frame=0;Clock=0;
    Wet=NewFieldTexture(512);Surface->SetTextureParameterValue(TEXT("Wetness"),Wet);
}
void AShoreMode::EndPlay(const EEndPlayReason::Type R){delete Tarnids;Tarnids=nullptr;delete WalkEffects;WalkEffects=nullptr;delete Walk;Walk=nullptr;delete Replay;Replay=nullptr;delete WaterSolver;WaterSolver=nullptr;Super::EndPlay(R);}
void AShoreMode::Tick(float Dt){
    Super::Tick(Dt);if(Tarnids){Tarnids->Tick(Dt); WaterClock+=Dt; if(WaterClock>=1./30.){WaterSolver->Advance(Waves);WaterClock=FMath::Fmod(WaterClock,1./30.);} return;}if(!Replay)return;
    if(Walk){FrameShoreWalk(Dt);return;}
    if(!Auto&&!WaterProof){
        if(GetWorld()->GetFirstPlayerController()->WasInputKeyJustPressed(EKeys::V))SetLakeView((LakeView+1)%10);
        if(!LakeProof&&!ShoreReel&&LakeView==5){
            auto* PC=GetWorld()->GetFirstPlayerController();
            const int Axis=int(PC->IsInputKeyDown(EKeys::S)||PC->IsInputKeyDown(EKeys::Down))-int(PC->IsInputKeyDown(EKeys::W)||PC->IsInputKeyDown(EKeys::Up));
            if(Axis)FollowRiver(RiverY+Axis*420.*Dt);
        }
        if(LakeProof){
            ++Age;
            // Allow streaming and the Metal shaders to settle before measuring or recording.
            const double Now=FPlatformTime::Seconds();
            int Phase=(Age-1)%260;
            if(Phase==0){SetLakeView(Age<=260?0:Age<=520?1:3);LakeFrames.Reset();}
            if(Phase>=140&&Phase<240){
                if(LakeFilm){
                    // Keep the lens still so the recorded motion comes from the scene.
                    const int FrameID=Phase-140+100*((Age-1)/260);
                    FScreenshotRequest::RequestScreenshot(FPaths::ProjectSavedDir()/FString::Printf(TEXT("lake-film-%03d.png"),FrameID),false,false);
                }else LakeFrames.Add((Now-LastLakeFrame)*1000.);
            }
            if(Phase==245){
                FScreenshotRequest::RequestScreenshot(FPaths::ProjectSavedDir()/(LakeView==0?TEXT("lake-wide.png"):LakeView==1?TEXT("lake-grass.png"):TEXT("lake-leaves.png")),false,false);
                if(!LakeFrames.IsEmpty()){
                    LakeFrames.Sort();UE_LOG(LogTemp,Display,TEXT("Lake view %d frames %d median %.2f ms p95 %.2f ms"),LakeView,LakeFrames.Num(),LakeFrames[49],LakeFrames[94]);
                }
            }
            LastLakeFrame=Now;
            if(Age==778)FPlatformMisc::RequestExit(false);
        }
    }
    if(WaterProof){
        ++Age;
        if(Age==65)FScreenshotRequest::RequestScreenshot(FPaths::ProjectSavedDir()/TEXT("shore-rest.png"),false,false);
        if(Age>=75&&Age<194){
            double Start=FPlatformTime::Seconds();
            WaterSolver->Advance(Waves);
            WaterTimes.Add((FPlatformTime::Seconds()-Start)*1000.);
            if(FParse::Param(FCommandLine::Get(),TEXT("WaterFilm")))
                FScreenshotRequest::RequestScreenshot(FPaths::ProjectSavedDir()/FString::Printf(TEXT("water-frame-%03d.png"),Age-75),false,false);
        }
        if(Age==110&&!FParse::Param(FCommandLine::Get(),TEXT("WaterFilm")))FScreenshotRequest::RequestScreenshot(FPaths::ProjectSavedDir()/TEXT("shore-active.png"),false,false);
        if(Age==200){
            WaterTimes.Sort();
            UE_LOG(LogTemp,Display,TEXT("Water solver + texture submit game thread median %.4f ms p95 %.4f ms"),WaterTimes[59],WaterTimes[113]);
            FFileHelper::SaveStringToFile(WaterSolver->Measurements(),*(FPaths::ProjectSavedDir()/TEXT("water-native.csv")));
            FPlatformMisc::RequestExit(false);
        }
        return;
    }
    if(!Auto){
        auto* PC=GetWorld()->GetFirstPlayerController();
        if(PC->WasInputKeyJustPressed(EKeys::LeftMouseButton)){
            FVector Origin,Direction;
            if(PC->DeprojectMousePositionToWorld(Origin,Direction)&&Direction.Z<-.001){
                const FVector Hit=Origin-Direction*(Origin.Z/Direction.Z);
                WaterSolver->Touch(8+Hit.X/100,23+Hit.Y/100);
            }
        }
        WaterClock+=Dt;
        while(WaterClock>=1./30){WaterClock-=1./30;WaterSolver->Advance(Waves);TrackTick=(TrackTick+1)%180;}
    }
    if(!Auto&&!WaterProof)Surface->SetScalarParameterValue(TEXT("TrackTick"),TrackTick);
    if(ShoreReel)FrameShoreReel();
    if(GetWorld()->GetFirstPlayerController()->WasInputKeyJustPressed(EKeys::Tab)){Sparse=!Sparse;ResetReplay();}
    if(Auto&&Age>=60){
        // Identical camera and replay tick. Capture visible dry, dense and local fields.
        ++Age;
        if(Age==61 || Age==72 || Age==83){
            Sparse=Age==83;
            ResetReplay();
            if(Age!=61){
                for(int T=0;T<=23;T++)Replay->Step(T);
                Upload(Wet,Replay->Pack(),true);
            }
        }
        if(Age==68||Age==79||Age==90){
            FString Name=Age==68?TEXT("dry.png"):Age==79?TEXT("dense.png"):TEXT("boxel.png");
            FScreenshotRequest::RequestScreenshot(FPaths::ProjectSavedDir()/Name,false,false);
        }
        if(Age>=97)FPlatformMisc::RequestExit(false);
        return;
    }
    Clock+=Dt;
    while(Clock>=1./15){Clock-=1./15;Replay->Step(Frame++);Upload(Wet,Replay->Pack(),false);}
    if(GEngine&&!LakeProof&&!ShoreReel)GEngine->AddOnScreenDebugMessage(190,1,FColor::White,Sparse?TEXT("V: views   |   River view: W/S upstream/downstream   |   Tab: full grid"):TEXT("Full-grid wetness   |   Tab: Boxel"));
    if(Auto && ++Age==60)Benchmark();
}
void AShoreMode::Benchmark(){
    FString Csv=TEXT("side,repeat,solver,ticks,solver_ms,pack_and_gpu_ms,submitted_bytes,cell_updates\n");
    FString Checks;
    constexpr int Steps=192;
    for(int N:{256,512}){
        // Validate every cell on every tick independently of the timed runs.
        FShoreReplay Field(N,true), Dense(N,false);
        TArray<FIntRect> Windows;
        double Peak=0,MaxBound=0;int FailTicks=0;
        TArray<float> ExactSparse;ExactSparse.SetNumZeroed(N*N);
        for(int T=0;T<Steps;T++){
            Field.Step(T);Dense.Step(T);FMemory::Memzero(ExactSparse.GetData(),N*N*sizeof(float));
            for(uint32 I=0;I<boxel_blocks(Field.F);I++){
                int X=16*boxel_block_x(Field.F,I),Y=16*boxel_block_y(Field.F,I);
                check(X>=0&&Y>=0&&X+16<=N&&Y+16<=N);
                auto* Block=boxel_block_data(Field.F,I);
                for(int J=0;J<16;J++)FMemory::Memcpy(&ExactSparse[(Y+J)*N+X],Block+J*16,16*sizeof(float));
            }
            double Err=0;for(int Y=0;Y<N;Y++){
                const float* Row=boxel_grid_row(Dense.G,Y);
                for(int X=0;X<N;X++)Err=FMath::Max(Err,double(FMath::Abs(Row[X]-ExactSparse[Y*N+X])));
            }
            const double Bound=boxel_stats(Field.F)->bound;
            MaxBound=FMath::Max(Bound,MaxBound);Peak=FMath::Max(Peak,Err);
            FailTicks+=Err>Bound+1.e-7||Bound>Tolerance+1.e-7;
            Windows.Add(Field.Pack().Rect);
        }
        int MaxGPUByteError=0,HotPixels=0;
        TArray<FColor> Reference,Current;
        for(int Pass=0;Pass<9;Pass++){
            // Rotate all three policies through first, second and third position.
            int Kind=(Pass+Pass/3)%3;
            bool IsSparse=Kind==1,Matched=Kind==2;
            FShoreReplay R(N,IsSparse);UTexture2D* Tex=NewFieldTexture(N);Tex->AddToRoot();
            double SolveMS=0,UploadMS=0;int64 Bytes=0;
            for(int T=0;T<Steps;T++){
                const double Start=FPlatformTime::Seconds();R.Step(T);
                const double Solved=FPlatformTime::Seconds();
                FPatch P=R.Pack(Matched?&Windows[T]:nullptr);Bytes+=P.Pixels.Num()*4;
                Upload(Tex,MoveTemp(P),true);
                SolveMS+=(Solved-Start)*1000;UploadMS+=(FPlatformTime::Seconds()-Solved)*1000;
                if(T==Steps-1){
                    Current=ReadGPU(Tex,N);
                    if(Pass==0){Reference=Current;for(auto Pixel:Reference)HotPixels+=Pixel.R>0;}
                    else for(int I=0;I<Current.Num();I++)MaxGPUByteError=FMath::Max(MaxGPUByteError,FMath::Abs(int(Current[I].R)-Reference[I].R));
                }
            }
            const int64 Work=IsSparse?int64(boxel_stats(R.F)->stepped):int64(N)*N*Steps;
            Csv+=FString::Printf(TEXT("%d,%d,%s,%d,%.5f,%.5f,%lld,%lld\n"),N,Pass/3,IsSparse?TEXT("boxel"):Matched?TEXT("dense_known_window"):TEXT("dense"),Steps,SolveMS,UploadMS,Bytes,Work);
            Tex->RemoveFromRoot();
        }
        Checks+=FString::Printf(TEXT("side=%d ticks=%d max_error=%.9f max_bound=%.9f failed_ticks=%d final_gpu_max_byte_delta=%d final_gpu_nonzero_pixels=%d\n"),N,Steps,Peak,MaxBound,FailTicks,MaxGPUByteError,HotPixels);
    }
    FFileHelper::SaveStringToFile(Csv,*(FPaths::ProjectSavedDir()/TEXT("benchmark.csv")));
    FFileHelper::SaveStringToFile(Checks,*(FPaths::ProjectSavedDir()/TEXT("parity.txt")));
    UE_LOG(LogTemp,Display,TEXT("Shore benchmark complete: %s"),*Checks);
}
