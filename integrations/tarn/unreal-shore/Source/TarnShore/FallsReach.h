#pragma once
#include "ProceduralMeshComponent.h"
#include "Misc/Paths.h"
#include "Misc/FileHelper.h"

struct FFallsSection{
    TArray<FVector> P,N;
    TArray<FVector2D> UV;
    TArray<FLinearColor> C;
    TArray<int32> Indices;
    void Quad(int I,int Stride){Indices.Append({I,I+Stride,I+1,I+1,I+Stride,I+Stride+1});}
    void Finish(UProceduralMeshComponent* Mesh,int Slot,UMaterialInterface* Material){
        Mesh->CreateMeshSection_LinearColor(Slot,P,Indices,N,UV,C,{},false);Mesh->SetMaterial(Slot,Material);
    }
};
inline void BuildFallsReach(UProceduralMeshComponent* Mesh,UMaterialInterface* Ground,UMaterialInterface* Water){
    TArray<uint8> Data,LaneData;
    if(!FFileHelper::LoadFileToArray(Data,*(FPaths::ProjectContentDir()/TEXT("falls-bed.bin"))) ||
       !FFileHelper::LoadFileToArray(LaneData,*(FPaths::ProjectContentDir()/TEXT("falls-lanes.bin"))) ||
       Data.Num()!=97*113*8 || LaneData.Num()!=81*6*4)UE_LOG(LogTemp,Fatal,TEXT("Missing Tarn falls export"));
    const float* H=reinterpret_cast<const float*>(Data.GetData());
    FFallsSection Bank,Pool,Curtain,Stone,Mist;
    constexpr int S=113;
    for(int J=0;J<97;J++)for(int I=0;I<S;I++){
        const int K=J*S+I;
        double X=-26+I*.25,Y=-83+J*.25,Z=H[2*K],L=H[2*K+1],D=L-Z;
        FVector Normal(H[2*(K-(I>0))]-H[2*(K+(I<112))],H[2*(K-S*(J>0))]-H[2*(K+S*(J<96))],.5);
        Normal.Normalize();Bank.P.Emplace(X*100,Y*100,Z*100);Bank.N.Add(Normal);
        Bank.UV.Emplace(.5+X/64,.5+(Y-.65*Z)/64);Bank.C.Emplace(FMath::Clamp(float(1+D*3),0.f,1.f),MeadowCover(-D,Normal.Z),1.-Normal.Z,1);
        Pool.P.Emplace(X*100,Y*100,L*100);Pool.N.Add(FVector::UpVector);
        Pool.UV.Emplace((X+15.2)/30.72,(Y+10.6)/23.04);Pool.C.Emplace(FMath::Clamp(D/1.4,0.,1.),1,0,1);
        if(I==112||J==96)continue;
        Bank.Quad(K,S);
        // The free sheet takes over at the ledge. Do not draw a ramp through the air.
        if(FMath::Max3(FMath::Abs(L-H[2*(K+1)+1]),FMath::Abs(L-H[2*(K+S)+1]),FMath::Abs(L-H[2*(K+S+1)+1]))>.55)continue;
        if(D>=0||H[2*(K+1)]<H[2*(K+1)+1]||H[2*(K+S)]<H[2*(K+S)+1]||H[2*(K+S+1)]<H[2*(K+S+1)+1])Pool.Quad(K,S);
    }
    const float* Lane=reinterpret_cast<const float*>(LaneData.GetData());
    auto BedHeight=[&](double X,double Y){
        double U=(X+26)*4,V=(Y+83)*4;
        int I=FMath::Clamp(FMath::FloorToInt(U),0,111),J=FMath::Clamp(FMath::FloorToInt(V),0,95),K=J*S+I;
        return FMath::BiLerp(double(H[2*K]),double(H[2*(K+1)]),double(H[2*(K+S)]),double(H[2*(K+S+1)]),U-I,V-J);
    };
    for(int J=0;J<=32;J++)for(int I=0;I<=80;I++){
        const float* A=Lane+6*I;double U=I/80.,T=J/32.,X=FMath::Lerp(A[0],A[3],T),Y=FMath::Lerp(A[1],A[4],T);
        X+=.06*T*FMath::Sin(13*U+T*4);
        Y+=.07*T*FMath::Sin(21*U-T*5);
        const double BedZ=BedHeight(X,Y);
        const double Flight=A[2]+.055-(A[2]-A[5])*(.34*T+.66*T*T);
        const double Z=FMath::Max(BedZ+.058,FMath::Max(double(A[5])+.016,Flight-.45*FMath::Sin(PI*T)));
        Curtain.P.Emplace(100*X,100*Y,100*Z);
        Curtain.N.Add(FVector(0,T*2,.55).GetSafeNormal());Curtain.UV.Emplace(U,T);Curtain.C.Add(FLinearColor::Black);
        if(I<80&&J<32)Curtain.Quad(J*81+I,81);
    }
    // Two overlapping, feathered plumes anchor the spray to the two impacts.
    for(int LaneIndex:{17,54}){
        const float* A=Lane+6*LaneIndex;
        int Start=Mist.P.Num();
        for(int V=0;V<=5;V++)for(int U=0;U<=8;U++){
            const double T=V/5.,Sway=U/8.-.5;
            const double X=A[3]+Sway*(2.35+1.45*T)+.19*T;
            const double Y=A[4]+.53+.78*T-.42*Sway*Sway;
            Mist.P.Emplace(100*X,100*Y,100*(A[5]-.12+1.31*T));
            Mist.UV.Emplace(U/8.,T);Mist.N.Emplace(0,1,0);
            Mist.C.Emplace(0,1,LaneIndex/81.,1);
            if(U<8&&V<5)Mist.Quad(Start+V*9+U,9);
        }
    }
    FRandomStream R(777);
    for(int B=0;B<120;B++){
        const int I=R.RandRange(18,92),J=R.RandRange(10,90),K=J*S+I;
        const double Z=H[2*K],Depth=H[2*K+1]-Z;
        if(Depth<-.95||Depth>.55)continue;
        const double X=(-26+I*.25)*100,Y=(-83+J*.25)*100,Size=R.FRandRange(14,61),Az=R.FRand()*6.28;
        if(Y>-7100 && Y<-6430 && X>-1500 && X<-870)continue;
        int Start=Stone.P.Num();
        for(int V=0;V<=6;V++)for(int U=0;U<=14;U++){
            const double A=U*2*PI/14.,Lat=(V/6.-.5)*PI;
            const FVector N(FMath::Cos(A)*FMath::Cos(Lat),FMath::Sin(A)*FMath::Cos(Lat),FMath::Sin(Lat));
            double Radius=Size*(1+.10*FMath::Sin(3*A+Az)*FMath::Cos(Lat));
            FVector P(X+N.X*Radius*1.27,Y+N.Y*Radius,Z*100-2+N.Z*Radius*.73);
            Stone.P.Add(P);Stone.N.Add(N);Stone.UV.Emplace(P.X/6400.+.5,P.Y/6400.+.5);Stone.C.Emplace(.72,0,1,1);
            if(V<6&&U<14)Stone.Quad(Start+V*15+U,15);
        }
    }
    auto* Flow=LoadObject<UMaterialInterface>(nullptr,TEXT("/Game/M_TarnFalls.M_TarnFalls"));check(Flow);
    Bank.Finish(Mesh,4,Ground);Pool.Finish(Mesh,5,Water);Curtain.Finish(Mesh,6,Flow);Stone.Finish(Mesh,8,Ground);Mist.Finish(Mesh,9,Flow);
}
