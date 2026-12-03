using UnrealBuildTool;
public class TarnShoreTarget : TargetRules {
    public TarnShoreTarget(TargetInfo t) : base(t) { Type=TargetType.Game; DefaultBuildSettings=BuildSettingsVersion.Latest; IncludeOrderVersion=EngineIncludeOrderVersion.Latest; ExtraModuleNames.Add("TarnShore"); }
}
