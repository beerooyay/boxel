using UnrealBuildTool;
using System.IO;
public class TarnShore : ModuleRules {
    public TarnShore(ReadOnlyTargetRules target) : base(target) {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[]{"Core","CoreUObject","Engine","InputCore","RHI","RenderCore","ProceduralMeshComponent"});
        string boxel = Path.Combine(ModuleDirectory,"..","ThirdParty","Boxel");
        PublicFrameworks.Add("JavaScriptCore");
        PublicIncludePaths.Add(boxel);
        PublicAdditionalLibraries.Add(Path.Combine(boxel,"libboxel_ffi.a"));
    }
}
