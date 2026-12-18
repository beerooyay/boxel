// Small airborne component of a wet contact. The surface keeps the wake.
// Store a launch point, birth time, velocity and signed diameter per particle.
// A negative diameter is suspended mist, which spreads as the drops fall.
export function sprayPool(random,capacity=512){
  const data=new Float32Array(capacity*8);
  let next=0, count=0, remainder=0, until=-Infinity;
  function launch(t,x,y,z,vx,vy,vz,size){
    const k=next*8;
    data[k]=x;data[k+1]=y;data[k+2]=z;data[k+3]=t;
    data[k+4]=vx;data[k+5]=vy;data[k+6]=vz;data[k+7]=size;
    next=(next+1)%capacity;
    count=Math.min(count+1,capacity);
    until=t+.65;
  }
  function impact(t,x,y,z,strength){
    const energy=Math.min(1.6,Math.max(0,strength));
    for(let i=0;i<Math.round(72*energy);i++){
      const angle=random()*2*Math.PI, r=.12*random(), dx=Math.cos(angle), dz=Math.sin(angle);
      const speed=(.38+random()*1.25)*Math.sqrt(energy);
      const mist=random()<.19;
      launch(t,x+dx*r,y+.018,z+dz*r,dx*speed,(1.+random()*1.65)*Math.sqrt(energy),
        dz*speed,mist?-.14-.16*random():.008+.033*random());
    }
  }
  // One packet per sampled impact. A size above one encodes a tumbling
  // chip in the same bounded buffer as droplets and suspended vapour.
  function burst(t,x,y,z,kind,power,yaw=0,sizeFactor=1){
    const ice=kind!=='splash', freeze=kind==='freeze';
    const count=freeze?8:kind==='hail'?10:ice?23:18;
    const base=random()*6.283;
    for(let i=0;i<count;i++){
      const a=base+i*2.4+.39*random(),mist=random()<(ice?.28:.15);
      const speed=(.65+random()*(ice?2.55:3.4))*Math.sqrt(sizeFactor);
      const up=freeze?.55+1.25*random():((ice?.7:2.25)+random()*(power===2?4.5:3.45))*Math.sqrt(sizeFactor);
      const side=Math.sin(a)*speed*(power===1?1.7:1);
      const forward=Math.cos(a)*speed+(ice?0:1.22);
      const size=mist?-(.32+random()*(ice?.51:.19)):ice?1.04+.18*random()**2:.012+.056*random()**2;
      launch(t,x,y+.04,z,side*Math.cos(yaw)+forward*Math.sin(yaw),up,
        side*Math.sin(yaw)-forward*Math.cos(yaw),freeze&&!mist?1+(size-1)*.46:size*Math.sqrt(sizeFactor));
    }
  }
  // The rim of displaced water breaks into uneven radial jets. Keep mist
  // in the vapor pass so it can drift after the heavier droplets fall.
  function displacement(t,x,y,z,weight){
    const scale=Math.sqrt(Math.min(2.7,weight)),base=random()*Math.PI*2;
    for(let i=0;i<Math.ceil(61*scale);i++){
      const a=base+(i%9)*2.4+.27*random(),c=Math.cos(a),s=Math.sin(a);
      const reach=scale*(.17+.3*random()),speed=scale*(.6+random()*1.83);
      const up=scale*(1.28+random()*2.36)*(.81+.19*Math.cos(a*3));
      launch(t,x+c*reach,y+.05,z+s*reach,c*speed,up,s*speed,scale*(.015+.036*random()));
    }
  }
  function bow(t,dt,x,y,z,fx,fz,width,speed,load,surfing){
    const intensity=Math.min(1,Math.max(0,(speed-.5)/4.6))*Math.min(1,load);
    remainder+=dt*intensity*(surfing?790:360);
    while(remainder>=1){
      remainder--;
      const side=random()<.5?-1:1, lateral=side*width*(.68+.79*random());
      const back=speed*dt*random()+width*random();
      // A rolling crest ejects sheets in short bursts, then smaller beads.
      const fan=.79+.21*Math.sin(18*t+side*2.4+1.8*Math.sin(7*t));
      const spread=side*(.32+1.83*random())*Math.sqrt(intensity)*fan;
      const mist=random()<.24, drift=speed*(.05+.32*random());
      const up=(.42+1.78*random())*Math.sqrt(intensity)*fan;
      launch(t,x-fz*lateral-fx*back,y+.035,z+fx*lateral-fz*back,
        fx*drift-fz*spread,up,fz*drift+fx*spread,mist?-.075-.13*random():.004+.019*random()**2);
    }
  }
  function reset(){next=count=remainder=0;until=-Infinity;}
  return {data,impact,burst,displacement,bow,reset,active:t=>t<until?count:0};
}

