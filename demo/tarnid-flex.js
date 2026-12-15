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

// Scale only along the segment so the skin follows the new joint spacing
// without thinning the limbs or changing the size of the paws.
function scaleAlong(matrix,segment,ratio){
  const axis=unit(segment);
  for(let i=0;i<12;i+=4){
    const delta=(ratio-1)*(matrix[i]*axis[0]+matrix[i+1]*axis[1]+matrix[i+2]*axis[2]);
    for(let j=0;j<3;j++)matrix[i+j]+=delta*axis[j];
  }
}

function aimLeg(world,[upper,lower,ankle,...digits],oldU,oldL,desired,ratio=1,flare=0) {
  const u=world[upper], l=world[lower], foot=world[ankle], oldA=point(foot);
  const oldUpper=sub(oldL,oldU), oldLower=sub(oldA,oldL);
  const a=ratio*Math.hypot(...oldUpper), b=ratio*Math.hypot(...oldLower);
  const hip=point(u), direction=sub(desired,hip), axis=unit(direction);
  const reach=Math.max(Math.abs(a-b)+.0002,Math.min(a+b-.0002,Math.hypot(...direction)));
  const along=(a*a-b*b+reach*reach)/(2*reach), radius=Math.sqrt(Math.max(0,a*a-along*along));
  const aim=sub(oldL,hip), projection=dot(aim,axis);
  // Steer the elbow in the plane normal to the shoulder-to-wrist line.
  // This leaves the wrist target and both segment lengths unchanged.
  const pole=unit(aim.map((x,j)=>x-axis[j]*projection+
    flare*along*((j===0?1:0)-axis[0]*axis[j])));
  const knee=hip.map((x,j)=>x+axis[j]*along+radius*pole[j]);
  const goal=hip.map((x,j)=>x+axis[j]*reach);
  reaim(u,oldUpper,sub(knee,hip));
  reaim(l,oldLower,sub(goal,knee));
  if(ratio!==1){
    scaleAlong(u,sub(knee,hip),ratio);
    scaleAlong(l,sub(goal,knee),ratio);
  }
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

export function loadFlex(node, aven=false, {hind=1,front=1}={}) {
  const hips=node('Pelvis'), chest=node('Chest');
  const legs=legChains(node,aven);
  const anchored=new Set(legs.flatMap(leg=>leg.slice(2)));
  const lock=new Set([node('Root'),node('Bracken'),...anchored]);

  const resize=hind!==1 || front!==1;
  const foreBody=new Set(['Chest','Neck','UpperNeck','Head','Ear_L','Ear_R','Scapula_L','Scapula_R','UpperFore_L','UpperFore_R'].map(node));
  const spine=node('Spine');
  return (world,fore,rear,bank,flare=0) => {
    if(!resize && fore+rear<.001)return;
    const start=legs.map(([a,b])=>[point(world[a]),point(world[b])]);
    // Share the change in vertical reach across each pair of sockets.
    // Keep the tail with the pelvis even when it curls over the shoulders.
    const span=i=>start[i][0][1]-world[legs[i][2]][13];
    const rump=hind===1?0:(hind-1)*.5*(span(0)+span(2));
    const shoulder=front===1?0:(front-1)*.5*(span(1)+span(3));
    const back=world[hips][14], forward=world[chest][14];
    for(const [i,m] of world.entries()) {
      if(lock.has(i))continue;
      const reach=Math.max(0,Math.min(1,(m[14]-back)/Math.max(.23,forward-back)));
      if(resize)m[13]+=i===spine?(rump+shoulder)*.5:foreBody.has(i)?shoulder:rump;
      m[13]-=rear+(fore-rear)*reach+bank*m[12];
    }
    legs.forEach((leg,i)=>aimLeg(world,leg,...start[i],point(world[leg[2]]),i%2?front:hind,
      i===1?flare:i===3?-flare:0));
  };
}
