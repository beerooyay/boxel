Shader "Tarn/Shore surface"
{
    Properties
    {
        _MainTex ("Coastal ground", 2D) = "white" {}
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows
        sampler2D _MainTex;
        struct Input { float2 uv_MainTex; float4 color : COLOR; };
        void surf(Input i, inout SurfaceOutputStandard o)
        {
            float wet = saturate(i.color.r);
            float3 sand = tex2D(_MainTex, i.uv_MainTex).rgb;
            o.Albedo = sand * lerp(float3(.97, .94, .89), float3(.52, .68, .62), wet);
            o.Smoothness = lerp(.13, .56, wet);
        }
        ENDCG
    }
    FallBack "Diffuse"
}
