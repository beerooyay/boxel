#pragma once
#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "ProceduralMeshComponent.h"
#include "BankMeadow.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/CommandLine.h"
#include "Engine/StaticMesh.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

inline FTransform BuildLakeGrove(AActor* Ground,UProceduralMeshComponent* Shore,UMaterialInterface* Bank,UMaterialInterface* Water,FTransform& TrunkView){
    constexpr int Side=193,Rows=241;
    TArray<uint8> Data;
    if(!FFileHelper::LoadFileToArray(Data,*(FPaths::ProjectContentDir()/TEXT("lake-bed.bin")))||Data.Num()!=Side*Rows*8)
        UE_LOG(LogTemp,Fatal,TEXT("Missing Tarn lake export"));
    auto Bed=reinterpret_cast<const float*>(Data.GetData());
    TArray<FVector> V,W,N,WN; TArray<FVector2D> UV,WUV; TArray<FLinearColor> C,WC;TArray<int32> F,WF;
    for(int Y=0;Y<Rows;Y++)for(int X=0;X<Side;X++){
        int I=Y*Side+X;float Z=Bed[I*2],L=Bed[I*2+1],D=L-Z;
        double A=X-96,B=Y-144;
        V.Emplace(A*100,B*100,Z*100);W.Emplace(A*100,B*100,L*100);
        N.Add(FVector(Bed[2*(I-(X>0))]-Bed[2*(I+(X<192))],Bed[2*(I-Side*(Y>0))]-Bed[2*(I+Side*(Y<Rows-1))],2).GetSafeNormal());
        WN.Add(FVector::UpVector);UV.Emplace(.5+A/64,.5+B/64);WUV.Emplace((A+15.2)/30.72,(B+10.6)/23.04);
        C.Emplace(FMath::Clamp(1+D*3,0.f,1.f),MeadowCover(-D,N.Last().Z),0,1);WC.Emplace(FMath::Clamp(D/1.4f,0.f,1.f),0,0,1);
        if(X==192||Y==Rows-1||(A>=-26&&A<2&&B>=-83&&B<-59)||(A>=-32&&A<32&&B>=-32&&B<32))continue;
        F.Append({I,I+Side,I+1,I+1,I+Side,I+Side+1});
        if(D>=0 || Bed[2*(I+1)]<Bed[2*(I+1)+1] || Bed[2*(I+Side)]<Bed[2*(I+Side)+1] || Bed[2*(I+Side+1)]<Bed[2*(I+Side+1)+1])
            WF.Append({I,I+Side,I+1,I+1,I+Side,I+Side+1});
    }
    Shore->CreateMeshSection_LinearColor(2,V,F,N,UV,C,{},false);Shore->SetMaterial(2,Bank);
    Shore->CreateMeshSection_LinearColor(3,W,WF,WN,WUV,WC,{},false);Shore->SetMaterial(3,Water);
    float WindStrength=1;
    FParse::Value(FCommandLine::Get(),TEXT("GroveWind="),WindStrength);
    float Transmission=1;
    FParse::Value(FCommandLine::Get(),TEXT("LeafTransmission="),Transmission);
    TMap<FString,UMaterialInterface*> Materials;
    auto MeshGroup=[&](FString Name,FString Material,int Cull){
        auto* Group=NewObject<UHierarchicalInstancedStaticMeshComponent>(Ground);
        auto* Mesh=LoadObject<UStaticMesh>(nullptr,*(TEXT("/Game/Lake/")+Name+TEXT(".")+Name));
        auto*& Mat=Materials.FindOrAdd(Material);
        if(!Mat){
            Mat=LoadObject<UMaterialInterface>(nullptr,*(TEXT("/Game/")+Material+TEXT(".")+Material));check(Mat);
            if(Material!=TEXT("M_TarnBark")){
                auto* Instance=UMaterialInstanceDynamic::Create(Mat,Ground);
                Instance->SetScalarParameterValue(TEXT("WindStrength"),FMath::Clamp(WindStrength,0.f,2.f));
                if(Material==TEXT("M_TarnCrown"))Instance->SetScalarParameterValue(TEXT("LeafTransmission"),FMath::Clamp(Transmission,0.f,1.f));
                Mat=Instance;
            }
        }
        Group->InstancingRandomSeed=1+int32(FCrc::StrCrc32(*Name)&0x3fffffff);
        check(Mesh&&Mat);Group->SetStaticMesh(Mesh);Group->SetMaterial(0,Mat);
        Group->SetCollisionEnabled(ECollisionEnabled::NoCollision);Group->SetupAttachment(Shore);
        Group->SetCullDistances(Cull-1000,Cull);Group->RegisterComponent();
        UE_LOG(LogTemp,Display,TEXT("Lake mesh %s bounds %s"),*Name,*Mesh->GetBounds().BoxExtent.ToString());
        return Group;
    };
    TArray<UHierarchicalInstancedStaticMeshComponent*> Wood,Crowns;
    for(int Variant:{0,3,6}){
        Wood.Add(MeshGroup(FString::Printf(TEXT("Bough%d"),Variant),TEXT("M_TarnBark"),18500));
        Crowns.Add(MeshGroup(FString::Printf(TEXT("Leaflets%d"),Variant),TEXT("M_TarnCrown"),18500));
    }
    auto* Grass=MeshGroup(TEXT("Sedge"),TEXT("M_TarnSedge"),3600);
    FRandomStream R(1769);TArray<FTransform> Stands[3],Tufts;
    auto Sample=[&](float X,float Y,int Ch){
        float U=X+96,Vv=Y+144;int I=int(U)+Side*int(Vv);float A=U-int(U),B=Vv-int(Vv);
        return FMath::Lerp(FMath::Lerp(Bed[2*I+Ch],Bed[2*(I+1)+Ch],A),FMath::Lerp(Bed[2*(I+Side)+Ch],Bed[2*(I+Side+1)+Ch],A),B);
    };
    FTransform LeafView=FTransform::Identity;
    float BestDistance=MAX_flt,BestTrunk=MAX_flt;
    for(float Y=-87;Y<88;Y+=6.3)for(float X=-87;X<88;X+=6.3){
        float A=X+R.FRandRange(-2,2),B=Y+R.FRandRange(-2,2),Z=Sample(A,B,0);
        if(Z-Sample(A,B,1)<.55 || A*A+B*B<70 || FMath::Square(A-22.f)+FMath::Square(B+6.f)<90 || R.FRand()<.35+.20*FMath::Sin(A*.19+B*.05))continue;
        float Size=R.FRandRange(4,10);int Kind=R.RandRange(0,2);
        const float Distance=FMath::Square(A-11)+FMath::Square(B+8);
        if(Distance<BestDistance){
            BestDistance=Distance;
            const FVector Root(A*100,B*100,Z*100);
            const FVector Eye=Root+FVector(.79,.72,.59)*Size*100;
            const FVector Target=Root+FVector(.13,.12,.89)*Size*100;
            LeafView=FTransform((Target-Eye).Rotation(),Eye);
        }
        if(Kind!=1&&Distance<BestTrunk){
            BestTrunk=Distance;
            const FVector Root(A*100,B*100,Z*100);
            const FVector Eye=Root+FVector(-.37,-.34,.16)*Size*100;
            const FVector Look=Root+FVector(.01,0,.20)*Size*100;
            TrunkView=FTransform((Look-Eye).Rotation(),Eye);
        }
        Stands[Kind].Emplace(FRotator(0,R.FRand()*360,0),FVector(A*100,B*100,Z*100-9),FVector(Size));
    }
    for(float Y=-136;Y<-87;Y+=6.5f)for(float X=-81;X<82;X+=7.f){
        FRandomStream U(FMath::FloorToInt(731*X+1897*Y));
        float A=X+U.FRandRange(-2,2),B=Y+U.FRandRange(-2,2),Z=Sample(A,B,0);
        if(Z-Sample(A,B,1)<.65 || U.FRand()<.45)continue;
        int Kind=U.RandRange(0,2);
        Stands[Kind].Emplace(FRotator(0,U.FRand()*360,0),FVector(A*100,B*100,Z*100-8),FVector(U.FRandRange(4,9)));
    }
    for(int K=0;K<52000;K++){
        float A=R.FRandRange(-39,39),B=R.FRandRange(-39,39),Z=Sample(A,B,0),Dry=Z-Sample(A,B,1);
        // Leave a narrow opening at the recorded soil contact near the landing.
        if(FMath::Square((A+.11f)/.52f)+FMath::Square((B-1.23f)/.80f)<1)continue;
        if(Dry<.09 || (Dry<.4 && R.FRand()>.27) || R.FRand()<.20+.17*FMath::Sin(A*1.1+B*.74))continue;
        float Size=R.FRandRange(.55,1.18)*FMath::Clamp(.8f+Dry,.55f,1.25f);
        Tufts.Emplace(FRotator(0,R.FRand()*360,0),FVector(A*100,B*100,Z*100-3),FVector(Size));
    }
    // Wide spacing and inexpensive silhouettes carry the meadow past the detailed patch.
    // Its independent seed keeps tree and near-grass placement stable when this layer changes.
    FRandomStream MeadowRandom(6129);
    TArray<FTransform> DistantTufts;
    for(float Y=-91;Y<91;Y+=1.04f)for(float X=-91;X<91;X+=1.04f){
        const float A=X+MeadowRandom.FRandRange(-.48,.48),B=Y+MeadowRandom.FRandRange(-.48,.48);
        const float Z=Sample(A,B,0);
        const float Dx=Sample(A+.5f,B,0)-Sample(A-.5f,B,0);
        const float Dy=Sample(A,B+.5f,0)-Sample(A,B-.5f,0);
        const float Cover=MeadowCover(Z-Sample(A,B,1),FMath::InvSqrt(1+Dx*Dx+Dy*Dy));
        if(MeadowRandom.FRand()>=Cover || A*A+B*B<100)continue;
        const float Height=MeadowRandom.FRandRange(.85,1.45);
        DistantTufts.Emplace(FRotator(0,MeadowRandom.FRand()*360,0),FVector(A*100,B*100,Z*100-5),FVector(1,1,Height));
    }
    // Preserve the original stand/placement seeds. Settle plants already
    // selected for the falls on the refined bed and clear the wet ledges.
    TArray<uint8> FineBed;
    if(!FFileHelper::LoadFileToArray(FineBed,*(FPaths::ProjectContentDir()/TEXT("falls-bed.bin")))||FineBed.Num()!=97*113*8)
        UE_LOG(LogTemp,Fatal,TEXT("Missing refined falls bed"));
    const float* Fine=reinterpret_cast<const float*>(FineBed.GetData());
    auto Settle=[&](TArray<FTransform>& Plants,float Foot,float DryMargin){
        Plants.RemoveAll([&](FTransform& Plant){
            FVector P=Plant.GetLocation();
            double U=(P.X*.01+26)*4,V=(P.Y*.01+83)*4;
            if(U<0||U>=112||V<0||V>=96)return false;
            const int I=int(U),J=int(V),K=(J*113+I)*2;
            auto At=[&](int C){
                return FMath::BiLerp(double(Fine[K+C]),double(Fine[K+2+C]),double(Fine[K+226+C]),double(Fine[K+228+C]),U-I,V-J);
            };
            double Z=At(0);
            if(Z-At(1)<DryMargin)return true;
            P.Z=Z*100-Foot;Plant.SetLocation(P);return false;
        });
    };
    for(auto& Stand:Stands)Settle(Stand,9,.55);
    Settle(DistantTufts,5,.30);
    auto* FarGrass=MeshGroup(TEXT("SedgeFar"),TEXT("M_TarnSedge"),15200);
    FarGrass->SetCastShadow(false);
    FarGrass->AddInstances(DistantTufts,false);
    UE_LOG(LogTemp,Display,TEXT("Far bank meadow %d clumps"),DistantTufts.Num());
    for(int I=0;I<3;I++){
        Wood[I]->AddInstances(Stands[I],false);Crowns[I]->AddInstances(Stands[I],false);
    }
    Grass->AddInstances(Tufts,false);
    UE_LOG(LogTemp,Display,TEXT("Lake grove %d trees, %d grass clumps"),Stands[0].Num()+Stands[1].Num()+Stands[2].Num(),Tufts.Num());
    return LeafView;
}
