using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

public static class BeachSetup
{
    const string Assets = "Assets/Tarn/";
    const string Output = Assets + "Generated/";
    const string ScenePath = Output + "Rivergale Beach.unity";
    const int Size = 129;

    [MenuItem("Tarn/Open Rivergale Beach")]
    public static void OpenBeach()
    {
        if (File.Exists(ScenePath))
        {
            EditorSceneManager.OpenScene(ScenePath);
            var motion = UnityEngine.Object.FindFirstObjectByType<BeachMotion>();
            if (motion && motion.jog && motion.sprint && motion.uprightWalk && motion.jump && motion.chargedJump && motion.soleSamples) return;
        }
        CreateBeach();
    }

    public static void CreateBeach()
    {
        var modelPath = Assets + "Rivergale.glb";
        AssetDatabase.ImportAsset(modelPath, ImportAssetOptions.ForceSynchronousImport);
        var model = AssetDatabase.LoadAssetAtPath<GameObject>(modelPath);
        if (!model) throw new InvalidOperationException("Rivergale GLB import failed.");
        var animations = AssetDatabase.LoadAllAssetsAtPath(modelPath).OfType<AnimationClip>()
            .ToDictionary(clip => clip.name);
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        if (!AssetDatabase.IsValidFolder(Output.TrimEnd('/')))
            AssetDatabase.CreateFolder("Assets/Tarn", "Generated");

        var sandShader = Shader.Find("Tarn/Shore surface");
        var lakeShader = Shader.Find("Tarn/Lake surface");
        if (!sandShader || !lakeShader) throw new InvalidOperationException("Beach shader import failed.");
        var sand = new Material(sandShader);
        sand.mainTexture = AssetDatabase.LoadAssetAtPath<Texture2D>(Assets + "CoastalGround.jpg");
        var water = new Material(lakeShader);
        sand = SaveAsset(sand, "Shore surface.mat");
        water = SaveAsset(water, "Lake surface.mat");

        var shore = ReadShore(AssetDatabase.LoadAssetAtPath<TextAsset>(Assets + "Shore.bytes").bytes);
        MakeSurface("Shore", SaveAsset(Surface(shore, false), "Shore.asset"), sand, true);
        MakeSurface("Lake", SaveAsset(Surface(shore, true), "Lake.asset"), water, false);

        RenderSettings.ambientMode = AmbientMode.Trilight;
        RenderSettings.ambientSkyColor = new Color(.62f, .71f, .80f);
        RenderSettings.ambientEquatorColor = new Color(.39f, .45f, .43f);
        RenderSettings.ambientGroundColor = new Color(.28f, .24f, .18f);
        RenderSettings.fog = true;
        RenderSettings.fogMode = FogMode.ExponentialSquared;
        RenderSettings.fogDensity = .021f;
        RenderSettings.fogColor = new Color(.66f, .75f, .8f);

        var sun = new GameObject("Afternoon sun").AddComponent<Light>();
        sun.type = LightType.Directional;
        sun.color = new Color(1, .876f, .72f);
        sun.intensity = 1.24f;
        sun.shadows = LightShadows.Soft;
        sun.transform.rotation = Quaternion.Euler(37, -36, 0);

        var start = new Vector3(1, GroundAt(shore,66,66), 1);
        var player = new GameObject("Rivergale");
        player.transform.SetPositionAndRotation(start, Quaternion.Euler(0, -90, 0));
        var heightOffset = new GameObject("Sole clearance").transform;
        heightOffset.SetParent(player.transform, false);
        var subject = (GameObject)PrefabUtility.InstantiatePrefab(model, scene);
        subject.transform.SetParent(heightOffset, false);
        subject.transform.localPosition = Vector3.up * RivergaleTiming.GroundOffset;
        var skin = subject.GetComponentInChildren<SkinnedMeshRenderer>();
        if (!skin || skin.bones.Length < 30)
            throw new InvalidOperationException("Imported Rivergale skin is missing its skeleton.");

        var camera = new GameObject("Follow camera").AddComponent<Camera>();
        camera.clearFlags = CameraClearFlags.SolidColor;
        camera.backgroundColor = RenderSettings.fogColor;
        camera.nearClipPlane = .045f;
        camera.farClipPlane = 115;
        camera.fieldOfView = 53;
        camera.transform.position = start - player.transform.forward * 3.7f + new Vector3(0,1.65f,1.65f);
        camera.transform.LookAt(start + Vector3.up * .75f);
        camera.tag = "MainCamera";

        var controller = player.AddComponent<BeachMotion>();
        controller.character = subject.GetComponent<Animator>();
        if (!controller.character) controller.character = subject.AddComponent<Animator>();
        controller.followCamera = camera;
        controller.heightOffset = heightOffset;
        controller.soleSamples = AssetDatabase.LoadAssetAtPath<TextAsset>(Assets + "RivergaleSoles.json");
        controller.walk = animations["ForearmLedWalk"];
        controller.jog = animations["DiagonalJog"];
        controller.sprint = animations["BoundSprint"];
        controller.rise = animations["RiseUpright"];
        controller.uprightWalk = animations["UprightWalk"];
        controller.jump = animations["StandingJump"];
        controller.chargedJump = animations["ChargedJump"];

        EditorSceneManager.SaveScene(scene, ScenePath);
        EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
        AssetDatabase.SaveAssets();
        Debug.Log($"TARN_BEACH_READY {controller.walk.length:F3}s walk, {controller.jog.length:F3}s jog, {controller.sprint.length:F3}s sprint, {controller.uprightWalk.length:F3}s upright, {controller.jump.length:F3}s jump, {skin.bones.Length} bones");
    }

