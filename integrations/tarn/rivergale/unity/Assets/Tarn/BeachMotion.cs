using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

public sealed class BeachMotion : MonoBehaviour
{
    public Animator character;
    public Camera followCamera;
    public Transform heightOffset;
    public TextAsset soleSamples;
    public AnimationClip walk, jog, sprint, rise, uprightWalk, jump, chargedJump;

    PlayableGraph graph;
    AnimationMixerPlayable mixer;
    AnimationClipPlayable walkInput, jogInput, sprintInput, riseInput, uprightInput, jumpInput, chargedJumpInput;
    float gaitPhase, standTime, speed;
    float travelDirection = 1;
    readonly SpringJump spring = new SpringJump();
    float jumpAge, jumpEntryWeight, launchSpeed, soleLift;
    Vector3 jumpStart, jumpEnd;
    bool wantsUpright, jumpDestinationSet;
    SoleClearance soleClearance;

    void OnEnable()
    {
        character.applyRootMotion = false;
        character.runtimeAnimatorController = null;
        character.cullingMode = AnimatorCullingMode.AlwaysAnimate;
        soleClearance = new SoleClearance(soleSamples, character.GetComponentInChildren<SkinnedMeshRenderer>());
        graph = PlayableGraph.Create("Rivergale beach motion");
        graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
        mixer = AnimationMixerPlayable.Create(graph, 7);
        walkInput = Connect(walk, 0);
        jogInput = Connect(jog, 1);
        sprintInput = Connect(sprint, 2);
        riseInput = Connect(rise, 3);
        uprightInput = Connect(uprightWalk, 4);
        jumpInput = Connect(jump, 5);
        chargedJumpInput = Connect(chargedJump, 6);
        AnimationPlayableOutput.Create(graph, "Rivergale", character).SetSourcePlayable(mixer);
        graph.Play();
        EvaluatePose(0);
        FollowCamera(1);
    }

    AnimationClipPlayable Connect(AnimationClip clip, int slot)
    {
        var source = AnimationClipPlayable.Create(graph, clip);
        source.SetApplyFootIK(false);
        source.SetSpeed(0);
        graph.Connect(source, 0, mixer, slot);
        return source;
    }

    void OnDisable()
    {
        if (graph.IsValid()) graph.Destroy();
    }

    static bool Key(KeyCode key, KeyCode alternative) =>
        Input.GetKey(key) || Input.GetKey(alternative);

    bool Upright => standTime >= rise.length - .002f;
    bool Quadruped => standTime <= .002f;

    void Update()
    {
        float dt = Time.deltaTime;
        if (spring.Active)
        {
            AdvanceJump(dt);
        }
        else
        {
            if (Input.GetKeyDown(KeyCode.E)) wantsUpright = !wantsUpright;
            if (Input.GetKeyDown(KeyCode.Space) && Quadruped && !wantsUpright)
                BeginJump();
            else
                AdvanceGround(dt);
        }
        EvaluatePose(dt);
        FollowCamera(1 - Mathf.Exp(-4 * dt));
    }

    void AdvanceGround(float dt)
    {
        float turn = (Key(KeyCode.D, KeyCode.RightArrow) ? 1 : 0) -
                     (Key(KeyCode.A, KeyCode.LeftArrow) ? 1 : 0);
        float direction = (Key(KeyCode.W, KeyCode.UpArrow) ? 1 : 0) -
                          (Key(KeyCode.S, KeyCode.DownArrow) ? 1 : 0);
        bool postureReady = wantsUpright ? Upright : Quadruped;
        float target = 0;
        if (postureReady && direction != 0)
        {
            if (speed < .015f) travelDirection = direction;
            if (direction == travelDirection) target = RequestedSpeed();
        }
        speed = MotionPace.Approach(speed, target, dt, Upright);
        if (speed < .015f)
            standTime = Mathf.MoveTowards(standTime, wantsUpright ? rise.length : 0, dt);

        if (Quadruped || Upright)
            transform.Rotate(0, turn * Mathf.Lerp(87, 53, speed / MotionPace.SprintSpeed) * dt, 0, Space.World);
        if (speed > .001f)
        {
            var previous = transform.position;
            var next = OnShore(previous + transform.forward * travelDirection * speed * dt);
            transform.position = next;
            float moved = new Vector2(next.x - previous.x, next.z - previous.z).magnitude;
            float stride = Upright ? MotionPace.UprightStride : MotionPace.At(speed).stride;
            gaitPhase = Mathf.Repeat(gaitPhase + moved * travelDirection / stride, 1);
        }
    }

