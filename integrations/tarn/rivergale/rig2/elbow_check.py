"""Elbow sanity per side over a walk/trot cycle: elbow offset from the shoulder->wrist line (x out, y back),
and whether the wrist reached its IK target. Both sides should mirror."""
import sys; sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from gaits_anim import *
rig,me=open_rig(WORK+'/rivergale_v2.blend'); B=rig.data.bones
for g in (WALK,TROT):
    for s,sx in (('l',1),('r',-1)):
        rows=[]
        for k in range(12):
            pose(rig,g,g.period*k/12); bpy.context.view_layer.update(); pb=rig.pose.bones
            S_=pb['upperarm_'+s].head; E=pb['lowerarm_'+s].head; Wr=pb['hand_'+s].head
            ik=pb['ik_fore_'+s]; T=B['ik_fore_'+s].head_local+B['ik_fore_'+s].matrix_local.to_3x3()@ik.location
            line=(Wr-S_).normalized(); off=(E-S_)-line*((E-S_).dot(line))
            rows.append((round(sx*off.x*100,1),round(off.y*100,1),round((Wr-T).length*100,1)))
        print(g.name,s,'elbow out/back cm, wrist miss cm:',rows)
