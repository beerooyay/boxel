// Add weight to the pose around the clip's existing paw path. The collision
// body and its contact clock can keep moving while the elbows and hocks yield.
const point = m => [m[12],m[13],m[14]];
const sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit = v => {
  const scale=1/Math.max(1e-9,Math.hypot(...v));
  return v.map(x=>x*scale);
};

function reaim(matrix,from,to) {
  const a=unit(from), b=unit(to), axis=cross(a,b), cos=dot(a,b);
  if(cos>.999999 || cos<-.999999)return;
  for(let i=0;i<12;i+=4){
    const original=[matrix[i],matrix[i+1],matrix[i+2]];
    const first=cross(axis,original), second=cross(axis,first);
    for(let j=0;j<3;j++)matrix[i+j]=original[j]+first[j]+second[j]/(1+cos);
  }
}

export function brackenFlex(node) {
  const hips=node('Pelvis'), chest=node('Chest');
  const legs=['L','R'].flatMap(side=>[['Thigh','Shin','Hock','HindPaw'],['UpperFore','LowerFore','Carpus','ForePaw']]
    .map(names=>names.map(name=>node(name+'_'+side))));
  const anchored=new Set(legs.flatMap(leg=>leg.slice(2)));
  const lock=new Set([node('Root'),node('Bracken'),...anchored]);

  return (world,fore,rear,bank) => {
    if(fore+rear<.001)return;
    const start=legs.map(([a,b])=>[point(world[a]),point(world[b])]);
    const back=world[hips][14], front=world[chest][14];
    for(const [i,m] of world.entries()) {
      if(lock.has(i))continue;
      const reach=Math.max(0,Math.min(1,(m[14]-back)/Math.max(.23,front-back)));
      m[13]-=rear+(fore-rear)*reach+bank*m[12];
    }
    legs.forEach(([upper,lower,ankle,paw],i)=>{
      const u=world[upper], l=world[lower], foot=world[ankle];
      const [oldU,oldL]=start[i], oldA=point(foot);
      const oldUpper=sub(oldL,oldU), oldLower=sub(oldA,oldL);
      const a=Math.hypot(...oldUpper), b=Math.hypot(...oldLower);
      const hip=point(u), direction=sub(oldA,hip), axis=unit(direction);
      const reach=Math.max(Math.abs(a-b)+.0002,Math.min(a+b-.0002,Math.hypot(...direction)));
      const along=(a*a-b*b+reach*reach)/(2*reach), radius=Math.sqrt(Math.max(0,a*a-along*along));
      const aim=sub(oldL,hip), projection=dot(aim,axis);
      const pole=unit(aim.map((x,j)=>x-axis[j]*projection));
      const knee=hip.map((x,j)=>x+axis[j]*along+radius*pole[j]);
      const goal=hip.map((x,j)=>x+axis[j]*reach);
      reaim(u,oldUpper,sub(knee,hip));
      reaim(l,oldLower,sub(goal,knee));
      for(let j=0;j<3;j++){
        l[12+j]=knee[j];
        foot[12+j]=goal[j];
        world[paw][12+j]+=goal[j]-oldA[j];
      }
    });
  };
}