export function createWaterSpray(gl,program,header,vao,random){
  const pool=sprayPool(random);
  const shader=program(header+`
    layout(location=0) in vec4 aBirth;
    layout(location=1) in vec4 aFlight;
    uniform float uPixels;
    out vec2 vSpray;out float vSpin;
    void main(){
      float age=uTime-aBirth.w;
      bool mist=aFlight.w<0.;
      float life=mist?.49:min(.64,.035+2.*aFlight.y/9.81);
      float u=clamp(age/life,0.,1.);
      vec3 p=aBirth.xyz;
      if(mist){
        p+=aFlight.xyz*((1.-exp(-6.*age))/6.);
        p.xz+=WIND_DIR*(age*age*uWind*.76);
      }else{
        p+=aFlight.xyz*age;
        p.y-=4.905*age*age;
        p.xz+=WIND_DIR*age*age*uWind*.43;
      }
      vec4 clip=project(p);
      bool chip=aFlight.w>1.;
      vSpin=chip?10.+mod(aFlight.x*3.+age*8.*aFlight.z,6.283):0.;
      float size=(chip?aFlight.w-1.:abs(aFlight.w))*uPixels/max(.1,clip.w)*(mist?.68+u:1.);
      gl_Position=age>=life||age<0.?vec4(2.,2.,2.,1.):clip;
      gl_PointSize=clamp(size,1.,96.);
      vSpray=vec2((1.-smoothstep(.27,1.,u))*min(1.,size*size),mist?1.:0.);
    }`,`
    in vec2 vSpray;in float vSpin;out vec4 o;
    void main(){
      vec2 q=2.*gl_PointCoord-1.;
      float r=dot(q,q);
      float bead=1.-smoothstep(.08,.96,r);
      float veil=exp(-4.7*r)*(1.-smoothstep(.6,1.,r));
      float opacity=mix(.57*bead,.048*veil,vSpray.y)*vSpray.x;
      vec3 light=ambient(vec3(0.,1.,0.))*4.2+uSunCol*mix(.25,.09,uStorm);
      if(vSpin>0.){
        float c=cos(vSpin),s=sin(vSpin);
        vec2 facet=mat2(c,s,-s,c)*q;
        if(abs(facet.x)*2.+abs(facet.y+.22*facet.x)>.94)discard;
        float glint=facet.x>.1*facet.y?.92:.25+.18*s;
        o=vec4(tonemap(light*vec3(.58,.87,1.18)*glint),.92*vSpray.x);
      }else{
        if(vSpray.y>0.)opacity*=.53+.94*vnoise(q*4.);
        o=vec4(tonemap(light*vec3(.72,.95,1.16)),opacity);
      }
    }`);
  const buffer=gl.createBuffer();
  const particles=vao([0,1].map(loc=>({loc,size:4,offset:16*loc,stride:32,buffer})));
  function draw(t,height){
    const count=pool.active(t);
    if(!count)return;
    gl.bindVertexArray(particles);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,pool.data,gl.STREAM_DRAW);
    gl.uniform1f(shader.u('uPixels'),height*.91);
    gl.drawArrays(gl.POINTS,0,count);
  }
  return {...pool,shader,draw};
}
