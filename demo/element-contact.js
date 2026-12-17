// Sample one irregular patch per impact into the existing Boxel soil fields.
// The marks hold only short-lived rendering data. Moisture and wear persist
// independently of the spell or the equipped slot.
import {AIRBLADE,CINDER,FAULT} from './elements.js';
export function elementContacts(soil,ground){
  const marks=[],gust=new Float32Array(4);
  function stamp(x,z,id,strength,yaw=0){
    const water=id<3,ice=id>=3&&id<AIRBLADE,earth=id>=FAULT;
    const fire=id>=CINDER&&!earth,air=!water&&!ice&&!earth&&!fire;
    const r=Math.min(1.95,Math.sqrt(strength)*(water?1.24:ice?.76:earth?1.13:.91));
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
    for(let i=0;i<count;i++){
      const u=Math.sqrt(i/count),a=seed+i*2.4;
      const side=r*width*u*Math.cos(a),along=r*u*Math.sin(a);
      const load=(1-.67*u)*Math.min(1,strength+.3);
      soil(x+c*side+s*along,z+s*side-c*along,{
        wear:load*(earth?.82:fire?.53:air?.085:.23),
        moisture:load*(water?.98:ice?.48:0)
      });
    }
    if(!air)for(let i=0;i<16;i++){
      const a=i*Math.PI/8,d=r*(.77+.23*Math.sin(seed+5*a));
      const side=width*d*Math.cos(a),along=d*Math.sin(a);
      const X=x+c*side+s*along,Z=z+s*side-c*along;
      rim.push([X,ground(X,Z)+.024,Z]);
    }
    if(marks.length>=48)marks.shift();
    marks.push({x,y,z,r,id,seed,rim,t:0,air,earth,fire,ice,water,end:air?.76:fire?4.2:2.3});
  }
  function tick(dt){
    gust.fill(0);
    for(let i=marks.length-1;i>=0;i--){
      const m=marks[i];m.t+=dt;
      if(m.t>=m.end){marks.splice(i,1);continue;}
      const force=m.r*Math.max(0,1-m.t/.51);
      if(force>gust[3])gust.set([m.x,m.z,0,force]);
    }
  }
  return {stamp,marks,tick,gust,reset(){marks.length=0;gust.fill(0);}};
}
