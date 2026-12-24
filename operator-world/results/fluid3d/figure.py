"""Plot actual Blender mesh surfaces and measured local-query scaling."""
from pathlib import Path
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

HERE=Path(__file__).resolve().parent
BG='#0a151e';INK='#ecf5f5';LABEL='#9fb5c1';TEAL='#72e6cc';ORANGE='#f9b46e'
plt.rcParams.update({'font.family':'DejaVu Sans','text.color':INK,'axes.labelcolor':INK,'xtick.color':LABEL,'ytick.color':LABEL,'axes.edgecolor':'#334c59','font.size':10})
def mesh():
    fig=plt.figure(figsize=(12,6.6),facecolor=BG,dpi=160)
    fig.text(.04,.93,'RB LABS    /    PRISM',c=TEAL,weight='bold')
    fig.text(.04,.86,'A real liquid simulation. Three different shutoff times.',size=19,weight='bold')
    fig.text(.04,.81,'Blender Mantaflow · 32³ · held-out scene 5100 · final frame 32',c=LABEL,size=10)
    for j,d in enumerate([0,8,16]):
        ax=fig.add_axes([.025+j*.325,.33,.32,.46],projection='3d',facecolor=BG)
        data=np.load(HERE/f'mantaflow/results/meshes/{d:02d}.npz')
        v=data['vertices'];f=data['faces']
        tri=v[f]
        normals=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
        normals/=np.maximum(np.linalg.norm(normals,axis=1)[:,None],1e-9)
        light=np.maximum(0,np.einsum('ij,j->i',normals,np.array([-.4,-.5,.768])))
        colors=np.c_[.07+.11*light,.28+.41*light,.33+.47*light,np.ones_like(light)]
        ax.add_collection3d(Poly3DCollection(tri,facecolors=colors,edgecolor='none',linewidth=0))
        ax.set_xlim(-1.9,1.9);ax.set_ylim(-1.9,1.9);ax.set_zlim(-1.9,1.2)
        ax.set_box_aspect((1,1,.8));ax.view_init(25,-58)
        ax.set_axis_off();ax.set_title(['Cut now','Cut after 8 ticks','Keep inflow on'][j],color=INK,fontsize=12,y=.94)
    ax=fig.add_axes([.09,.10,.84,.22],facecolor=BG)
    t=pd.read_csv(HERE/'mantaflow/results/predictions.csv')
    t=t[t.id==5100]
    ax.plot(t.delay,t.actual,'o-',c=TEAL,label='Full FLIP solver',lw=1.8,ms=3.5)
    ax.plot(t.delay,t.forecast,'o--',c=ORANGE,label='Learned response',lw=1.6,ms=3)
    ax.set_xlabel('Shutoff delay (frames)');ax.set_ylabel('Mean top surface (m)')
    ax.grid(alpha=.15);ax.legend(facecolor=BG,labelcolor=INK,frameon=False,loc='upper left',ncol=2)
    fig.savefig(HERE/'liquid-comparison.png',facecolor=BG)
def plot_scale():
    fig,axs=plt.subplots(1,2,figsize=(11.8,5.3),dpi=170,facecolor=BG,gridspec_kw={'width_ratios':[1.15,1]})
    fig.subplots_adjust(left=.08,right=.97,top=.77,bottom=.16,wspace=.32)
    fig.text(.05,.92,'RB LABS    /    PRISM',c=TEAL,weight='bold')
    fig.text(.05,.84,'17 outcomes from a local 3D fluid query',size=19,weight='bold')
    t=pd.read_csv(HERE/'test/timings.csv');t=t[t.method==3]
    ax=axs[0];ax.set_facecolor(BG)
    for water,c,name in [(0,ORANGE,'Thermal smoke'),(1,TEAL,'Water–air mixture')]:
        a=t[t.water==water].groupby('size').ms.quantile(.95)
        ax.plot(np.arange(4),a.values,'o-',label=name,c=c,lw=2)
    ax.set_xticks(np.arange(4),[f'{n}³' for n in [40,128,512,2048]])
    ax.set_ylabel('p95 latency (ms)');ax.set_xlabel('Addressable world size (procedural)')
    ax.axhline(1,ls='--',c=LABEL,alpha=.8);ax.set_ylim(0,1.08);ax.grid(alpha=.18);ax.legend(facecolor=BG,labelcolor=INK,frameon=False)
    ax=axs[1];ax.set_facecolor(BG)
    t=pd.read_csv(HERE/'parallel/test/timings.csv')
    vals=[]
    labels=[]
    for count in (27,125):
        for threads in (1,2):
            q=t[(t.probe_count==count)&(t.threads==threads)].ms.quantile(.95)
            vals.append(q);labels.append(f'{count} cells\n{threads} thread'+('s' if threads>1 else ''))
    ax.bar(np.arange(4),vals,color=[LABEL,TEAL,LABEL,TEAL],width=.65)
    for i,v in enumerate(vals):ax.text(i,v+.023,f'{v:.3f}',ha='center',size=10)
    ax.set_xticks(np.arange(4),labels);ax.axhline(1,ls='--',c=LABEL);ax.set_ylim(0,1.3);ax.set_ylabel('p95 latency (ms)');ax.grid(axis='y',alpha=.18)
    fig.text(.05,.047,'Exact scores against the native discrete solver. Full world rendering and FLIP prediction are separate workloads.',c=LABEL,size=10)
    fig.savefig(HERE/'scale.png',facecolor=BG)
if __name__=='__main__':
    mesh()
    plot_scale()
