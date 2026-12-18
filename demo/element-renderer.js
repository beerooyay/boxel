import {flameSurface} from './fire-current.js';
import {rules} from './power-rules.js';
import {settledStone,LANCE,KILN,WHEEL,BASTION,SKIP,PATH,CINDER,FLASH,CALDERA,FAULT,STONE,UPHEAVAL,columnHeight} from './elements.js';

const {sin,cos,PI}=Math;
const tau=2*PI;
const noise=i=>Math.abs(sin(i*127.31+23)*417.3)%1;
const ramp=t=>Math.max(0,Math.min(1,t));

// Translucent leaves, embers and dust follow the opaque boulder pass.
export function elementRenderer(gl,program,wind,windAt){
  const shader=program(`
    layout(location=0) in vec3 pt;
    layout(location=1) in vec4 attr;
    uniform mat4 uVP;
    out vec3 wp; out vec4 data;
    uniform vec4 uFlame;
    uniform vec3 uBurn; // opacity, vertical scale, heading
    uniform vec3 uTrail;
    uniform vec3 uCurl;
    out vec3 local;
    void main(){
      wp=pt;data=attr;local=vec3(0.);
      if(uFlame.w>0.){
        local=pt;
        float c=cos(uBurn.z),s=sin(uBurn.z);
        wp=uFlame.xyz+vec3((pt.x*c-pt.z*s)*uFlame.w,pt.y*uBurn.y,(pt.x*s+pt.z*c)*uFlame.w);
        float rise=smoothstep(-.43,1.,pt.y);
        wp+=uTrail*rise;
        // The outer lip remembers the previous turn. Bow the sheet across
        // the direction of aim, keeping one mesh through the whole cast.
        if(uCurl.z>0.){
          float roll=4.25*uCurl.z-4.9*pt.y+.46*sin(2.3*uCurl.z-3.*pt.y);
          float wave=(.11+.11*rise)*sin(roll)+.041*sin(roll*1.57+pt.x*2.);
          vec2 curl=vec2(c,s)*wave+vec2(-s,c)*(.095*cos(roll));
          wp.xz+=uCurl.xy*rise*rise+uFlame.w*curl;
          wp.y+=uBurn.y*(.12*cos(roll*.72)*pt.x+.05*sin(roll*.69));
        }
        data=vec4(0.,0.,13.,uBurn.x);
      }
      gl_Position=uVP*vec4(wp,1.);
    }
  `,`
    in vec3 local,wp; in vec4 data;
    uniform float clockTime,afterDark;
    out vec4 pixel;
    vec3 radiance(float heat){
      vec3 c=mix(vec3(.48,.017,.002),vec3(3.4,.29,.008),smoothstep(.04,.43,heat));
      c=mix(c,vec3(6.5,1.8,.064),smoothstep(.38,.77,heat));
      return tonemap(mix(c,vec3(8.,5.1,1.3),smoothstep(.72,1.05,heat)));
    }
    void main(){
      vec2 p=data.xy;
      float kind=data.z,a=data.w;
      vec3 c;
      if(kind>13.5){
        // Same local meadow pigment, sunlight and cloud/tree shadows as
        // the standing grass. Thin fragments transmit light on the turn.
        vec3 V=normalize(uCam-wp);
        float sun=directLight(wp);
        float back=max(0.,dot(-V,uSunDir));
        if(kind<15.5){
          vec3 N=normalize(cross(dFdx(wp),dFdy(wp)));
          vec3 base=meadowStand(wp.xz).rgb;
          if(kind<14.5)base=mix(base,vec3(.43,.135,.031),.54);
          float lit=abs(dot(N,uSunDir));
          float rib=1.-smoothstep(.0,.17,abs(p.y));
          c=tonemap(base*(.84+.16*rib)*(ambient(N)+sun*uSunCol*(.22+.57*lit+.51*back)));
          a*=kind<14.5?.88:.74;
        }else{
          vec3 sky=ambient(vec3(0.,1.,0.));
          if(kind<16.5 || kind>17.5){
            // Rip the edges of each drifting patch apart in two dimensions.
            // The large eddies follow the patch, the fine breakup slips through it.
            vec2 q=p*2.4+wp.xz*1.57;
            vec2 curl=vec2(vnoise(q),vnoise(q.yx+5.4))-.5;
            vec2 eddy=p+.48*curl;
            float edge=max(0.,1.-dot(eddy,eddy))*(1.-smoothstep(.52,1.,dot(p,p)));
            float grain=vnoise(q*2.9+1.9*curl-vec2(.6,.8)*clockTime);
            float density=edge*edge*smoothstep(.20,.81,.58*grain+.42*curl.x+.21);
            if(kind<16.5){
              c=tonemap(vec3(.32,.26,.19)*(sky+sun*uSunCol*(.38+.6*back)));
              a*=density;
            }else{
              c=tonemap(vec3(.39,.56,.65)*sky+sun*uSunCol*(.055+.21*back*back));
              a*=density;
            }
          }else{
            float edge=max(0.,1.-dot(p,p));
            vec3 right=normalize(vec3(V.z,0.,-V.x)+vec3(.00001,0.,0.));
            vec3 normal=normalize(V+.55*(right*p.x+cross(V,right)*p.y));
            float glint=pow(max(0.,dot(reflect(-V,normal),uSunDir)),12.);
            c=tonemap(.92*sky+sun*uSunCol*(.11+.31*back*back+.7*glint));
            a*=edge*edge;
          }
        }
      }else if(kind<2.5){
        // Advect the density through two scales of curling flow. Keep the
        // luminous core anchored while the cool edges peel off and disappear.
        float y=p.y*.5+.5;
        vec2 q=vec2(p.x*1.35,y*2.4)+wp.xz*.39;
        q.y-=clockTime*2.5;
        vec2 curl=vec2(vnoise(q*1.87+clockTime*.51),vnoise(q.yx*2.17-clockTime*.39))-.5;
        q+=curl*vec2(.57,.73);
        float fuel=.58*vnoise(q*2.9)+.29*vnoise(q*6.7)+.13*vnoise(q*14.6);
        float core=abs(p.x+(.15+.74*y)*curl.x+.16*sin(q.y*3.)*y);
        float heat=clamp(.92-.97*y-.94*core+(fuel-.47)*1.36,0.,1.);
        a*=smoothstep(.04,.35,heat)*smoothstep(.0,.21,y)*(1.-smoothstep(.69,.99,y))*(1.-smoothstep(.55,1.,abs(p.x)));
        c=radiance(heat);
        a*=.42+.45*heat;
      }else if(kind>12.5){
        // Domain-warp in material space so the hot filaments ride the
        // volume through a turn instead of rotating with the camera.
        vec3 q=local*vec3(4.4,1.92,4.4);
        q.y-=clockTime*2.81;
        float eddy=vnoise(q.xy+q.z*.46)+vnoise(q.zy-q.x*.47)-1.;
        vec2 flow=vec2(q.x+.61*q.z,q.y)+vec2(.89,-.3)*eddy;
        float fuel=.55*vnoise(flow*2.1)+.3*vnoise(flow*4.7+q.z)+.15*vnoise(flow*10.);
        // Thin hot filaments race up the folded edges and cool to red.
        float filament=1.-smoothstep(.01,.105,abs(fuel+.16*eddy-.54));
        float hot=.61-.79*length(local.xz)-.42*local.y+1.39*(fuel-.5)+eddy*.31+.29*filament;
        hot-=.56*(1.-smoothstep(-.57,-.12,local.y));
        a*=smoothstep(-.09,.4,hot)*(.5+.41*smoothstep(.27,.73,hot));
        c=radiance(hot);
      }else if(kind>10.5){
        vec2 q=p*1.57+wp.xz*1.1-vec2(.23,.67)*clockTime;
        float roll=vnoise(q*1.82+vnoise(q.yx*2.1-clockTime*.46));
        float grain=.57*roll+.29*vnoise(q*5.4+roll)+.14*vnoise(q*11.+roll);
        float edge=1.-dot(p,p);
        a*=max(0.,edge)*smoothstep(.08,.73,grain+.33*edge-.21);
        vec3 up=vec3(0.,1.,0.);
        float back=max(0.,dot(normalize(wp-uCam),uSunDir));
        vec3 light=tonemap(1.35*ambient(up)+directLight(wp)*uSunCol*(.22+.42*back));
        c=kind<11.5?mix(vec3(.065,.05,.047),vec3(.33,.29,.26),grain):
          light*(.62+.43*grain+.13*p.y);
      }else if(kind>6.5){
        // A broken mineral edge, darker damp centre and veins of heat.
        float grain=vnoise(wp.xz*18.);
        float crack=abs(vnoise(wp.xz*4.+grain*.19)-.48);
        float edge=smoothstep(.02,.58,p.x+.26*(grain-.5));
        a*=edge*(.55+.43*grain);
        if(kind<7.5)c=vec3(.014,.043,.052);
        else if(kind<8.5)c=mix(vec3(.13,.24,.31),vec3(.73,.91,1.),smoothstep(.25,.73,grain));
        else if(kind<9.5)c=mix(vec3(.019,.009,.006),vec3(1.,.15,.014),(1.-smoothstep(.0,.042,crack))*a*p.y);
        else c=mix(vec3(.17,.114,.075),vec3(.012,.009,.007),1.-smoothstep(.01,.11,crack));
      }else{
        float fade=max(0.,1.-dot(p,p));
        if(kind<3.5){c=vec3(1.,.67,.21);a*=fade;}
        else if(kind<4.5){c=vec3(.52,.41,.27)*(1.-.63*afterDark);a*=fade*fade*vnoise(wp.xz*7.+p*2.);}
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
  const buildFlame=flameSurface();
  const volume=gl.createVertexArray(),fuel=gl.createBuffer(),triangles=gl.createBuffer();
  gl.bindVertexArray(volume);
  gl.bindBuffer(gl.ARRAY_BUFFER,fuel);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,triangles);
  gl.bindVertexArray(null);
  // Build one deforming mesh per visible frame, even across overlapping
  // casts. Individual fires orient it to different heights and headings.
  let flameCount,flameClock;
  function flame(x,y,z,r,h,opacity,yaw,flow,age=0){
    gl.bindVertexArray(volume);
    if(!flameCount){
      const mesh=buildFlame(flameClock);
      gl.bindBuffer(gl.ARRAY_BUFFER,fuel);
      gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STREAM_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STREAM_DRAW);
      flameCount=mesh.indices.length;
    }
    gl.uniform4f(shader.u('uFlame'),x,y,z,r);
    gl.uniform3f(shader.u('uBurn'),opacity,h,yaw);
    const drift=h*(.13+.29*windAt(x,z));
    gl.uniform3f(shader.u('uTrail'),(flow?.lagX??0)+drift*wind[0],flow?.lagY??0,(flow?.lagZ??0)+drift*wind[1]);
    gl.uniform3f(shader.u('uCurl'),.82*(flow?.curlX??0),.82*(flow?.curlZ??0),age);
    gl.drawElements(gl.TRIANGLES,flameCount,gl.UNSIGNED_SHORT,0);
    gl.uniform4f(shader.u('uFlame'),0,0,0,0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  }
  let n=0,basis,fan=1,waterAt,bedAt;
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
  function sprite(x,y,z,w,h,k,a,shear=0){
    const {r,u}=basis;
    const corner=(i,j)=>[x+r[0]*i+u[0]*j,y+r[1]*i+u[1]*j,z+r[2]*i+u[2]*j];
    quad(corner(-w,-h),corner(shear-w,h),corner(w,-h),corner(shear+w,h),k,a);
  }
  function debris(m){
    const u=m.age/m.life,fade=ramp(u*10)*ramp((1-u)*3);
    const {x,y,z,radius:w,spinAngle:a}=m;
    if(m.light){
      // Mists and dust expand as they disperse. Only individual droplets
      // get a short velocity streak, even in the strongest vortex.
      const spray=m.kind==='spindrift',size=w*(.77+.68*u);
      sprite(x,y,z,size,size*(.86+.16*sin(a)),spray?18:16,
        fade*(spray?.24:.26),.32*size*cos(a));
      return;
    }
    if(m.drop){
      const {r,u:v}=basis;
      const dx=m.vx*r[0]+m.vy*r[1]+m.vz*r[2],dy=m.vx*v[0]+m.vy*v[1]+m.vz*v[2];
      const k=1/Math.max(.001,Math.hypot(dx,dy)),h=w*(1+Math.min(.64,.11/k));
      const corner=(s,t)=>{
        const i=(s*w*dy+t*h*dx)*k,j=(t*h*dy-s*w*dx)*k;
        return [x+i*r[0]+j*v[0],y+i*r[1]+j*v[1],z+i*r[2]+j*v[2]];
      };
      quad(corner(-1,-1),corner(-1,1),corner(1,-1),corner(1,1),17,fade*.56);
      return;
    }
    const blade=m.kind==='blade',b=m.flutter+.53*a;
    const dx=cos(a)*cos(b),dy=sin(a),dz=cos(a)*sin(b);
    const width=w*(blade?.133:.38),fold=.16*w;
    // Two tapered halves share a curled midrib.
    const tip=[x+w*dx,y+w*dy,z+w*dz],base=[x-w*dx,y-w*dy,z-w*dz];
    const rib=[x-fold*sin(a)*cos(b),y+fold*cos(a),z-fold*sin(a)*sin(b)];
    if(n+42>data.length)flush();
    for(let sign=-1;sign<=1;sign+=2){
      const side=[x-sign*width*sin(b),y,z+sign*width*cos(b)],kind=blade?15:14;
      vertex(base,-1,0,kind,fade);vertex(side,0,sign,kind,fade);vertex(rib,0,0,kind,fade);
      vertex(rib,0,0,kind,fade);vertex(side,0,sign,kind,fade);vertex(tip,1,0,kind,fade);
    }
  }
  let transforms,waterLine,stoneCount;
  function rock(x,y,z,w,h,seed,spin=0,morph=0){
    if(h<.01 || w<.005 || stoneCount*12>=transforms.length)return;
    // The valley meshes have a flattened toe at -0.32 and a shoulder
    // near +0.75. Bury the toe and keep the crown at the collision height.
    const phase=noise(seed+17),yaw=seed+spin;
    const tilt=Math.min(.12,h/w*.083);
    let k=stoneCount++*12;
    transforms[k++]=x;transforms[k++]=y+.19*h;transforms[k++]=z;transforms[k++]=yaw;
    transforms[k++]=w*(1.04+.22*noise(seed+7));
    transforms[k++]=h*1.09;
    transforms[k++]=w*(.94+.22*noise(seed+4));
    transforms[k++]=phase<.5?.46*phase:.8+.4*(phase-.5);
    transforms[k++]=tilt*sin(yaw*2);transforms[k++]=tilt*cos(yaw);
    transforms[k++]=morph;transforms[k]=waterLine(x,z);
  }
  function stones(out,active,s,floor,level){
    transforms=out;waterLine=level;stoneCount=0;
    if(s.free && !s.fall && s.source && s.power===SKIP)bending(s,true);
    for(const f of active)if(rules[f.id].element==='earth')field(f,true,floor);
    return stoneCount;
  }
  function fire(x,y,z,r,h,t,a){
    if(a<.006)return;
    if(waterAt(x,z)>bedAt(x,z)){
      // The foot of a flame flashes into vapor at the waterline.
      h*=.28;a*=.36;
    }
    // The same travelling gusts as the grass and smoke lean the flame
    // tips. Keep their roots in place even when the camera turns.
    const gust=.13+.29*windAt(x,z),seed=x*3.41+z*2.36;
    const shear=gust*(wind[0]*basis.r[0]+wind[1]*basis.r[2]);
    h*=fan*(.95+.19*sin(seed+4.3*t)+.12*sin(seed*2.3-7*t));
    if(h>.54 && a>.45 && r>.42)
      flame(x,y+.48*h,z,r,h,.67*ramp((a-.45)*2.6)*ramp((h-.54)*3),x*4.65+z*3.1);
    sprite(x,y+h*.46,z,r*1.65,h,6,.23*a,shear*h);
    for(let i=0;i<3;i++){
      const phase=seed+i*4.17;
      const lift=h*(.68+.21*sin(t*9+phase)+.12*sin(14*t+z));
      const lean=lift*(1.64*shear+.23*sin(phase+t*5));
      sprite(x+.46*r*sin(phase+t),y+.82*lift,z+.42*r*cos(phase+t),r*.73,lift,2,a*.87,lean);
    }
    for(let i=0;i<6;i++){
      const angle=i*2.4+seed,rate=.87+.85*noise(i);
      const u=(noise(i+4)+t*rate+10)%1;
      const spread=r*(.48+.82*u), drift=gust*h*u*u*2.6;
      sprite(x+spread*cos(angle+u)+wind[0]*drift,y+h*u*(2.47-.52*u),
        z+spread*sin(angle+u)+wind[1]*drift,.012,.026+.019*noise(i),3,(1-u)*a,.058*shear);
    }
  }
  function disturbance(m){
    const {t,x,y,z,seed,r,rim}=m;
    if(rim.length&&(!m.fire||t<2)){
      const centre=[x,y+.028,z],opacity=(m.water?.49:.89)*ramp((m.end-t)*.84)*(m.fire?ramp(2-t):1);
      const kind=m.water?7:m.ice?8:m.fire?9:10;
      for(let i=0;i<rim.length;i++){
        if(n+21>data.length)flush();
        vertex(centre,1,ramp(1-t/2),kind,opacity);
        vertex(rim[i],0,0,kind,opacity);
        vertex(rim[(i+1)%rim.length],0,0,kind,opacity);
      }
    }
    // Air already has a moving wake. A puff at every successive ground
    // contact joined the entire flight path into a solid stripe.
    if(t>.74 || m.air)return;
    for(let j=0;j<11;j++){
      const phase=seed+j*2.4,spread=noise(phase),u=t*(1.35+.66*spread);
      if(u>=1)continue;
      const a=phase+.16*u,d=r*(.23+u*(.89+spread));
      const X=x+cos(a)*d,Z=z+sin(a)*d;
      const Y=y+.055+u*(1-u)*r*(m.fire?4:1.27);
      const w=(.09+.37*u)*r;
      if(m.fire){
        sprite(X,Y,Z,.016,.059,3,1-u);
        if(j%3===0)sprite(X,Y+.18,Z,w,w*1.44,4,.53*(1-u));
      }else if(m.ice||m.water){
        sprite(X,Y,Z,w,w*.53,5,(m.ice?.53:.24)*(1-u));
      }else{
        sprite(X,Y,Z,w,w*.72,4,.82*(1-u));
      }
    }
  }
  function wisp(p){
    const u=p.age/p.life,fade=ramp(8*u)*ramp(1.43-1.43*u);
    const r=p.size*(.52+u*1.5+.18*p.steam);
    const smoke=p.kind==='smoke'&&p.steam<.24;
    const opacity=p.kind==='evaporation'?.155:smoke?.27:.21;
    sprite(p.x,p.y,p.z,r,r*(1+.44*p.warm+(p.kind==='steam'?.72:0)),smoke?11:12,opacity*fade*(.81+.41*p.steam));
  }
  function form(id,[x,y,z],r,t,solid,opacity,flow,landed=0){
    if(r<=.01||opacity<=0)return;
    if(id===SKIP){
      if(!solid)return;
      const mass=flow.travel?settledStone(flow):null;
      const settle=mass?.settle??0;
      const squeeze=(1-settle)*(.091*sin(t*4.2)+.04*sin(t*7.7));
      const morph=(1-settle)*(.084*sin(3.2*t)+.038*sin(5.15*t));
      const width=mass?.width??.59*r,height=mass?.height??.79*r;
      const spin=mass?mass.spin:t*.86;
      rock(x,mass?.y??(y-.26*r),z,width*(1+squeeze),height/(1+squeeze)**2,2.4,spin,morph);
    }else if(!solid && id===LANCE){
      const heat=r*(1+.18*landed);
      if(landed<1){
        sprite(x,y+.08*r,z,r,r,6,.31*opacity*(1-landed));
        const yaw=flow.yaw??Math.atan2(flow.dx,-flow.dz);
        flame(x,y,z,r,1.06*r,opacity*(1-landed),yaw,flow,t);
      }
      if(landed>0)fire(x,y,z,.72*heat,.94*heat,t,opacity*landed);
      for(let j=0;j<7;j++){
        const a=t*3.3+j*2.4,w=(.33+.35*landed)*heat;
        const X=x+w*cos(a),Z=z+w*sin(a);
        if(landed>0)fire(X,y,Z,.34*heat,(.39+.28*noise(j))*heat,t+j,opacity*.76*landed);
        if(landed<1){
          const u=(noise(j)+t*.81)%1;
          const glow=opacity*(1-landed);
          const tail=u*u;
          const dragX=tail*(flow.lagX+.82*flow.curlX),dragZ=tail*(flow.lagZ+.82*flow.curlZ);
          sprite(X+dragX,y+u*.87*r,Z+dragZ,.12*r,.32*r,2,.55*glow*(1-u));
          sprite(x+cos(a)*(.36+.31*u)*r+dragX,y+u*r*1.25,
            z+sin(a)*r*.47+dragZ,.013,.034,3,(1-u)*glow);
        }
      }
    }
  }
  function field(f,solid,floor){
    fan=f.fanned?1.35:1;
    const {id,t,x,z,dx,dz}=f,fade=ramp((f.end-t)*3);
    const point=(u,v,h)=>{const X=x+dx*u-dz*v,Z=z+dz*u+dx*v;return [X,floor(X,Z)+h,Z];};
    if(f.free){
      const landed=ramp((t-f.travel)*3);
      form(id,f.centre||f.from,f.scale*fade,f.phase+t,solid,fade,f,landed);
      return;
    }
    if(id===SKIP){
      const hop=Math.min(3,t/.39),u=hop%1;
      const [X,Y,Z]=point(4*hop,0,0);
      if(solid)rock(X,Y+u*(1-u)*(6-hop),Z,.47,.74*fade,4.2,t*4);
      else sprite(X,Y+.18,Z,.67,.32,4,fade*(1-.88*sin(PI*u)));
    }else if(id===FAULT||id===UPHEAVAL||id===STONE||id===BASTION||id===PATH){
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
        if(solid)rock(b.x,b.y,b.z,id===PATH?.91:id===FAULT?.48:.62,h,i*4);
        for(let j=0;j<(solid?2:5)&&u<.82;j++){
          const a=j*2.4+i,r=.25+u*(.65+noise(j)),X=b.x+r*cos(a),Z=b.z+r*sin(a);
          if(solid)rock(X,b.y+u*(2.4+noise(i+j)*2-6*u),Z,.07,.14*ramp(4-5*u),i+j);
          else sprite(X,b.y+.16+u*.6,Z,.32+u,.46+u,4,.65*ramp(1-1.25*u));
        }
      });
    }else if(!solid && (id===LANCE||id===KILN||id===WHEEL)){
      f.sites.forEach((b,i)=>{
        const age=t-b.start;
        if(age<=0)return;
        const flare=id===KILN?.56+.41*cos(age*5.61):ramp(1-age/(id===LANCE?.27:.54));
        if(flare<=0)return;
        const power=flare*fade*ramp(age*16);
        fire(b.x,b.y,b.z,id===LANCE?.37:.68,(id===WHEEL?1.75:1.05)*power,t+i,power);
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
    }
  }
  function bending(s,solid){
    if(s.free && !s.fall && s.source && s.power>=6)
      form(s.power,s.source,s.scale*s.pose,s.age,solid,s.pose,s);
  }
  function draw(VP,b,t,active,s,floor,night,marks,wisps,level,bed,motes){
    flameCount=0;flameClock=t;
    waterAt=level;bedAt=bed;
    basis=b;
    gl.useProgram(shader);gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.uniformMatrix4fv(shader.u('uVP'),false,VP);
    gl.uniform1f(shader.u('clockTime'),t);gl.uniform1f(shader.u('afterDark'),night);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for(const m of marks)disturbance(m);
    fan=1;bending(s,false);
    for(const f of active)field(f,false,floor);
    for(const w of wisps)wisp(w);
    for(const m of motes)debris(m);
    flush();
    gl.bindVertexArray(null);
  }
  return {draw,shader,stones};
}
