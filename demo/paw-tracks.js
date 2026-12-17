// Move the ground and its surface prints together. Only the sliding load
// displaces vertices. The finer pressure marks remain after it passes.
export const skidGLSL=`
uniform vec4 uSkidAxis;
uniform vec3 uSkidShape;
vec3 skidGround(vec3 position){
  if(uSkidShape.z<=0.)return position;
  vec2 offset=position.xz-uSkidAxis.xy, axis=uSkidAxis.zw;
  vec2 side=vec2(-axis.y,axis.x);
  float along=dot(offset,axis)/uSkidShape.x;
  float across=dot(offset,side)/uSkidShape.y;
  float pressure=uSkidShape.z*smoothstep(-2.15,-.65,along)*(1.-smoothstep(.48,1.32,along));
  float trough=1.-smoothstep(.28,1.12,abs(across));
  float rim=1.-smoothstep(0.,.63,abs(abs(across)-1.08));
  position.y+=pressure*(.027*rim-.046*trough);
  position.xz+=side*(.048*pressure*across*trough);
  return position;
}`;
export function setSkid(gl,shader,skid){
  gl.uniform4fv(shader.u('uSkidAxis'),skid.axis);
  gl.uniform3fv(shader.u('uSkidShape'),skid.shape);
}

// A thin film can move less water than a submerged foot. Fade the impulse
// across the wading shelf while keeping the first centimetres visible.
export function pawImpulse(depth,radius) {
  const fill=Math.max(0,Math.min(1,depth/.20));
  const fraction=fill*fill*(3-2*fill);
  return (.08+.73*fraction)*Math.min(1.3,Math.max(.75,radius/.083));
}

// Ground contact follows the four posed soles. The separate lift threshold
// keeps a loaded paw from firing on every animation or water tick.
export function createPawContacts(groundAt, supportAt, levelAt, step, ripple) {
  const down = new Uint8Array(4), wet = down.slice();
  let initialized = false;
  function reset() { down.fill(0); wet.fill(0); initialized = false; }
  function update(paws, grounded, moving) {
    if (!grounded) { down.fill(0); wet.fill(0); initialized = true; return; }
    for (let leg = 0; leg < 4; leg++) {
      const j = leg*4, x = paws[j], z = paws[j+1], sole = paws[j+2], radius = paws[j+3];
      if (!(radius > 0)) continue;
      const ground = groundAt(x,z), support = supportAt(x,z,ground);
      const gap = sole-support, depth = levelAt(x,z)-support;
      const planted = gap <= (down[leg] ? .038 : .0254);
      // A swinging toe crosses the water surface before it reaches the bed.
      // The player stays grounded while wading, but each paw has its own entry.
      const inWater = depth > .001 && gap <= depth+.001;
      if (initialized && moving) {
        if (inWater && (!wet[leg] || planted && !down[leg] && depth>.055)) ripple(x,z,depth,radius);
        if (planted && !down[leg] && support-ground <= .012) step(x,z,depth,radius,leg);
      }
      down[leg] = Number(planted); wet[leg] = Number(inWater);
    }
    initialized = true;
  }
  return { update, reset };
}

