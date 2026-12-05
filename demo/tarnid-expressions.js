// Slow movement is kept on its own clock so gait changes never restart a look,
// ear flick or tail sweep.
const clamp=v=>Math.max(0,Math.min(1,v));
const ease=v=>v*v*(3-2*v);
const approach=(from,to,rate,dt)=>from+(to-from)*-Math.expm1(-rate*dt);
const unit=v=>{
  const length=Math.hypot(...v)||1;
  return v.map(x=>x/length);
};
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const xyz=m=>[m[12],m[13],m[14]];

function steerBranch(world, chain, target, amount) {
  const base=world[chain[0]], tip=world[chain.at(-1)];
  const origin=xyz(base);
  const from=unit(xyz(tip).map((value,i)=>value-origin[i]));
  const axisCross=cross(from,target), magnitude=Math.hypot(...axisCross);
  if(magnitude<1e-5)return;
  const axis=axisCross.map(x=>x/magnitude);
  const angle=amount*Math.atan2(magnitude,dot(from,target));
  rotateBranch(world,chain,origin,axis,angle);
}

function rotateBranch(world,chain,origin,axis,angle) {
  const c=Math.cos(angle),s=Math.sin(angle);
  const [ax,ay,az]=axis;
  for(const index of chain){
    const m=world[index];
    for(let col=0;col<16;col+=4){
      const px=col===12?origin[0]:0, py=col===12?origin[1]:0, pz=col===12?origin[2]:0;
      const x=m[col]-px, y=m[col+1]-py, z=m[col+2]-pz;
      const parallel=(1-c)*(ax*x+ay*y+az*z);
      m[col]=px+c*x+s*(ay*z-az*y)+parallel*ax;
      m[col+1]=py+c*y+s*(az*x-ax*z)+parallel*ay;
      m[col+2]=pz+c*z+s*(ax*y-ay*x)+parallel*az;
    }
  }
}

export function tarnidExpressions(aven, node, tilt) {
  const head=node('Head'), neck=node('Neck');
  const ears=new Map([['L',1],['R',-1]].map(([side,sign])=>[aven?node('ear_'+side.toLowerCase()):node('Ear_'+side),sign]));
  const branches=aven ? ['upper','lower'].flatMap(level=>['l','r'].map((side,index)=>{
    const chain=Array.from({length:6},(_,j)=>node(`plume_${level}_${side}_0${j+1}`));
    return {upper:level==='upper',sign:index===0?1:-1,chain,middle:chain.slice(1),end:chain.slice(2)};
  })) : ['Upper','Lower'].map((level,i)=>({
    upper:i===0,sign:i===0?1:-1,chain:Array.from({length:6},(_,j)=>node(level+'Tail'+(j+1)))
  }));
  const tail=new Map();
  for(const branch of branches)branch.chain.forEach((index,j)=>tail.set(index,[branch.upper,branch.sign,j]));
  let time=aven ? .72 : 2.6, stride=0, alert=0, running=0, fold=0, steer=0, tucked=false;

  function advance(dt, speed, turn, swim, slide, grounded) {
    time+=dt;
    const fast=swim ? 0 : ease(clamp((speed-1.70)/1.42));
    running=approach(running,fast,3.1,dt);
    fold=approach(fold,tucked?1:.90*running,3.8,dt);
    steer=approach(steer,turn,5,dt);
    alert=approach(alert,grounded&&!swim?1:0,5,dt);
    stride=approach(stride,swim?0:clamp(speed/2.9),3.8,dt);
    if(slide)alert=approach(alert,.36,10,dt);
  }

  function pose(index,m) {
    const roam=(1-.58*stride)*alert;
    if(index===neck){
      tilt(m,2,0,roam*.023*Math.sin(1.37*time-.36));
      tilt(m,1,2,roam*.016*Math.sin(2.13*time-.5));
    }
    if(index===head){
      tilt(m,2,0,roam*(.029*Math.sin(1.37*time)+.015*Math.sin(2.81*time))+.07*steer);
      tilt(m,1,2,roam*.023*Math.sin(2.13*time+.44));
    }
    const ear=ears.get(index);
    if(ear){
      const flick=Math.max(0,Math.cos(time*(ear===1?1.19:1.32)+ear*.83))**10;
      tilt(m,2,0,ear*alert*(.030*Math.sin(2.06*time+ear*.85)+.12*flick));
      tilt(m,1,2,-.055*running+ear*roam*.024*Math.sin(2.93*time));
    }
    const section=tail.get(index);
    if(!section)return;
    const [upper,side,j]=section;
    if(aven){
      const drift=time*2.37-.41*j+side*.25;
      tilt(m,2,0,(j===0?.044:.019)*Math.sin(drift)*(1-.47*fold));
      tilt(m,1,2,(j===0?.025:.013)*Math.sin(drift+.67));
    }else{
      // Two tails follow the same travelling sweep. The lower tail lags
      // slightly and traces a smaller arc at the tip.
      const drift=time*(2.17)-j*.43+(upper?0:-.17);
      const swing=(j===0?.081:.037)*(upper?1:.89);
      tilt(m,2,0,swing*Math.sin(drift)*(1-.39*running)-(j===0?.10:0)*steer);
      tilt(m,1,2,(j===0?(upper?-.19:.09)*running:0)+(j===0?.031:.015)*Math.sin(drift+.74));
    }
  }

  function resolve(world) {
    if(!aven){
      if(running>.001)for(const {upper,chain} of branches){
        const sweep=.13*Math.sin(time*2.17-(upper?0:.16))-.18*steer;
        steerBranch(world,chain,unit([sweep,upper?.12:-.10,-1]),.87*running);
      }
      return;
    }
    if(fold<.001)return;
    // Bring the whole branches around their sockets. No branch loses length.
    // The paired offsets keep four layers of fur around a single silhouette.
    for(const {upper,sign,chain,middle,end} of branches){
      const side=sign*(upper?.061:.092)+.22*steer+.054*Math.sin(time*2.1);
      const lift=(upper?.23:.14)+.05*Math.sin(time*2.1-.4);
      steerBranch(world,chain,unit([side,lift,-.94]),fold);
      steerBranch(world,end,unit([.52*side,upper?.035:.16,-1]),.43*fold);
      const origin=xyz(world[chain[0]]);
      const axis=unit(xyz(world[chain.at(-1)]).map((x,i)=>x-origin[i]));
      rotateBranch(world,chain,origin,axis,-sign*(upper?.50:.17)*fold);
      // The upper vanes have forward-facing tufts. Roll these down at the
      // middle hinge so the loose tips do not stand above the gathered tail.
      if(upper) rotateBranch(world,middle,xyz(world[middle[0]]),[1,0,0],.30*fold);
    }
  }
  return {advance,pose,resolve,toggle:()=>tucked=!tucked};
}
