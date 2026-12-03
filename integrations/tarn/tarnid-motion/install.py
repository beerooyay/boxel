"""Import the shared locomotion library and write its validated Unreal asset paths."""
from pathlib import Path
import json,shutil,unreal
root=Path(__file__).resolve().parent/'Build'
config=[]
for name in ('Bracken','Rivergale','Pandan','Ajax'):
    info=json.loads((root/(name+'.json')).read_text())
    task=unreal.AssetImportTask();task.filename=str(root/(name+'.glb'));task.destination_path='/Game/TarnLocomotion/'+name
    task.automated=True;task.replace_existing=True;task.save=True
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    objects=[unreal.load_asset(x) for x in task.imported_object_paths]
    mesh,=[o for o in objects if isinstance(o,unreal.SkeletalMesh)]
    clips=[o for o in objects if isinstance(o,unreal.AnimSequence)]
    config.extend(['['+name+']','Mesh='+mesh.get_path_name(),'Floor='+str(info['floor']*100), 'SwimWaterline='+str(info.get('swim_waterline_cm', -13 * info['floor']))])
    for mode,meta in info['clips'].items():
        clip,=[o for o in clips if o.get_name()==name+mode]
        assert clip.get_skeleton()==mesh.skeleton and abs(clip.get_play_length()-meta['duration'])<.003
        config.extend([mode+'='+clip.get_path_name(),mode+'Stride='+str(meta['stride_cm'])])
    data=Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()))/'TarnLocomotion/Data'
    data.mkdir(exist_ok=True,parents=True);shutil.copyfile(root/(name+'.bin'),data/(name+'.bin'))
    probes=root/(name+'.pads')
    if probes.is_file():
        shutil.copyfile(probes, data/probes.name)
        config.append('PadProbes='+probes.name)
    unreal.log(f'TARNID_LIBRARY {name} {len(clips)} clips')
path=Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_config_dir()))/'TarnidLocomotion.ini'
path.with_suffix('.tmp').write_text('\n'.join(config)+'\n');path.with_suffix('.tmp').replace(path)
