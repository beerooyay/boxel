using System;

public sealed class SpringJump
{
    public const float ChargeSeconds = .80f;
    public const float FullHeight = RivergaleTiming.FullJumpRise;
    public const float HopHeight = RivergaleTiming.HopRise;
    const float Gravity = 9.81f;
    const float CrouchPose = RivergaleTiming.CrouchPeak;
    const float ExtensionRate = 1.35f;

    enum Stage { Idle, Charging, Extending, Flight, Landing }
    Stage stage;
    float hold, airTime, airDuration;

    public bool Active => stage != Stage.Idle;
    public bool Charging => stage == Stage.Charging;
    public float Charge => MotionPace.Ease(hold, 0f, ChargeSeconds);
    public float Height => HopHeight + (FullHeight - HopHeight) * Charge;
    public float ClipTime { get; private set; }
    public float Travel { get; private set; }
    // The authored pose already contains a 30 cm arc. Add only the difference
    // so a tap retains the original hop and all powers share one rigid rig.
    public float ExtraHeight => (Height - HopHeight) * 4f * Travel * (1f - Travel);

    public void Begin()
    {
        if (Active) return;
        stage = Stage.Charging;
        hold = ClipTime = Travel = airTime = 0f;
    }

    public void Advance(float seconds, bool held, float clipLength)
    {
        if (Charging)
        {
            if (held)
            {
                hold = Math.Min(ChargeSeconds, hold + seconds);
                ClipTime = Math.Min(CrouchPose, hold);
                return;
            }
            stage = Stage.Extending;
            airDuration = (float)Math.Sqrt(8f * Height / Gravity);
        }

        while (seconds > 0f && Active)
        {
            switch (stage)
            {
                case Stage.Extending:
                    float extension = (MotionPace.Takeoff - ClipTime) / ExtensionRate;
                    float extend = Math.Min(seconds, extension);
                    ClipTime += extend * ExtensionRate;
                    seconds -= extend;
                    if (extend >= extension) stage = Stage.Flight;
                    break;
                case Stage.Flight:
                    float remaining = airDuration - airTime;
                    float fly = Math.Min(seconds, remaining);
                    airTime += fly;
                    seconds -= fly;
                    Travel = Math.Min(1f, airTime / airDuration);
                    ClipTime = MotionPace.Takeoff + (MotionPace.Touchdown - MotionPace.Takeoff) * Travel;
                    if (fly >= remaining) stage = Stage.Landing;
                    break;
                case Stage.Landing:
                    ClipTime = Math.Min(clipLength, ClipTime + seconds);
                    if (ClipTime >= clipLength) stage = Stage.Idle;
                    seconds = 0f;
                    break;
            }
        }
    }
}
