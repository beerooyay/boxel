"""Control layer: reverse-foot paw controls with two-bone IK for each leg."""
import bpy, math, mathutils
from mathutils import Vector as Vec
def build_controls(rig, pole_fore=-90., pole_hind=-90.):
    bpy.context.view_layer.objects.active=rig; bpy.ops.object.mode_set(mode='EDIT'); eb=rig.data.edit_bones
    def ctrl(name,head,tail,parent=None):
        b=eb.new(name); b.head=Vec(head); b.tail=Vec(tail); b.use_deform=False
        if parent: b.parent=eb[parent]
        return b
    for s,sx in (('l',1),('r',-1)):
        for limb,(wrist,upper,mid,dist,tip) in {'fore':('hand','upperarm','lowerarm','hand','fingers'),
                                                'hind':('foot','thigh','calf','foot','toes')}.items():
            w=eb[wrist+'_'+s].head.copy(); m=eb[tip+'_'+s].head.copy(); t=eb[tip+'_'+s].tail.copy()
            paw=ctrl(f'paw_{limb}_{s}',(m.x,m.y,0.),(m.x,m.y-.12,0.),'root')
            ctrl(f'ik_{limb}_{s}',w,w+Vec((0,0,.06)),'root')
            ctrl(f'mcp_{limb}_{s}',m,m+Vec((0,0,.04)),'root')
            ctrl(f'tip_{limb}_{s}',t,t+Vec((0,0,.03)),'root')
            j=eb[mid+'_'+s].head
            pole=(j.x+sx*.16,j.y+.35,j.z) if limb=='fore' else (j.x,j.y-.35,j.z)
            ctrl(f'pole_{limb}_{s}',pole,(pole[0],pole[1],pole[2]+.05),'pelvis' if limb=='hind' else 'spine_04')
    bpy.ops.object.mode_set(mode='POSE'); pb=rig.pose.bones
    for s in 'lr':
        for limb,(upper,mid,dist,tip) in {'fore':('upperarm','lowerarm','hand','fingers'),
                                          'hind':('thigh','calf','foot','toes')}.items():
            ik=pb[f'{mid}_{s}'].constraints.new('IK'); ik.target=rig; ik.subtarget=f'ik_{limb}_{s}'
            ik.pole_target=rig; ik.pole_subtarget=f'pole_{limb}_{s}'; ik.chain_count=2
            ik.pole_angle=math.radians(pole_fore if limb=='fore' else pole_hind); ik.use_tail=True
            d=pb[f'{dist}_{s}'].constraints.new('DAMPED_TRACK'); d.target=rig; d.subtarget=f'mcp_{limb}_{s}'
            d=pb[f'{tip}_{s}'].constraints.new('DAMPED_TRACK'); d.target=rig; d.subtarget=f'tip_{limb}_{s}'
    bpy.ops.object.mode_set(mode='OBJECT')
