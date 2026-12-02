Shader "Tarn/Lake surface"
{
    SubShader
    {
        Tags { "Queue"="Transparent" "RenderType"="Transparent" }
        ZWrite Off
        Blend SrcAlpha OneMinusSrcAlpha
        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"
            struct Vertex { float4 vertex : POSITION; float4 color : COLOR; };
            struct Pixel { float4 clip : SV_POSITION; float3 world : TEXCOORD0; float depth : TEXCOORD1; };
            Pixel vert(Vertex v)
            {
                Pixel o;
                o.world = mul(unity_ObjectToWorld, v.vertex).xyz;
                o.clip = UnityObjectToClipPos(v.vertex);
                o.depth = v.color.r;
                return o;
            }
            fixed4 frag(Pixel i) : SV_Target
            {
                float s = dot(i.world.xz, float2(8., 4.2)) - _Time.y * 2.;
                float t = dot(i.world.xz, float2(-3., 12.)) + _Time.y * 1.9;
                float3 n = normalize(float3(.067 * cos(s), 1., .048 * cos(t)));
                float3 view = normalize(_WorldSpaceCameraPos.xyz - i.world);
                float rim = pow(1. - saturate(dot(view,n)), 4.);
                float glint = pow(saturate(dot(n, normalize(view + float3(-.42,.63,.65)))), 90.);
                float depth = saturate(i.depth);
                float3 water = lerp(float3(.145,.37,.32), float3(.055,.22,.245), depth);
                water = lerp(water,float3(.58,.73,.79), .76 * rim) + .45 * glint;
                return fixed4(water, smoothstep(0.,.14,depth) * lerp(.37,.91,max(rim,depth)));
            }
            ENDCG
        }
    }
}