    static float[] ReadShore(byte[] bytes)
    {
        if (bytes == null || bytes.Length != Size * Size * 2 * 4)
            throw new InvalidDataException("Shore data has an unexpected size.");
        using var input = new BinaryReader(new MemoryStream(bytes));
        var heights = new float[Size*Size*2];
        for (int i=0; i<heights.Length; i++) heights[i] = input.ReadSingle();
        return heights;
    }

    static float GroundAt(float[] heights, int x, int z) =>
        heights[2*(z*Size+x)];

    static Mesh Surface(float[] heights, bool isWater)
    {
        var vertices = new Vector3[Size*Size];
        var uv = new Vector2[vertices.Length];
        var color = new Color[vertices.Length];
        var faces = new List<int>();
        for (int z=0; z<Size; z++)
        for (int x=0; x<Size; x++)
        {
            int i = z*Size+x;
            float ground = heights[2*i], water = heights[2*i+1];
            float depth = water-ground;
            vertices[i] = new Vector3((x-64)*.5f, isWater ? water : ground, (z-64)*.5f);
            uv[i] = new Vector2(x*.24f,z*.24f);
            color[i] = new Color(isWater ? Mathf.Clamp01(depth/1.4f) : Mathf.Clamp01(1+depth*4),0,0,1);
            if (x+1==Size || z+1==Size) continue;
            int north=i+Size;
            if (isWater && depth<=0 && !Wet(i+1) && !Wet(north) && !Wet(north+1)) continue;
            faces.Add(i); faces.Add(north); faces.Add(i+1);
            faces.Add(i+1); faces.Add(north); faces.Add(north+1);
        }
        var mesh = new Mesh { name=isWater ? "Tarn lake" : "Tarn shoreline" };
        mesh.vertices=vertices;
        mesh.triangles=faces.ToArray();
        mesh.uv=uv;
        mesh.colors=color;
        mesh.RecalculateNormals();
        return mesh;

        bool Wet(int i) => heights[2*i]<heights[2*i+1];
    }

    static void MakeSurface(string name, Mesh mesh, Material material, bool collider)
    {
        var surface = new GameObject(name);
        surface.AddComponent<MeshFilter>().sharedMesh = mesh;
        surface.AddComponent<MeshRenderer>().sharedMaterial = material;
        if (collider) surface.AddComponent<MeshCollider>().sharedMesh = mesh;
    }

    static T SaveAsset<T>(T asset, string name) where T : UnityEngine.Object
    {
        string path = Output + name;
        var existing = AssetDatabase.LoadAssetAtPath<T>(path);
        if (!existing)
        {
            AssetDatabase.CreateAsset(asset, path);
            return asset;
        }
        EditorUtility.CopySerialized(asset, existing);
        UnityEngine.Object.DestroyImmediate(asset);
        EditorUtility.SetDirty(existing);
        return existing;
    }
}
