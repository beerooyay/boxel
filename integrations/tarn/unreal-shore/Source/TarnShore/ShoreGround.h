#pragma once
#include "ProceduralMeshComponent.h"
#include "BankMeadow.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

// Add scan-scale relief at the contact shore. Shared axes keep the transition watertight.
inline void BuildShoreGround(UProceduralMeshComponent* Mesh,const float* H){
    TArray<uint8> Relief;
    if(!FFileHelper::LoadFileToArray(Relief,*(FPaths::ProjectContentDir()/TEXT("shore-relief.bin"))) || Relief.Num()!=128*128)
        UE_LOG(LogTemp,Fatal,TEXT("Missing 128 x 128 coastal relief"));
    TArray<double> Axis;
    for(int K=0;K<128;++K){
        const int Cuts=K>=56 && K<72 ? 16 : 1;
        for(int J=0;J<Cuts;++J)Axis.Add(K+double(J)/Cuts);
    }
    Axis.Add(128.);
    const int Side=Axis.Num();
    TArray<FVector> Vertices,Normals;
    TArray<FVector2D> UV;
    TArray<FLinearColor> Colors;
    TArray<int32> Indices;
    for(double Y:Axis)for(double X:Axis){
        const int I=FMath::Min(127,int(X)),J=FMath::Min(127,int(Y));
        const double U=X-I,V=Y-J;
        const float* P=H+2*(J*129+I);
        auto Height=[&](int Channel){
            const float* Q=P+Channel;
            return U+V<1 ? Q[0]+U*(Q[2]-Q[0])+V*(Q[258]-Q[0])
                         : Q[260]+(1-U)*(Q[258]-Q[260])+(1-V)*(Q[2]-Q[260]);
        };
        const double Ground=Height(0),Depth=Height(1)-Ground;
        const double Fade=FMath::Clamp((8.-FMath::Max(FMath::Abs(X-64),FMath::Abs(Y-64)))*.5,0.,1.);
        const int RX=FMath::RoundToInt(X*32)%128,RY=FMath::RoundToInt(Y*32)%128;
        // Keep the exported water contact line intact as the relief approaches it.
        const double Offset=(Relief[RY*128+RX]/255.-.5)*5.*Fade*FMath::Clamp(FMath::Abs(Depth)/.06,0.,1.);
        Vertices.Emplace((X-64)*50,(Y-64)*50,100*Ground+Offset);
        UV.Emplace(X/128.,Y/128.);Colors.Emplace(FMath::Clamp(float(1+Depth*3),0.f,1.f),MeadowCover(-Depth,1),0,1);
    }
    for(int Y=0;Y<Side;Y++)for(int X=0;X<Side;X++){
        const int K=Y*Side+X;
        const FVector Dx=Vertices[K+(X+1<Side)]-Vertices[K-(X>0)];
        const FVector Dy=Vertices[K+Side*(Y+1<Side)]-Vertices[K-Side*(Y>0)];
        Normals.Add(FVector::CrossProduct(Dx,Dy).GetSafeNormal());
        Colors[K].G*=MeadowCover(1,Normals.Last().Z);
        if(X+1<Side&&Y+1<Side)Indices.Append({K,K+Side,K+1,K+1,K+Side,K+Side+1});
    }
    Mesh->CreateMeshSection_LinearColor(0,Vertices,Indices,Normals,UV,Colors,{},false);
}
