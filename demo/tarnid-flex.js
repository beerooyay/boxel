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

function reaim(matrix,from,to,fraction=1) {
  const a=unit(from), b=unit(to), axis=cross(a,b), cos=dot(a,b);
  if(cos>.999999 || cos<-.999999)return;
  const half = fraction===.5;
  const scale = half ? 1/(2*Math.sqrt((1+cos)/2)) : 1;
  const twice = half ? 1/(2*(1+cos)*(1+Math.sqrt((1+cos)/2))) : 1/(1+cos);
  for(let i=0;i<12;i+=4){
    const original=[matrix[i],matrix[i+1],matrix[i+2]];
    const first=cross(axis,original), second=cross(axis,first);
    for(let j=0;j<3;j++)matrix[i+j]=original[j]+first[j]*scale+second[j]*twice;
  }
}

function legChains(node, aven) {
  const chains=aven ? [['thigh','calf','foot','toes','hock','toejoint'],['upperarm','lowerarm','hand','fingers','wrist','knuckle']] :
    [['Thigh','Shin','Hock','HindPaw'],['UpperFore','LowerFore','Carpus','ForePaw']];
  return (aven?['l','r']:['L','R']).flatMap(side=>chains.map(names=>names.map(name=>node(name+'_'+side))));
}

function aimLeg(world,[upper,lower,ankle,...digits],oldU,oldL,desired) {
  const u=world[upper], l=world[lower], foot=world[ankle], oldA=point(foot);
  const oldUpper=sub(oldL,oldU), oldLower=sub(oldA,oldL);
  const a=Math.hypot(...oldUpper), b=Math.hypot(...oldLower);
  const hip=point(u), direction=sub(desired,hip), axis=unit(direction);
  const reach=Math.max(Math.abs(a-b)+.0002,Math.min(a+b-.0002,Math.hypot(...direction)));
  const along=(a*a-b*b+reach*reach)/(2*reach), radius=Math.sqrt(Math.max(0,a*a-along*along));
  const aim=sub(oldL,hip), projection=dot(aim,axis);
  const pole=unit(aim.map((x,j)=>x-axis[j]*projection));
  const knee=hip.map((x,j)=>x+axis[j]*along+radius*pole[j]);
  const goal=hip.map((x,j)=>x+axis[j]*reach);
  reaim(u,oldUpper,sub(knee,hip));
  reaim(l,oldLower,sub(goal,knee));
  if(digits.length>1)reaim(world[digits[1]],oldLower,sub(goal,knee),.5);
  for(let j=0;j<3;j++){
    l[12+j]=knee[j];
    foot[12+j]=goal[j];
    for(const joint of digits)world[joint][12+j]+=goal[j]-oldA[j];
  }
}

export function loadPawPlacement(node,aven=true) {
  const legs=legChains(node,aven);
  return (world,offsets)=>{
    legs.forEach((leg,i)=>{
      const offset=offsets[i];
      if(Math.hypot(...offset)<.0001)return;
      const desired=point(world[leg[2]]).map((v,j)=>v+offset[j]);
      aimLeg(world,leg,point(world[leg[0]]),point(world[leg[1]]),desired);
    });
  };
}

export function loadFlex(node, aven=false) {
  const hips=node('Pelvis'), chest=node('Chest');
  const legs=legChains(node,aven);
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
    legs.forEach((leg,i)=>aimLeg(world,leg,...start[i],point(world[leg[2]])));
  };
}
