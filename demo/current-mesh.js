// Surface nets on a moving local grid. Only visit cells touched by a
// parcel's compact density kernel. Disconnected spray gets its own surface.
export function currentMesh(){
  const N=80,S=N*N,size=S*N,axis=[1,N,S];
  const values=new Float32Array(size),active=[],cells=[],ids=new Int32Array(size);
  const vertices=new Float32Array(65535*6),indices=new Uint16Array(65535*18);
  const corners=[0,1,N,N+1,S,S+1,S+N,S+N+1];
  const edges=[];
  for(let i=0;i<8;i++)for(let d=0;d<3;d++)if(!(i&(1<<d)))edges.push([i,i+(1<<d),d]);
  function build(points,power,scaleFactor=1){
    let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
    for(const p of points){
      if(p.broken)continue;
      x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);z0=Math.min(z0,p.z);
      x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);z1=Math.max(z1,p.z);
    }
    if(x0===Infinity)return {vertices:vertices.subarray(0,0),indices:indices.subarray(0,0)};
    const step=Math.max(.058*scaleFactor,(x1-x0)/69,(y1-y0)/69,(z1-z0)/69);
    const radius=power===5?.105:power===3?.235:power===4?.28:.282*scaleFactor;

    x0=Math.floor(x0/step)-5;y0=Math.floor(y0/step)-5;z0=Math.floor(z0/step)-5;
    for(const p of points){
      if(p.broken)continue;
      const taper=power===5?.8+.66*p.u:(p.taper??1);
      const r=Math.max(1.48,radius*taper/step),scale=1/(r*r);
      const x=p.x/step-x0,y=p.y/step-y0,z=p.z/step-z0;
      for(let k=Math.ceil(z-r);k<=z+r;k++)for(let j=Math.ceil(y-r);j<=y+r;j++){
        const h=1-((k-z)**2+(j-y)**2)*scale;
        if(h<=0)continue;
        for(let i=Math.ceil(x-r);i<=x+r;i++){
          let w=h-(i-x)**2*scale;
          if(w<=0)continue;
          const index=i+j*N+k*S;
          if(!values[index])active.push(index);
          values[index]+=w*w*w;
        }
      }
    }
    // A wider kernel joins the sheet. Raise the liquid threshold so
    // solitary samples fade out rather than inflating into large beads.
    const iso=power<3?1.04:.37;
    let count=0,total=0;
    for(const m of active)if(values[m]>=iso)for(const offset of corners){
      const c=m-offset;
      if(ids[c])continue;
      ids[c]=-1;cells.push(c);
      let mask=0;
      for(let i=0;i<8;i++)if(values[c+corners[i]]>=iso)mask|=1<<i;
      if(mask===255||count>=65535)continue;
      let x=0,y=0,z=0,n=0;
      for(const [a,b,d] of edges){
        if(!(((mask>>a)^(mask>>b))&1))continue;
        const f=values[c+corners[a]],t=(iso-f)/(values[c+corners[b]]-f);
        x+=d===0?t:a&1;y+=d===1?t:(a>>1)&1;z+=d===2?t:a>>2;n++;
      }
      const v=count*6;
      ids[c]=++count;
      vertices[v]=(x0+c%N+x/n)*step;
      vertices[v+1]=(y0+Math.floor(c/N)%N+y/n)*step;
      vertices[v+2]=(z0+Math.floor(c/S)+z/n)*step;
      for(let d=0;d<3;d++){
        const a=axis[d],b=axis[(d+1)%3],e=axis[(d+2)%3];
        vertices[v+3+d]=values[c]+values[c+b]+values[c+e]+values[c+b+e]
          -values[c+a]-values[c+a+b]-values[c+a+e]-values[c+a+b+e];
      }
    }
    for(const m of active)if(values[m]>=iso)for(let d=0;d<3;d++){
      const a=axis[d],b=axis[(d+1)%3],e=axis[(d+2)%3];
      for(let sign=-1;sign<=1;sign+=2){
        if(values[m+sign*a]>=iso)continue;
        const c=sign>0?m:m-a;
        const i=ids[c]-1,j=ids[c-(sign>0?b:e)]-1,k=ids[c-b-e]-1,l=ids[c-(sign>0?e:b)]-1;
        if(Math.min(i,j,k,l)<0)continue;
        indices[total++]=i;indices[total++]=j;indices[total++]=k;
        indices[total++]=i;indices[total++]=k;indices[total++]=l;
      }
    }
    for(const c of cells)ids[c]=0;
    for(const m of active)values[m]=0;
    cells.length=active.length=0;
    return {vertices:vertices.subarray(0,count*6),indices:indices.subarray(0,total)};
  }
  return build;
}

// One scratch grid for all rendered parcel surfaces. Upload the returned
// views before building the next surface, including across elements.
let scratch;
export function parcelSurface(points,power,scale){
  scratch??=currentMesh();
  return scratch(points,power,scale);
}
