using System;

public static class MotionPace
{
    public const float StrollSpeed = .37f;
    public const float WalkSpeed = .68f;
    public const float JogSpeed = RivergaleTiming.JogStride / RivergaleTiming.JogPeriod;
    public const float SprintSpeed = RivergaleTiming.SprintStride / RivergaleTiming.SprintPeriod;
    public const float UprightStride = RivergaleTiming.UprightStride;
    public const float UprightSpeed = UprightStride / RivergaleTiming.UprightPeriod;
    public const float Takeoff = RivergaleTiming.Takeoff;
    public const float Touchdown = RivergaleTiming.Touchdown;

    public struct GaitBlend
    {
        public float walk, jog, sprint, stride;
    }

    public static float Approach(float value, float target, float seconds, bool upright)
    {
        float rate = target > value ? (upright ? .9f : 1.65f) : (upright ? 1.7f : 2.7f);
        float step = Math.Max(0, seconds) * rate;
        return value < target ? Math.Min(value + step, target) : Math.Max(value - step, target);
    }

    public static float Ease(float value, float start, float end)
    {
        float fraction = Math.Min(1, Math.Max(0, (value - start) / (end - start)));
        return fraction * fraction * (3 - 2 * fraction);
    }

    public static GaitBlend At(float speed)
    {
        float enterJog = Ease(speed, .77f, JogSpeed);
        float enterSprint = Ease(speed, JogSpeed + .12f, SprintSpeed);
        float walk = (1 - enterJog) * (1 - enterSprint);
        float jog = enterJog * (1 - enterSprint);
        return new GaitBlend {
            walk = walk,
            jog = jog,
            sprint = enterSprint,
            stride = walk * RivergaleTiming.WalkStride + jog * RivergaleTiming.JogStride + enterSprint * RivergaleTiming.SprintStride
        };
    }

}
