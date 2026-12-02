"""Import the shared Rivergale bundle into the open TarnShore project."""

import os
import shutil
import sys
from pathlib import Path

import unreal

PACKAGE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE))
from bundle import CLIPS, load_bundle

BUNDLE = Path(os.environ.get("TARN_RIVERGALE_BUNDLE") or PACKAGE / "Build")
DESTINATION = "/Game/TarnMotion/Rivergale"


def main():
    bundle = load_bundle(BUNDLE)
    model = BUNDLE / "Rivergale.glb"
    soles = BUNDLE / "RivergaleWalkSoles.bin"
    if not model.is_file() or not soles.is_file():
        raise FileNotFoundError(f"Build the Rivergale bundle first: {BUNDLE}")

    task = unreal.AssetImportTask()
    task.filename = str(model)
    task.destination_path = DESTINATION
    task.automated = True
    task.replace_existing = True
    task.save = True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])

    imported = [unreal.load_asset(path) for path in task.imported_object_paths]
    meshes = [asset for asset in imported if isinstance(asset, unreal.SkeletalMesh)]
    assets = [asset for asset in imported if isinstance(asset, unreal.AnimSequence)]
    if len(meshes) != 1:
        raise RuntimeError(f"Expected one Rivergale skeletal mesh, got {len(meshes)}")
    clips = {}
    for name in CLIPS:
        matches = [clip for clip in assets if clip.get_name().endswith(name)]
        if len(matches) != 1:
            raise RuntimeError(f"Expected one {name} clip, got {len(matches)}")
        clip = matches[0]
        if abs(clip.get_play_length() - bundle["clips"][name]["cycle_s"]) > .001:
            raise RuntimeError(f"Imported duration mismatch for {name}")
        clips[name] = clip

    relative_soles = Path("TarnMotion/Rivergale/RivergaleWalkSoles.bin")
    output_soles = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir())) / relative_soles
    output_soles.parent.mkdir(parents=True, exist_ok=True)
    pending = output_soles.with_suffix(".tmp")
    shutil.copyfile(soles, pending)
    pending.replace(output_soles)

    config_dir = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_config_dir()))
    config = config_dir / "TarnRivergaleMotion.ini"
    pending = config.with_suffix(".tmp")
    pending.write_text("[RivergaleMotion]\n"
                       f"Mesh={meshes[0].get_path_name()}\n"
                       f"Walk={clips['ForearmLedWalk'].get_path_name()}\n"
                       f"Soles={relative_soles.as_posix()}\n", encoding="utf-8")
    pending.replace(config)
    unreal.log(f"TARN_RIVERGALE_IMPORTED mesh={meshes[0].get_path_name()} clips={','.join(clips)} config={config}")


if __name__ == "__main__":
    main()
