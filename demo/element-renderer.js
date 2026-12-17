import {AIRBLADE,SKYBREAK,TEMPEST,CINDER,FLASH,CALDERA,FAULT,STONE,UPHEAVAL,columnHeight} from './elements.js';

const {sin,cos,PI}=Math;
const tau=2*PI;
const noise=i=>Math.abs(sin(i*127.31+23)*417.3)%1;
const ramp=t=>Math.max(0,Math.min(1,t));

// Stream solid fracture faces first, then feathered ribbons, embers and
// dust. No new programs, textures or GPU buffers on a release.
export function elementRenderer(gl,program){
  const shader=program(`
    layout(location=0) in vec3 pt;
    layout(location=1) in vec4 attr;
    uniform mat4 uVP;
    out vec3 wp; out vec4 data;
    void main(){wp=pt;data=attr;gl_Position=uVP*vec4(pt,1.);}
  `,`
    in vec3 wp; in vec4 data;
    uniform float clockTime,afterDark;
    out vec4 pixel;
    void main(){
      vec2 p=data.xy;
      float kind=data.z,a=data.w;
      vec3 c;
      if(kind<.5){
        vec3 n=normalize(cross(dFdx(wp),dFdy(wp)));
        vec2 uv=wp.xz+wp.y*vec2(.43,.78);
        float grain=vnoise(uv*44.);
        float strata=vnoise(vec2(uv.x*4.,wp.y*15.+uv.y*2.+grain*.5));
        c=mix(vec3(.022,.023,.027),vec3(.24,.183,.133),.64*strata+.36*grain);
        c*= (.38+.89*max(0.,dot(n,uSunDir))+.24*n.y)*(1.-.69*afterDark)*a;
        a=1.;
        c*=.77+.27*grain+.13*smoothstep(.67,.74,strata);
      }else if(kind<1.5){
        float edge=1.-abs(p.y);
        float wisp=vnoise(vec2(10.*p.x-clockTime*3.,p.y*6.));
        a*=pow(max(0.,sin(3.14159*p.x)),.55)*edge*(.12+.81*wisp+.42*pow(edge,12.));
        c=mix(vec3(.54,.85,.91),vec3(1.),edge);
      }else if(kind<2.5){
        vec2 uv=vec2(p.x,p.y-clockTime*3.)+wp.xz;
        uv.x+=.24*sin(uv.y*3.8+wp.z*2.)+.12*vnoise(wp.xz*5.);
        float f=vnoise(uv*3.)+.48*vnoise(uv*8.)+.21*vnoise(uv*17.);
        float y=p.y*.5+.5;
        float d=(1.-y)*1.37-abs(p.x+(f-.87)*y*.56)+.6*(f-.89);
        a*=smoothstep(.03,.41,d)*smoothstep(0.,.13,y)*(1.-smoothstep(.55,1.,y))*(1.-smoothstep(.58,1.,abs(p.x)));
        float heat=smoothstep(.26,1.1,d+.31*(f-.9)-.21*y);
        c=mix(vec3(1.,.07,.006),vec3(1.,.74,.12),heat);
        a*=.72+.28*heat;
        c+=vec3(.24,.23,.64)*smoothstep(.8,1.32,d);
      }else if(kind>6.5){
        // A broken mineral edge, darker damp centre and veins of heat.
        float grain=vnoise(wp.xz*18.);
        float crack=abs(vnoise(wp.xz*4.+grain*.19)-.48);
        float edge=smoothstep(.02,.58,p.x+.26*(grain-.5));
        a*=edge*(.55+.43*grain);
        if(kind<7.5)c=vec3(.014,.043,.052);
        else if(kind<8.5)c=mix(vec3(.13,.24,.31),vec3(.73,.91,1.),smoothstep(.25,.73,grain));
        else if(kind<9.5)c=mix(vec3(.019,.009,.006),vec3(1.,.15,.014),(1.-smoothstep(.0,.042,crack))*a);
        else c=mix(vec3(.17,.114,.075),vec3(.012,.009,.007),1.-smoothstep(.01,.11,crack));
      }else{
        float fade=max(0.,1.-dot(p,p));
        if(kind<3.5){c=vec3(1.,.67,.21);a*=fade;}
        else if(kind<4.5){c=vec3(.39,.29,.18)*(1.-.63*afterDark);a*=fade*fade*vnoise(wp.xz*7.+p*2.);}
        else if(kind<5.5){c=vec3(.91,1.,1.);a*=fade*fade;}
        else {c=vec3(1.,.31,.04);a*=fade*fade*fade;}
      }
      pixel=vec4(c,clamp(a,0.,1.));
    }
  `);
  const vao=gl.createVertexArray(),buffer=gl.createBuffer(),data=new Float32Array(7*49152);
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,data.byteLength,gl.DYNAMIC_DRAW);
  for(let i=0;i<2;i++){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,3+i,gl.FLOAT,false,28,12*i);
  }
  gl.bindVertexArray(null);
  let n=0,basis;
  function vertex(p,u,v,k,a){
    data[n++]=p[0];data[n++]=p[1];data[n++]=p[2];
    data[n++]=u;data[n++]=v;data[n++]=k;data[n++]=a;
  }
  function flush(){
    if(!n)return;
    gl.bufferSubData(gl.ARRAY_BUFFER,0,data,0,n);
    gl.drawArrays(gl.TRIANGLES,0,n/7);n=0;
  }
  function quad(a,b,c,d,k,alpha,u=-1,v=1){
    if(n+42>data.length)flush();
    vertex(a,u,-1,k,alpha);vertex(b,u,1,k,alpha);vertex(c,v,-1,k,alpha);
    vertex(c,v,-1,k,alpha);vertex(b,u,1,k,alpha);vertex(d,v,1,k,alpha);
  }
  function sprite(x,y,z,w,h,k,a){
    const {r,u}=basis;
    const corner=(i,j)=>[x+r[0]*i+u[0]*j,y+r[1]*i+u[1]*j,z+r[2]*i+u[2]*j];
    quad(corner(-w,-h),corner(-w,h),corner(w,-h),corner(w,h),k,a);
  }
  function ribbon(path,width,alpha,steps=44){
    let l,r;
    for(let i=0;i<=steps;i++){
      const t=i/steps,p=path(t),w=width*(.14+.86*sin(t*PI));
      // Orient the strip across the projected tangent, including vertical updrafts.
      const next=path(t+.001),d=next.map((v,j)=>v-p[j]);
      const dot=v=>v[0]*d[0]+v[1]*d[1]+v[2]*d[2];
      const x=dot(basis.r),y=dot(basis.u),scale=w/Math.max(.00001,Math.hypot(x,y));
      const offset=basis.u.map((u,j)=>(x*u-y*basis.r[j])*scale);
      const a=p.map((v,j)=>v-offset[j]),b=p.map((v,j)=>v+offset[j]);
      if(i)quad(l,r,a,b,1,alpha,(i-1)/steps,t);
      l=a;r=b;
    }
  }
  function rock(x,y,z,w,h,seed){
    if(h<.01)return;
    const ring=(i,top)=>{
      const a=tau*(i%6)/6+seed,r=w*(.81+.4*noise(seed+i%6))*(top?.63+.22*noise(seed):1);
      return [x+r*cos(a)+top*w*.67*sin(seed),y+(top?h*(.66+.41*noise(seed+5+i%6)):-w*.3),z+r*sin(a)];
    };
    const cap=[x,y+h*.95,z];
    for(let i=0;i<6;i++){
      const a=ring(i,1),b=ring(i+1,1);
      quad(ring(i,0),a,ring(i+1,0),b,0,.85+.26*noise(seed+i));
      quad(a,b,cap,cap,0,1.18);
    }
  }
  function fire(x,y,z,r,h,t,a){
    sprite(x,y+h*.46,z,r*1.65,h,6,.28*a);
    for(let i=0;i<5;i++){
      const lift=h*(.69+.26*sin(t*12+i*5));
      sprite(x+.47*r*sin(i*4+t),y+.8*lift,z+.42*r*cos(i*4+t),r*.85,lift,2,a);
    }
    for(let i=0;i<12;i++){
      const u=(noise(i)+t*1.3)%1;
      sprite(x+r*cos(i*4+u*2),y+h*u*1.96,z+r*sin(i*4+u*2),.014,.045,3,(1-u)*a);
    }
  }
  function disturbance(m){
    const {t,x,y,z,seed,r,rim}=m;
    if(rim.length){
      const centre=[x,y+.028,z],opacity=(m.water?.49:.89)*ramp((m.end-t)*.84);
      const kind=m.water?7:m.ice?8:m.fire?9:10;
      for(let i=0;i<rim.length;i++){
        if(n+21>data.length)flush();
        vertex(centre,1,0,kind,opacity);
        vertex(rim[i],0,0,kind,opacity);
        vertex(rim[(i+1)%rim.length],0,0,kind,opacity);
      }
    }
    if(t>.74)return;
    for(let j=0;j<11;j++){
      const phase=seed+j*2.4,spread=noise(phase),u=t*(1.35+.66*spread);
      if(u>=1)continue;
      const a=phase+(m.air?u*1.94:.16*u),d=r*(.23+u*(.89+spread));
      const X=x+cos(a)*d,Z=z+sin(a)*d;
      const Y=y+.055+u*(1-u)*r*(m.air?2.8:m.fire?4:1.27);
      const w=(.09+.37*u)*r;
      if(m.fire){
        sprite(X,Y,Z,.016,.059,3,1-u);
        if(j%3===0)sprite(X,Y+.18,Z,w,w*1.44,4,.53*(1-u));
      }else if(m.ice||m.water){
        sprite(X,Y,Z,w,w*.53,5,(m.ice?.53:.24)*(1-u));
      }else{
        sprite(X,Y,Z,w,w*.72,4,.82*(1-u));
        if(m.air)sprite(X,Y+.14,Z,.02,.035,5,.64*(1-u));
      }
    }
  }
  function field(f,solid,floor){
    const {id,t,x,z,dx,dz}=f,fade=ramp((f.end-t)*3);
    const point=(u,v,h)=>{const X=x+dx*u-dz*v,Z=z+dz*u+dx*v;return [X,floor(X,Z)+h,Z];};
    if(id===FAULT||id===UPHEAVAL||id===STONE){
      const sites=f.sites;
      if(id===STONE){
        const slam=ramp((t-.47)*6);
        for(let i=-4;i<=4;i++){
          const p=point(1.27-.054*i*i,i*(.27+.27*slam),0);
          if(solid)rock(...p,.4,(1.13-.13*Math.abs(i)+.36*slam+.35*sin(i*4))*fade*ramp(t*9),i+5);
          else sprite(p[0],p[1]+.25,p[2],.64,.64,4,.82*fade);
        }
      }
      sites.forEach((b,i)=>{
        const h=columnHeight(f,b),u=t-b.start;
        if(u<0||h<=0)return;
        if(solid)rock(b.x,b.y,b.z,id===FAULT?.48:.57,h,i*4);
        for(let j=0;j<9&&u<.82;j++){
          const a=j*2.4+i,r=.25+u*(.65+noise(j)),X=b.x+r*cos(a),Z=b.z+r*sin(a);
          if(solid)rock(X,b.y+u*(2.4+noise(i+j)*2-6*u),Z,.07,.14*ramp(4-5*u),i+j);
          else sprite(X,b.y+.16+u*.6,Z,.32+u,.46+u,4,.65*ramp(1-1.25*u));
        }
      });
    }else if(!solid && id===FLASH){
      for(let i=0;i<34;i++){
        const a=tau*i/34,r=(1.45+6.3*t)*f.boost+.16*sin(5*a+7*t);
        fire(...point(r*cos(a),r*sin(a),0),.52+.4*t,1.04+.51*noise(i)-.54*t,t+i,fade);
      }
    }else if(!solid && (id===CINDER||id===CALDERA)){
      f.sites.forEach((b,i)=>{
        const u=t-b.start;
        if(u<0)return;
        const scale=ramp(u*10)*ramp(((id===CINDER?.59:1)-u)*2.8)*fade;
        if(scale<=0)return;
        if(id===CALDERA)fire(b.x,b.y,b.z,.95,b.size*2.3*scale,u+i,scale);
        else for(let j=-2;j<=2;j++)
          fire(...point(1.85+i*.57,.58*j,0),.63,b.size*scale*(1.08+.52*noise(i+j*31)-.14*Math.abs(j)),u+j+i,scale);
      });
    }else if(!solid && id<=TEMPEST){
      // Sample support once per arc rather than for every strand.
      const distance=id===TEMPEST?0:id===AIRBLADE?12*t+1.56:1+4*t;
      const y=floor(x+dx*distance,z+dz*distance);
      for(let i=0;i<11;i++){
        const path=q=>{
          const a=t*(5+noise(i)*1.6)+i*2.4+q*(3.6+noise(i)*1.7);
          let u,v,h;
          if(id===TEMPEST){
            h=.08+i*.115+q*.94+.32*sin(a*1.6+t*3);
            const r=1.18+h*.39+.31*sin(q*7+t*6+i);
            u=r*cos(a);v=r*sin(a);
          }else if(id===SKYBREAK){
            u=1.85+t*4+sin(q*PI)*.74;
            v=(i-5)*(.16+q*.23)+.29*cos(a);
            h=.09+(t*4.3+.2)*q*q+.31*q*sin(a);
          }else{
            const sweep=(q-.5)*2.68;
            u=t*12+2.1*cos(sweep)-.23+.12*sin(a);
            v=2.9*sin(sweep);h=1.16+.59*sin(sweep)+.066*(i-5)+.16*cos(a);
          }
          return [x+dx*u-dz*v,y+h,z+dz*u+dx*v];
        };
        ribbon(path,i%3?.035:.19,fade*(i%3?.61:.36));
        for(let j=0;j<13;j++){
          const [X,Y,Z]=path((noise(j+34*i)+t)%1);
          sprite(X,Y+.21*sin(j),Z,.029,.034,5,fade*.85);
        }
      }
    }
  }
  function gather(s,time,solid){
    const a=s.pose*ramp(1-6*s.fall);
    if(!a||s.power<6||!s.source)return;
    const [X,Y,Z]=s.aim;
    if(!solid&&(s.power===CALDERA||s.power===UPHEAVAL)){
      for(let i=0;i<18;i++)sprite(X+1.28*cos(i*tau/18),Y+.15,Z+1.28*sin(i*tau/18),.062,.1,s.power===CALDERA?3:5,a*.76);
    }
    const [x,y,z]=s.source;
    if(s.power>=FAULT){
      if(solid)for(let j=0;j<8;j++){
        const u=time*3+j*tau/8;
        rock(x+.34*cos(u),y+.19*sin(u*2),z+.34*sin(u),.086*a,.182*a,j+time);
      }
    }else if(!solid&&s.power>=CINDER)fire(x,y-.24,z,.44*a,.81*a,time,a);
    else if(!solid)for(let i=0;i<5;i++)ribbon(q=>{
      const u=q*tau+time*6+i*1.4,r=.16+.32*q;
      return [x+r*cos(u),y+.19*sin(u+i)+.26*q-.13,z+r*sin(u)];
    },.037,a*.72,24);
  }
  function draw(VP,b,t,active,s,floor,night,sun,marks){
    basis=b;
    gl.useProgram(shader);gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.uniformMatrix4fv(shader.u('uVP'),false,VP);
    gl.uniform1f(shader.u('clockTime'),t);gl.uniform1f(shader.u('afterDark'),night);
    gl.uniform3fv(shader.u('uSunDir'),sun);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
    for(const solid of [true,false]){
      gl.depthMask(solid);
      if(!solid)for(const m of marks)disturbance(m);
      gather(s,t,solid);
      for(const f of active)field(f,solid,floor);
      flush();
    }
    gl.bindVertexArray(null);
  }
  return {draw};
}
