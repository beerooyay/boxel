using UnrealBuildTool;
public class TarnShoreEditorTarget : TargetRules {
    public TarnShoreEditorTarget(TargetInfo t) : base(t) { Type=TargetType.Editor; DefaultBuildSettings=BuildSettingsVersion.Latest; IncludeOrderVersion=EngineIncludeOrderVersion.Latest; ExtraModuleNames.Add("TarnShore"); }
}
