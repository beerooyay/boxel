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
  const capacity = 512, stride = 7, vertices = 24;
  const vertex = `
    layout(location=0) in vec3 aPos;
    layout(location=1) in vec4 aPad;
    uniform mat4 uVP; uniform float uMirror;
    out vec2 vPad; out float vHeight; flat out float vToes, vPress;
    void main(){ vPad=aPad.xy; vHeight=aPos.y; vToes=aPad.z; vPress=aPad.w;
      gl_Position=uVP*vec4(aPos.x,aPos.y*uMirror,aPos.z,1.); }`;
  const fragment = `in vec2 vPad; in float vHeight; uniform float uClip; flat in float vToes, vPress; out vec4 o;
    float oval(vec2 p,vec2 r){ return length(p/r)-1.; }
    void main(){
      if(vHeight<uClip) discard;
      vec2 p=vPad; float d;
      if(vToes<.5){
        // Hoof wall enclosing a triangular frog.
        float wall=oval(p,vec2(.76,.90));
        d=max(wall,-oval(p-vec2(0.,-.15),vec2(.48,.60)));
        d=min(d,oval(p+vec2(0.,.23),vec2(.15,.46)));
      }else{
        float heel=oval(vec2(p.x,p.y+.28+.16*p.x*p.x),vec2(.57,.42));
        d=heel;
        for(int i=0;i<5;i++){
          if(float(i)>=vToes) break;
          float lane=(2.*float(i)+1.-vToes)/(vToes-1.);
          vec2 q=p-vec2(.64*lane,.54-.29*lane*lane);
          q.x-=.23*lane*q.y;
          d=min(d,oval(q,vec2(.59/vToes,.235)));
        }
      }
      float aa=clamp(fwidth(d),.035,.62);
      float pad=1.-smoothstep(-aa,aa,d);
      float rim=(1.-smoothstep(.03,.44+aa,abs(d-.17)))*(1.-pad);
      if(pad+rim<.012) discard;
      // Multiply the already-lit soil, retaining sand grains and shadow.
      float press=vPress*(.60*pad-.095*rim);
      o=vec4(vec3(1.)-press*vec3(1.,.96,.89),1.);
    }`;
  const shader = program(vertex,fragment);
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,capacity*vertices*stride*4,gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,3,gl.FLOAT,false,stride*4,0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1,4,gl.FLOAT,false,stride*4,12);
  gl.bindVertexArray(null);
  const patch=new Float32Array(vertices*stride), recent=new Array(capacity);
  let next=0, size=0;
  function add(x,z,yaw,radius,toes,strength,material){
    let k=0; const sin=Math.sin(yaw), cos=Math.cos(yaw);
    for(let v=-1;v<1;v++) for(let u=-1;u<1;u++){
      for(const [du,dv] of [[0,0],[1,0],[0,1],[1,0],[1,1],[0,1]]){
        const side=u+du, forward=v+dv;
        const px=x+radius*(cos*side+sin*forward), pz=z+radius*(sin*side-cos*forward);
        patch[k++]=px; patch[k++]=heightAt(px,pz)+.0018; patch[k++]=pz;
        patch[k++]=side; patch[k++]=forward; patch[k++]=toes; patch[k++]=strength;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,buf); gl.bufferSubData(gl.ARRAY_BUFFER,next*patch.byteLength,patch);
    recent[next]={x,z,radius,toes,yaw,material};
    next=(next+1)%capacity; size=Math.min(capacity,size+1);
  }
  function draw(vp,mirror,clip){
    if(!size) return;
    gl.useProgram(shader); gl.uniformMatrix4fv(shader.u('uVP'),false,vp); gl.uniform1f(shader.u('uMirror'),mirror);
    gl.uniform1f(shader.u('uClip'),clip);
    gl.bindVertexArray(vao); gl.depthMask(false); gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.DST_COLOR,gl.ZERO,gl.ZERO,gl.ONE);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1,-1);
    gl.drawArrays(gl.TRIANGLES,0,size*vertices);
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.BLEND); gl.depthMask(true);
  }
  return {add,draw,reset(){next=size=0;},state(){return {count:size,last:recent[(next+capacity-1)%capacity]};}};
}