// A bounded world-space history survives turning around and returning to a
// print. Stamp geometry conforms to the same terrain triangles as the beach.
export function createPawTracks(gl, program, heightAt) {
  const capacity = 512, stride = 8, vertices = 24;
  const vertex = skidGLSL+`
    layout(location=0) in vec3 aPos;
    layout(location=1) in vec4 aPad;
    layout(location=2) in float aThumb; flat out float vThumb; out vec2 vXZ;
    uniform mat4 uVP; uniform float uMirror;
    out vec2 vPad; out float vHeight; flat out float vToes, vPress;
    void main(){ vec3 pos=skidGround(aPos); vXZ=pos.xz; vThumb=aThumb; vPad=aPad.xy; vHeight=pos.y; vToes=aPad.z; vPress=aPad.w;
      gl_Position=uVP*vec4(pos.x,pos.y*uMirror,pos.z,1.); }`;
  const fragment = `flat in float vThumb; in vec2 vXZ, vPad; in float vHeight; uniform float uClip; flat in float vToes, vPress; out vec4 o;
    float oval(vec2 p,vec2 r){ return length(p/r)-1.; }
    void main(){
      if(vHeight<uClip) discard;
      vec2 p=vPad; float d;
      if(vToes>5.5){
        d=min(oval(p-vec2(0.,.35),vec2(.65,.58)),oval(p+vec2(0.,.55),vec2(.55,.36)));
        d+=.10*sin(32.*p.y+3.*abs(p.x));
      }else if(vToes<-.5){
        float grain=sin(dot(vXZ,vec2(41.,23.)))+.5*sin(dot(vXZ,vec2(-57.,31.)));
        d=length(vec2(p.x*1.44,p.y*p.y*1.17))-1.+.082*grain;
      }else if(vToes<.5){
        // Hoof wall enclosing a triangular frog.
        float wall=oval(p,vec2(.76,.90));
        d=max(wall,-oval(p-vec2(0.,-.15),vec2(.48,.60)));
        d=min(d,oval(p+vec2(0.,.23),vec2(.15,.46)));
      }else{
        float heel=oval(vec2(p.x,p.y+.28+.16*p.x*p.x),vec2(.57,.42));
        d=heel;
        float front=vToes-abs(vThumb);
        for(int i=0;i<5;i++){
          if(float(i)>=front) break;
          float lane=(2.*float(i)+1.-front)/(front-1.);
          vec2 q=p-vec2(.64*lane,.54-.29*lane*lane);
          q.x-=.23*lane*q.y;
          d=min(d,oval(q,vec2(.59/front,.235)));
        }
        if(vThumb!=0.){
          vec2 q=p-vec2(.75*vThumb,-.20);
          q.x-=.36*vThumb*q.y;
          d=min(d,oval(q,vec2(.14,.19)));
        }
      }
      float aa=clamp(fwidth(d),.035,.62);
      float bowl=1.-smoothstep(-.85-aa,.40+aa,d);
      float lip=1.-smoothstep(.0,.45+aa,abs(d-.30));
      // Millimetres of compressed soil. Recover the relief slope in world
      // coordinates so the lit inner wall follows the sun as the camera turns.
      float h=vPress*(vToes<-.5?(-.053*bowl+.014*lip):(-.0045*bowl+.0008*lip));
      if(vToes>5.5){
        float tread=smoothstep(.15,.78,cos(38.*p.y+4.*abs(p.x)));
        h=vPress*(.003*lip-(.011+.005*tread)*bowl);
      }
      vec2 dx=dFdx(vXZ),dy=dFdy(vXZ);
      float det=dx.x*dy.y-dx.y*dy.x;
      vec2 slope=vec2(0.);
      if(abs(det)>1e-12)
        slope=(dFdx(h)*vec2(dy.y,-dy.x)+dFdy(h)*vec2(-dx.y,dx.x))/det;
      float light=dot(normalize(vec3(-slope.x,1.,-slope.y)),uSunDir)-uSunDir.y;
      float relief=clamp(light,-.32,.30)*.80*(1.-smoothstep(.30,.9,fwidth(d)));
      if(bowl+lip<.006) discard;
      float tint=vToes<-.5 ? .047*vPress*bowl-.039*vPress*lip-.66*relief : .13*vPress*bowl-relief;
      if(vToes>5.5)tint+=vPress*(.13*bowl-.095*lip);
      o=vec4(vec3(max(-tint,0.)),max(tint,0.));
    }`;
  const shader = program(vertex,fragment);
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,capacity*vertices*stride*4,gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,3,gl.FLOAT,false,stride*4,0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1,4,gl.FLOAT,false,stride*4,12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2,1,gl.FLOAT,false,stride*4,28);
  gl.bindVertexArray(null);
  const patch=new Float32Array(vertices*stride), recent=new Array(capacity);
  let next=0, size=0;
  function add(x,z,yaw,radius,toes,strength,material,thumb=0,length=radius){
    let k=0; const sin=Math.sin(yaw), cos=Math.cos(yaw);
    for(let v=-1;v<1;v++) for(let u=-1;u<1;u++){
      for(const [du,dv] of [[0,0],[1,0],[0,1],[1,0],[1,1],[0,1]]){
        const side=u+du, forward=v+dv;
        const px=x+radius*cos*side+length*sin*forward, pz=z+radius*sin*side-length*cos*forward;
        patch[k++]=px; patch[k++]=heightAt(px,pz)+.0018; patch[k++]=pz;
        patch[k++]=side; patch[k++]=forward; patch[k++]=toes; patch[k++]=strength; patch[k++]=thumb;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,buf); gl.bufferSubData(gl.ARRAY_BUFFER,next*patch.byteLength,patch);
    recent[next]={x,z,radius,toes,yaw,material,thumb};
    next=(next+1)%capacity; size=Math.min(capacity,size+1);
  }
  function draw(vp,mirror,clip,sun,skid){
    if(!size) return;
    gl.useProgram(shader); setSkid(gl,shader,skid); gl.uniformMatrix4fv(shader.u('uVP'),false,vp); gl.uniform1f(shader.u('uMirror'),mirror);
    gl.uniform1f(shader.u('uClip'),clip); gl.uniform3fv(shader.u('uSunDir'),sun);
    gl.bindVertexArray(vao); gl.depthMask(false); gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.DST_COLOR,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1,-1);
    gl.drawArrays(gl.TRIANGLES,0,size*vertices);
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.BLEND); gl.depthMask(true);
  }
  return {add,draw,reset(){next=size=0;},state(){return {count:size,last:recent[(next+capacity-1)%capacity]};}};
}

// Accumulate actual sole rotation, including a pivot on a planted heel.
// Reset on lift so the swing never draws a line to the next contact.
export function bootPivots(stamp){
  const last=[null,null];
  function reset(){last.fill(null);}
  function update(shadow,bed,level){
    if(!shadow?.heading){reset();return;}
    for(let k=0;k<2;k++){
      const i=k*4,x=shadow.paws[i],z=shadow.paws[i+1],yaw=shadow.heading[k];
      const y=bed(x,z),bank=y-level(x,z);
      if(bank<-.045 || bank>.53 || Math.abs(shadow.paws[i+2]-y)>.045){
        last[k]=null;continue;
      }
      const prev=last[k];
      if(prev && Math.hypot(x-prev.x,z-prev.z)<.22){
        const angle=Math.atan2(Math.sin(yaw-prev.yaw),Math.cos(yaw-prev.yaw));
        if(Math.abs(angle)<.26)continue;
        stamp(x,z,yaw,bank);
      }
      last[k]={x,z,yaw};
    }
  }
  return {reset,update};
}