    float RequestedSpeed()
    {
        if (Upright) return MotionPace.UprightSpeed;
        if (Key(KeyCode.LeftControl, KeyCode.RightControl)) return MotionPace.SprintSpeed;
        if (Key(KeyCode.LeftShift, KeyCode.RightShift)) return MotionPace.JogSpeed;
        if (Key(KeyCode.LeftAlt, KeyCode.RightAlt)) return MotionPace.StrollSpeed;
        return MotionPace.WalkSpeed;
    }

    static Vector3 OnShore(Vector3 next)
    {
        next.x = Mathf.Clamp(next.x, -7.5f, 7.5f);
        next.z = Mathf.Clamp(next.z, -1.8f, 7.5f);
        if (Physics.Raycast(next + Vector3.up * 6, Vector3.down, out var hit, 14, LayerMask.GetMask("Default")))
            next.y = hit.point.y;
        return next;
    }

    void BeginJump()
    {
        jumpEntryWeight = MotionPace.Ease(speed, 0, .32f);
        jumpAge = 0;
        launchSpeed = speed;
        jumpStart = transform.position;
        jumpDestinationSet = false;
        spring.Begin();
    }

    void AdvanceJump(float dt)
    {
        jumpAge += dt;
        bool held = Input.GetKey(KeyCode.Space);
        spring.Advance(dt, held, jump.length);
        if (!spring.Charging && !jumpDestinationSet)
        {
            float reach = Mathf.Clamp(.28f + launchSpeed * .46f + .75f * spring.Charge, .28f, 2.40f);
            jumpEnd = OnShore(jumpStart + transform.forward * reach);
            jumpDestinationSet = true;
        }
        if (jumpDestinationSet)
            transform.position = Vector3.Lerp(jumpStart, jumpEnd, spring.Travel) + Vector3.up * spring.ExtraHeight;
        if (!spring.Active) speed = 0;
    }

    void EvaluatePose(float dt)
    {
        var pace = MotionPace.At(speed);
        float jumping = spring.Active ? 1 : 0;
        if (spring.Active)
            jumping = 1 - jumpEntryWeight * (1 - MotionPace.Ease(jumpAge, 0, .14f));
        float move = MotionPace.Ease(speed, 0, .32f) * (1 - jumping);
        float four = Quadruped ? move : 0;
        float two = Upright ? move : 0;
        walkInput.SetTime(gaitPhase * walk.length);
        jogInput.SetTime(gaitPhase * jog.length);
        sprintInput.SetTime(gaitPhase * sprint.length);
        riseInput.SetTime(Mathf.Min(standTime, rise.length - .0001f));
        uprightInput.SetTime(gaitPhase * uprightWalk.length);
        jumpInput.SetTime(Mathf.Min(spring.ClipTime, jump.length - .0001f));
        chargedJumpInput.SetTime(Mathf.Min(spring.ClipTime, chargedJump.length - .0001f));
        mixer.SetInputWeight(0, four * pace.walk);
        mixer.SetInputWeight(1, four * pace.jog);
        mixer.SetInputWeight(2, four * pace.sprint);
        mixer.SetInputWeight(3, 1 - four - two - jumping);
        mixer.SetInputWeight(4, two);
        mixer.SetInputWeight(5, jumping * (1 - spring.Charge));
        mixer.SetInputWeight(6, jumping * spring.Charge);
        heightOffset.localPosition = Vector3.zero;
        graph.Evaluate(dt);
        // Blending two fixed-length poses can still arc a planted sole
        // under the flat support plane. Recover that clearance as a group.
        float needed = transform.position.y - soleClearance.LowestWorldHeight() - .001f;
        soleLift = Mathf.Max(Mathf.Max(0, needed), soleLift - .45f * dt);
        heightOffset.localPosition = Vector3.up * soleLift;
    }

    void OnGUI()
    {
        GUI.Box(new Rect(12, 12, 474, 47),
            "WASD move   ·   Option stroll   ·   Shift jog   ·   Ctrl sprint\nE change stance   ·   hold and release Space to jump");
        if (spring.Charging)
            GUI.Box(new Rect(12, 64, 220, 28), $"Jump charge {(int)(spring.Charge*100)}%");
    }

    void FollowCamera(float weight)
    {
        var offset = -transform.forward * (3.7f + .33f * speed) + transform.right * 1.65f + Vector3.up * 1.65f;
        var cameraTransform = followCamera.transform;
        cameraTransform.position = Vector3.Lerp(cameraTransform.position, transform.position + offset, weight);
        cameraTransform.LookAt(transform.position + Vector3.up * .76f + transform.forward * .65f);
    }
}
