#pragma once
#include "CoreMinimal.h"

inline FVector2D SampleShoreBed(const TArray<float>& Heights, const TArray<uint8>& Relief, const FVector2D& Position, bool bRelief) {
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
        if (bRelief) {
            const int RX=FMath::RoundToInt(VX*32)%128, RY=FMath::RoundToInt(VY*32)%128;
            const double Fade=FMath::Clamp((8.-FMath::Max(FMath::Abs(VX-64.),FMath::Abs(VY-64.)))*.5,0.,1.);
            P.X+=(Relief[RY*128+RX]/255.-.5)*5.*Fade*FMath::Clamp(FMath::Abs(P.X-P.Y)/6.,0.,1.);
        }
        return P;
    };
    if (!bRelief) return Vertex(X,Y);
    const double SX=(X>=56. && X<72.)?1./16.:1., SY=(Y>=56. && Y<72.)?1./16.:1.;
    const double X0=FMath::FloorToDouble(X/SX)*SX, Y0=FMath::FloorToDouble(Y/SY)*SY;
    const double U=(X-X0)/SX,V=(Y-Y0)/SY;
    const FVector2D B=Vertex(X0+SX,Y0),C=Vertex(X0,Y0+SY);
    if(U+V<1.) {const auto A=Vertex(X0,Y0);return A+U*(B-A)+V*(C-A);}
    const auto D=Vertex(X0+SX,Y0+SY);
    return D+(1.-U)*(C-D)+(1.-V)*(B-D);
}
