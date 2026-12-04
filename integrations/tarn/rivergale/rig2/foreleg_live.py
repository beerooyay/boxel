"""From the exported GLB: per-frame foreleg joint angles (shoulder, elbow, wrist, knuckle) for both sides,
plus close-up frames of each front leg (left side camera / right side camera) for every locomotion clip."""
import sys,os,math,json; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
import bpy
from posekit import clay, cam, shot, BUILD, WORK
out=sys.argv[sys.argv.index('--')+1]; os.makedirs(out,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; sc.render.fps=30
bpy.ops.import_scene.gltf(filepath=BUILD+'/RivergaleRig2.glb')
arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]; clay((640,640))
def ang(a,b):  # angle between two bone directions, degrees
    return math.degrees(a.angle(b))
stats={}
for clip in ('Walk','Trot','Gallop','Gallop_Leap','Jump','Walk_To_Trot'):
    arm.animation_data.action=bpy.data.actions[clip]; n=int(bpy.data.actions[clip].frame_range[1])+1
    os.makedirs(f'{out}/{clip}',exist_ok=True); S={}
    for f in range(n):
        sc.frame_set(f); pb=arm.pose.bones; M=arm.matrix_world
        for s in 'lr':
            d=lambda b:(M@pb[f'{b}_{s}'].tail-M@pb[f'{b}_{s}'].head)
            row=dict(shoulder=ang(d('scapula'),d('upperarm')),elbow=ang(d('upperarm'),d('lowerarm')),
                     wrist=ang(d('lowerarm'),d('hand')),knuckle=ang(d('hand'),d('fingers')),
                     reach=(M@pb[f'upperarm_{s}'].head-M@pb[f'hand_{s}'].head).length)
            for k,v in row.items(): S.setdefault(f'{s}.{k}',[]).append(v)
        if f%1==0:
            cam((1.25,-.40,.42),(0,-.40,.32),ortho=.95); shot(f'{out}/{clip}/L_{f:04d}.png')
            cam((-1.25,-.40,.42),(0,-.40,.32),ortho=.95); shot(f'{out}/{clip}/R_{f:04d}.png')
    stats[clip]={k:[round(min(v),1),round(max(v),1)] for k,v in S.items()}
    json.dump(S,open(f'{out}/{clip}/angles.json','w'))
for c,v in stats.items():
    print(c)
    for j in ('shoulder','elbow','wrist','knuckle','reach'):
        print('   %-8s L %-14s R %s'%(j,v['l.'+j],v['r.'+j]))
