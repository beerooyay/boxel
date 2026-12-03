import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from posekit import clay, cam, shot, WORK, BUILD
import bpy
clip=sys.argv[sys.argv.index('--')+1]; cycles=int(sys.argv[sys.argv.index('--')+2])
bpy.ops.wm.open_mainfile(filepath=BUILD+'/RivergaleRig2.blend')
rig=bpy.data.objects['RivergaleRig']; sc=bpy.context.scene; sc.render.fps=30
for t in list(rig.animation_data.nla_tracks): rig.animation_data.nla_tracks.remove(t)
act=bpy.data.actions[clip]; rig.animation_data.action=act
n=int(act.frame_range[1])
clay((960,720))
import os; os.makedirs(WORK+f'/frames/{clip}',exist_ok=True)
for f in range(n*cycles):
    sc.frame_set(f%n)
    cam((3.0,-.05,.8),(0,-.05,.75),ortho=2.3); shot(WORK+f'/frames/{clip}/a_{f:04d}.png')
    cam((1.75,-1.30,.98),(.03,-.08,.50),lens=34); shot(WORK+f'/frames/{clip}/b_{f:04d}.png')
