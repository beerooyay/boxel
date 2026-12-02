"""Install the shared rig and timing into the Unity beach project."""

import argparse
import json
from pathlib import Path
import shutil
import sys

PACKAGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE))
from bundle import load_bundle


def stage(bundle_path, project):
    bundle = load_bundle(bundle_path)
    clips = bundle["clips"]
    target = project / "Assets" / "Tarn"
    if not (project / "Packages" / "manifest.json").is_file() or not target.is_dir():
        raise ValueError(f"Expected the Rivergale Unity beach project: {project}")

    values = {}
    for label, name in (("Walk", "ForearmLedWalk"), ("Jog", "DiagonalJog"),
                        ("Sprint", "BoundSprint"), ("Upright", "UprightWalk")):
        values[label + "Stride"] = clips[name]["stride_m"]
        if label != "Walk":
            values[label + "Period"] = clips[name]["cycle_s"]
    values["GroundOffset"] = bundle["ground_offset_m"]
    values["CrouchPeak"] = bundle["jump"]["crouch_s"]
    values["HopRise"] = bundle["jump"]["tap_rise_m"]
    values["FullJumpRise"] = bundle["jump"]["full_rise_m"]
    for label, key in (("Takeoff", "takeoff_s"), ("Touchdown", "touchdown_s")):
        values[label] = clips["StandingJump"][key]
        if values[label] != clips["ChargedJump"][key]:
            raise ValueError(f"Both jump clips must share {key} for blending")
    soles = json.loads((bundle_path / "RivergaleSoles.json").read_text(encoding="utf-8"))
    # glTFast reflects X on import. Match its skinned-mesh coordinates here.
    for probe in soles["probes"]:
        probe["position"]["x"] = -probe["position"]["x"]
    shutil.copyfile(bundle_path / "Rivergale.glb", target / "Rivergale.glb")
    (target / "RivergaleSoles.json").write_text(json.dumps(soles,separators=(",",":")),encoding="utf-8")
    fields = "\n".join(f"    public const float {key} = {value!r}f;" for key, value in values.items())
    (target / "RivergaleTiming.g.cs").write_text(
        "// Generated from the Rivergale motion bundle.\n"
        "public static class RivergaleTiming\n{\n" + fields + "\n}\n", encoding="utf-8")
    print(f"Staged seven Rivergale clips and sole data in {project}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, default=PACKAGE / "Build")
    parser.add_argument("--project", type=Path, default=Path(__file__).resolve().parent)
    args = parser.parse_args()
    stage(args.bundle, args.project)
