#include "ShoreWalkEffects.h"
#include "ShoreWalk.h"
#include "ShoreWater.h"
#include "Engine/Texture2D.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "RHICommandList.h"
#include "TextureResource.h"

namespace {
constexpr int32 Width=2048, Height=512;
constexpr double PixelCm=.65;
const FVector2D AtlasMin(-665.6,-266.4);

double SmoothStep(double A,double B,double X){
    const double T=FMath::Clamp((X-A)/(B-A),0.,1.);
    return T*T*(3.-2.*T);
}

uint8 SlopeByte(double Value){
    return uint8(FMath::Clamp(FMath::RoundToInt(128.+127.*Value),0,255));
}
}

FShoreWalkEffects::FShoreWalkEffects(UMaterialInstanceDynamic* Surface,FShoreWater* Solver,UMaterialInstanceDynamic* WaterMID):Water(Solver),WaterSurface(WaterMID){
    Pixels.SetNumUninitialized(Width*Height*4);
    for(int32 I=0;I<Pixels.Num();I+=4){
        Pixels[I]=0;Pixels[I+1]=128;Pixels[I+2]=128;Pixels[I+3]=255;
    }
    Tracks=UTexture2D::CreateTransient(Width,Height,PF_R8G8B8A8,NAME_None,TConstArrayView64<uint8>(Pixels.GetData(),Pixels.Num()));
    Tracks->SRGB=false;Tracks->NeverStream=true;Tracks->Filter=TF_Bilinear;
    Tracks->AddressX=TA_Clamp;Tracks->AddressY=TA_Clamp;
    Tracks->UpdateResource();
    Surface->SetTextureParameterValue(TEXT("PawAtlas"),Tracks);
    Surface->SetVectorParameterValue(TEXT("PawAtlasBounds"),FLinearColor(AtlasMin.X,AtlasMin.Y,1./(Width*PixelCm),1.));
    Water->StartLiveContacts();
}

void FShoreWalkEffects::Advance(double Dt){
    Seconds+=Dt;
    WaterSurface->SetScalarParameterValue(TEXT("PawWaveClock"),Seconds);
}

void FShoreWalkEffects::Contact(const FShoreWalk& Walk,const FShorePawContact& Paw){
    const FVector& Ground=Paw.Location;
    const double DepthCm=Paw.DepthCm;
    if(DepthCm<=4.5){
        // Sand still takes an impression under the first thin sheet of water.
        const double Load=FMath::Lerp(.77,.99,SmoothStep(-22.,-1.,DepthCm));
        Stamp(Walk,Paw,Load);
    }
    if(DepthCm>.12){
        const double Strength=(.12+.76*SmoothStep(0.,20.,DepthCm))*(Paw.Paw<2?1.12:.92);
        const bool bWet=Water->PawTouch(8.+Ground.X/100.,23.+Ground.Y/100.,(Ground.Z+DepthCm)/100.,Strength);
        if(bWet){
            const FName Slot(*FString::Printf(TEXT("PawWave%d"),NextRipple));
            WaterSurface->SetVectorParameterValue(Slot,FLinearColor(Ground.X,Ground.Y,Seconds,Strength));
            NextRipple=(NextRipple+1)%12;
        }
        UE_LOG(LogTemp,Display,TEXT("SHORE_WALK_WATER x=%.1f y=%.1f depth=%.2f impulse=%.3f connected=%d"),Ground.X,Ground.Y,DepthCm,Strength,int32(bWet));
    }
}

