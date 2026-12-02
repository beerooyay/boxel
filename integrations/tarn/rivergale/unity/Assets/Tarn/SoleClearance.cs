using System;
using System.Collections.Generic;
using UnityEngine;

public sealed class SoleClearance
{
    [Serializable] sealed class Probe
    {
        public Vector3 position = Vector3.zero;
        public int[] joints = Array.Empty<int>();
        public float[] weights = Array.Empty<float>();
    }

    [Serializable] sealed class Data
    {
        public string[] bones = Array.Empty<string>();
        public Probe[] probes = Array.Empty<Probe>();
    }

    readonly Probe[] probes;
    readonly Transform[] bones;
    readonly Matrix4x4[] inverseBind, skinMatrices;

    public SoleClearance(TextAsset source, SkinnedMeshRenderer skin)
    {
        var data = JsonUtility.FromJson<Data>(source.text);
        probes = data.probes;
        bones = new Transform[data.bones.Length];
        inverseBind = new Matrix4x4[bones.Length];
        skinMatrices = new Matrix4x4[bones.Length];
        var byName = new Dictionary<string,int>();
        var imported = skin.bones;
        var bind = skin.sharedMesh.bindposes;
        for (int i = 0; i < imported.Length; i++)
            byName.Add(imported[i].name, i);
        for (int i = 0; i < bones.Length; i++)
        {
            int slot = byName[data.bones[i]];
            bones[i] = imported[slot];
            inverseBind[i] = bind[slot];
        }
    }

    public float LowestWorldHeight()
    {
        for (int i = 0; i < bones.Length; i++)
            skinMatrices[i] = bones[i].localToWorldMatrix * inverseBind[i];
        float lowest = float.PositiveInfinity;
        foreach (var probe in probes)
        {
            float height = 0;
            for (int i = 0; i < probe.joints.Length; i++)
            {
                if (probe.weights[i] <= 0) continue;
                var m = skinMatrices[probe.joints[i]];
                var p = probe.position;
                height += probe.weights[i] * (m.m10*p.x + m.m11*p.y + m.m12*p.z + m.m13);
            }
            if (height < lowest) lowest = height;
        }
        return lowest;
    }
}
