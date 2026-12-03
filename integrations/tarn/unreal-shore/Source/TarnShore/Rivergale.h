#pragma once
#include "ProceduralMeshComponent.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

inline UProceduralMeshComponent* BuildRivergale(AActor* Owner,USceneComponent* Root){
    TArray<uint8> Bytes;
    if(!FFileHelper::LoadFileToArray(Bytes,*(FPaths::ProjectContentDir()/TEXT("rivergale.bin")))||Bytes.Num()<8)return nullptr;
    const uint32* Header=reinterpret_cast<const uint32*>(Bytes.GetData());
    const int V=Header[0],I=Header[1];
    if(V<=0||I<=0||Bytes.Num()!=8+int64(V)*48+int64(I)*4)return nullptr;
    const float* Source=reinterpret_cast<const float*>(Header+2);
    TArray<FVector> P,N;TArray<FLinearColor> C;TArray<FVector2D> UV;TArray<int32> Tri;
    for(int K=0;K<V;K++){
        const float* A=Source+K*12;
        const double foot=FMath::Clamp(1.-A[2]/38.,0.,1.);
        P.Emplace(A[1],-A[0],A[2]+foot*(-.32*A[0]-.087*A[1]));N.Emplace(A[4],-A[3],A[5]);
        C.Emplace(A[6],A[7],A[8],A[9]);UV.Emplace(A[10],A[11]);
    }
    const uint32* Faces=reinterpret_cast<const uint32*>(Source+V*12);
    for(int K=0;K<I;K++)Tri.Add(Faces[K]);
    auto* Body=NewObject<UProceduralMeshComponent>(Owner);
    Body->SetupAttachment(Root);Body->RegisterComponent();
    Body->SetRelativeLocation(FVector(0,0,26));
    Body->CreateMeshSection_LinearColor(0,P,Tri,N,UV,C,{},false,false);
    Body->SetMaterial(0,LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/M_Rivergale.M_Rivergale")));
    Body->SetVisibility(false);
    return Body;
}