void FShoreWalkEffects::Stamp(const FShoreWalk& Walk,const FShorePawContact& Paw,double Load){
    const FShorePawSoles& Bake=Walk.Soles;
    const FVector2D Center(Paw.Location);
    const FVector2D Left(Paw.LeftAxis),Forward(Paw.ForwardAxis);
    const double Det=Left.X*Forward.Y-Left.Y*Forward.X;
    if(FMath::Abs(Det)<.01)return;
    const FVector2D Pixel=(Center-AtlasMin)/PixelCm;
    const double Half=(Bake.Size-1)*.5;
    const int32 Border=FMath::CeilToInt(Half*Bake.Spacing*(Left.Size()+Forward.Size())/PixelCm)+2;
    const int32 MinX=FMath::Max(0,FMath::FloorToInt(Pixel.X)-Border),MinY=FMath::Max(0,FMath::FloorToInt(Pixel.Y)-Border);
    const int32 MaxX=FMath::Min(Width-1,FMath::CeilToInt(Pixel.X)+Border),MaxY=FMath::Min(Height-1,FMath::CeilToInt(Pixel.Y)+Border);
    if(MinX>MaxX||MinY>MaxY)return;
    const int32 W=MaxX-MinX+1,H=MaxY-MinY+1;
    TArray<float> Indent; Indent.SetNumZeroed(W*H);
    const double Compression=FMath::Lerp(.64,1.05,SmoothStep(-18.,0.,Paw.DepthCm));
    for(int32 Y=MinY;Y<=MaxY;++Y)for(int32 X=MinX;X<=MaxX;++X){
        const FVector2D WorldXY=AtlasMin+FVector2D(X+.5,Y+.5)*PixelCm;
        const FVector2D Delta=WorldXY-Center;
        const double U=(Delta.X*Forward.Y-Delta.Y*Forward.X)/Det;
        const double V=(Left.X*Delta.Y-Left.Y*Delta.X)/Det;
        const float Sample=Bake.Sample(Paw.Paw,Half+U/Bake.Spacing,Half+V/Bake.Spacing);
        if(Sample<=0.f)continue;
        const double Clearance=(1.-Sample)*Bake.HeightRange;
        const double PlaneZ=Paw.Location.Z+Paw.LeftAxis.Z*U+Paw.ForwardAxis.Z*V;
        const double LocalBed=Walk.SampleSurface(WorldXY).X;
        const double Penetration=FMath::Clamp(Compression+LocalBed-PlaneZ,0.,1.40)-Clearance;
        Indent[(Y-MinY)*W+X-MinX]=float(FMath::Clamp(Penetration,0.,1.40)*Load);
    }
    int32 Covered=0;
    for(int32 Y=0;Y<H;++Y)for(int32 X=0;X<W;++X){
        const int32 K=Y*W+X, I=4*((MinY+Y)*Width+MinX+X);
        const double Depth=Indent[K];
        if(Depth<=.001)continue;
        ++Covered;
        const uint8 Shade=uint8(FMath::Clamp(FMath::RoundToInt(255.*Depth/1.40),0,255));
        if(Shade<Pixels[I])continue;
        const int32 L=FMath::Max(0,X-1),R=FMath::Min(W-1,X+1);
        const int32 B=FMath::Max(0,Y-1),T=FMath::Min(H-1,Y+1);
        Pixels[I]=Shade;
        Pixels[I+1]=SlopeByte((Indent[Y*W+R]-Indent[Y*W+L])/(2.*PixelCm));
        Pixels[I+2]=SlopeByte((Indent[T*W+X]-Indent[B*W+X])/(2.*PixelCm));
    }
    if(Covered==0)return;
    TArray<uint8> Tile;Tile.Reserve(W*H*4);
    for(int32 Y=MinY;Y<=MaxY;++Y)Tile.Append(Pixels.GetData()+4*(Y*Width+MinX),4*W);
    const FTextureRHIRef Texture=Tracks->GetResource()->TextureRHI;
    const FUpdateTextureRegion2D Region(MinX,MinY,0,0,W,H);
    ENQUEUE_RENDER_COMMAND(UploadTarnPaw)([Texture,Region,Pitch=uint32(W*4),Tile=MoveTemp(Tile)](FRHICommandListImmediate& Cmd){
        Cmd.UpdateTexture2D(Texture,0,Region,Pitch,Tile.GetData());
    });
    UE_LOG(LogTemp,Display,TEXT("SHORE_WALK_PRINT x=%.1f y=%.1f meshPaw=%d texels=%d"),Center.X,Center.Y,Paw.Paw,Covered);
}
