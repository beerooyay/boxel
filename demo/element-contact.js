// Sample one irregular patch per impact into the existing Boxel soil fields.
// The marks hold only short-lived rendering data. Moisture and wear persist
// independently of the spell or the equipped slot.
import {CINDER} from './elements.js';
import {rules} from './power-rules.js';
export function elementContacts(soil,ground){
  const marks=[];
  function stamp(x,z,id,strength,yaw=0){
    const water=id<3,ice=id>=3&&id<6,earth=rules[id].element==='earth';
    const fire=rules[id].element==='fire',air=!water&&!ice&&!earth&&!fire;
    const r=Math.min(1.95,Math.sqrt(strength)*(water?1.24:ice?.76:earth?1.57:air?1.06:.91));
    const seed=x*35.71+z*16.11;
    const width=id===1?1.72:id===CINDER?1.45:1;
    // High-rate hail and splash packets already have individual particles.
    // Merge nearby deposits to bound work at the instant of contact.
    for(let i=marks.length-1;i>=0;i--){
      const m=marks[i];
      if(m.t>.12)break;
      if(id===m.id && (x-m.x)**2+(z-m.z)**2<.21*m.r*m.r)return;
    }
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const count=Math.ceil(8*r*r*width)+4;
    const y=ground(x,z),rim=[];
    for(let i=0;!air&&i<count;i++){
      const u=Math.sqrt(i/count),a=seed+i*2.4;
      const side=r*width*u*Math.cos(a),along=r*u*Math.sin(a);
      const load=(1-.67*u)*Math.min(1,strength+.3);
      soil(x+c*side+s*along,z+s*side-c*along,{
        wear:load*(earth?.82:fire?.53:.23),
        moisture:load*(water?.98:ice?.48:0)
      });
    }
    if(!air&&!earth)for(let i=0;i<16;i++){
      const a=i*Math.PI/8,d=r*(.77+.23*Math.sin(seed+5*a));
      const side=width*d*Math.cos(a),along=d*Math.sin(a);
      const X=x+c*side+s*along,Z=z+s*side-c*along;
      rim.push([X,ground(X,Z)+.024,Z]);
    }
    if(marks.length>=96){
      const spent=marks.findIndex(m=>!m.earth&&!m.fire&&m.t>.81);
      marks.splice(Math.max(0,spent),1);
    }
    marks.push({x,y,z,r,id,seed,rim,width,yaw,t:0,air,earth,fire,ice,water,end:air?1.32:fire?24:earth?11:ice?6:2.3});
  }
  function tick(dt){
    for(let i=marks.length-1;i>=0;i--){
      const m=marks[i];m.t+=dt;
      if(m.t>=m.end)marks.splice(i,1);
    }
  }
  function offset(x,z){
    let depth=0;
    for(const m of marks)if(m.earth){
      const d=Math.hypot(x-m.x,z-m.z)/m.r;
      depth+=rut(m,d);
    }
    return Math.max(-.24,Math.min(.105,depth));
  }
  return {stamp,marks,tick,offset,reset(){marks.length=0;}};
}

// Displaced soil collects at the rim. The height sampler used by grounded
// actors and the vertex texture both evaluate the same profile in metres.
function rut(m,d){
  if(d>=1.24)return 0;
  const rim=Math.max(0,1-Math.abs(d-.88)*3);
  return (.056*rim*rim-.117*Math.max(0,1-1.72*d*d)**2)*m.r*
    Math.min(1,m.t*7,(m.end-m.t)*.55);
}

// One local map for all simultaneous pressure fronts and old burns. Repaint
// from world positions so turning the camera never drags a mark along.
export function contactMap(){
  const size=160, pixels=new Uint8Array(size*size*4), centre=new Float32Array(3);
  const clear=new Uint8Array(pixels.length);
  for(let i=0;i<clear.length;i+=4)clear[i]=clear[i+1]=clear[i+2]=128;
  let last,previousCount=0,changing=true;
  function paint(marks,x,z,gusts=[]){
    const cx=Math.round(x),cz=Math.round(z);
    // A settled scorch needs no more transfers until it starts to fade.
    const current=marks.at(-1);
    const moving=gusts.length>0||marks.some(m=>m.t<(m.air?1.32:.82)||(m.fire&&m.end-m.t<6)||(m.earth&&m.end-m.t<2));
    if(!moving&&!changing&&last===current&&previousCount===marks.length&&
       cx===centre[0]&&cz===centre[1])return false;
    last=current;previousCount=marks.length;changing=moving;
    centre.set([cx,cz,Number(marks.length>0||gusts.length>0)]);
    pixels.set(clear);
    for(const m of marks){
      const pulse=Math.max(0,1-m.t/.81);
      if(!pulse&&!m.fire&&!m.earth&&!m.air)continue;
      const X=(m.x-cx)*4+size/2-.5,Z=(m.z-cz)*4+size/2-.5;
      const width=m.width||1,r=m.r*4,span=Math.ceil(r*(width+1.15));
      const heat=m.fire?Math.min(1,m.t*3,(m.end-m.t)/6):0;
      const c=Math.cos(m.yaw),s=Math.sin(m.yaw);
      for(let j=Math.max(0,Math.floor(Z-span));j<=Math.min(size-1,Z+span);j++)
        for(let i=Math.max(0,Math.floor(X-span));i<=Math.min(size-1,X+span);i++){
          const a=(i-X)/r,b=(j-Z)/r,k=(j*size+i)*4;
          const side=(a*c+b*s)/width,along=b*c-a*s,d=Math.sqrt(side*side+along*along);
          const front=(1-pulse)*1.65;
          const pressure=pulse*Math.max(0,1-Math.abs(d-front)*1.35)*m.r*92;
          pixels[k]=Math.max(1,Math.min(255,pixels[k]+Math.round(pressure*a)));
          pixels[k+1]=Math.max(1,Math.min(255,pixels[k+1]+Math.round(pressure*b)));
          if(m.earth)pixels[k+2]=Math.max(8,Math.min(181,pixels[k+2]+Math.round(500*rut(m,d))));
          if(m.air && d<1.8){
            const trail=(1-m.t/m.end)*(1-d/1.8)*74;
            const gust=m.t*16+d*3+m.seed;
            pixels[k]=Math.max(1,Math.min(255,pixels[k]+Math.round(trail*Math.cos(gust))));
            pixels[k+1]=Math.max(1,Math.min(255,pixels[k+1]+Math.round(trail*Math.sin(gust))));
          }
          if(heat)pixels[k+3]=Math.min(255,pixels[k+3]+heat*198*Math.max(0,1.12-d));
        }
    }
    // Accumulate every moving air front, including split lanes and held wind.
    for(const {x,z,r,turn,force} of gusts){
      const X=(x-cx)*4+size/2-.5,Z=(z-cz)*4+size/2-.5,R=r*4;
      for(let j=Math.max(0,Math.floor(Z-R));j<=Math.min(size-1,Z+R);j++)
        for(let i=Math.max(0,Math.floor(X-R));i<=Math.min(size-1,X+R);i++){
          const a=(i-X)/R,b=(j-Z)/R,k=(j*size+i)*4;
          const gain=Math.max(0,1-a*a-b*b)*force*285;
          pixels[k]=Math.max(1,Math.min(255,pixels[k]+Math.round(gain*(a*(1-turn)-b*turn))));
          pixels[k+1]=Math.max(1,Math.min(255,pixels[k+1]+Math.round(gain*(b*(1-turn)+a*turn))));
        }
    }
    return true;
  }
  return {paint,pixels,centre,size};
}
