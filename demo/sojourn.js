import {golemSkin, skinTexture} from './animal-rig.js';

const stones=['Sandstone','Glacier','Marble','Copper','Obsidian'];
const lights=['#6deaff','#ff9155','#80ffb4','#bf91ff','#ff668a','#fff5d9'];

export function appearance(value={}){
  const bounded=(n,min,max,fallback)=>Number.isFinite(n)?Math.max(min,Math.min(n,max)):fallback;
  return {
    stone:Number.isInteger(value?.stone)?bounded(value.stone,1,5,1):1,
    colour:typeof value?.colour==='string' && /^#[0-9a-f]{6}$/i.test(value.colour)?value.colour:lights[0],
    growth:bounded(value?.growth,40,180,100),
    glow:bounded(value?.glow,0,150,80)
  };
}

export function readGolem(buffer){
  const [magic,n,count]=new Uint32Array(buffer,0,3);
  if(magic!==0x314e4a53 || !n || n>65535 || count%3 || buffer.byteLength!==12+1280+n*64+count*2)
    throw Error('Invalid Sojourn mesh');
  let offset=12;
  function take(length,Type=Float32Array){
    const data=new Type(buffer,offset,length);
    offset+=data.byteLength;
    return data;
  }
  const bind=Array.from({length:20},()=>take(16));
  const arrays=[take(3*n),take(3*n),take(4*n),take(4*n,Uint8Array),null,null,take(2*n),take(3*n)];
  return {bind,arrays,indices:take(count,Uint16Array)};
}

async function asset(name){
  const url=new URL('./sojourn/'+name,import.meta.url);
  // Keep bind matrices and joint positions on the same revision.
  if(name==='body.bin')url.search=new URL(import.meta.url).search;
  const r=await fetch(url);
  if(!r.ok)throw Error('Missing Sojourn asset '+name);
  return r;
}

export async function loadGolem(gl,shader,frames,size){
  let saved;
  try{saved=JSON.parse(localStorage.getItem('tarn.sojourn'));}catch{}
  const look=appearance(saved);
  const stoneFile=id=>'stone-'+id+'.webp';
  const [body,relief,stone]=await Promise.all([
    asset('body.bin').then(r=>r.arrayBuffer()).then(readGolem),
    asset('relief.webp').then(r=>r.blob()),asset(stoneFile(look.stone)).then(r=>r.blob())
  ]);
  const normal=await skinTexture(gl,relief,false,size);
  let skin;
  try{
    skin=golemSkin(gl,shader,body,normal,await skinTexture(gl,stone,true,size));
  }catch(error){gl.deleteTexture(normal);throw error;}
  const geometry=skin.geometry;
  const idle=frames.map(m=>m.slice());
  let generation=0,dirty=true,angle=-.36,studio;
  const events=new AbortController();
  function apply(){
    const tint=look.colour.slice(1).match(/../g).map(hex=>(parseInt(hex,16)/255)**2.2);
    geometry.core.set([...tint,.001+look.glow*.034]);
    geometry.growth=look.growth/100-1;
    dirty=true;
  }
  apply();
  function customize(save){
    const $=id=>document.getElementById(id);
    const panel=$('stoneSettings'),canvas=$('stoneView');
    const status=$('animalStatus');
    const on=(el,name,fn)=>el.addEventListener(name,fn,{signal:events.signal});
    function update(){
      apply();
      save('sojourn',JSON.stringify(look));
      $('stoneName').textContent=stones[look.stone-1];
      $('stoneTint').value=look.colour;
      $('stoneTint').style.backgroundColor=look.colour;
      for(const button of panel.querySelectorAll('[data-stone]'))
        button.setAttribute('aria-pressed',Number(button.dataset.stone)===look.stone);
      for(const button of panel.querySelectorAll('[data-light]'))
        button.setAttribute('aria-pressed',button.dataset.light===look.colour);
      for(const key of ['growth','glow']){
        $(key).value=look[key];
        $(key+'Value').value=look[key]+'%';
      }
    }
    async function changeStone(id){
      const ticket=++generation;
      status.textContent='';
      if(id===look.stone){panel.removeAttribute('aria-busy');return;}
      panel.setAttribute('aria-busy','true');
      try{
        const blob=await (await asset(stoneFile(id))).blob();
        if(ticket!==generation)return;
        const next=await skinTexture(gl,blob,true,size);
        if(ticket!==generation){gl.deleteTexture(next);return;}
        gl.deleteTexture(geometry.colour);
        geometry.colour=next;
        look.stone=id;
        update();
      }catch{
        if(ticket===generation)status.textContent='Couldn’t load that stone. Try again.';
      }finally{
        if(ticket===generation)panel.removeAttribute('aria-busy');
      }
    }
    function swatch(label){
      const b=document.createElement('button');
      b.type='button';b.title=label;b.setAttribute('aria-label',label);
      return b;
    }
    $('stones').replaceChildren(...stones.map((label,i)=>{
      const b=swatch(label);
      b.dataset.stone=i+1;
      on(b,'click',()=>changeStone(i+1));
      return b;
    }));
    $('lights').replaceChildren(...lights.map((colour,i)=>{
      const b=swatch(['Frost','Ember','Mint','Iris','Rose','Pearl'][i]);
      b.dataset.light=colour;
      b.style.setProperty('--light',colour);
      on(b,'click',()=>{look.colour=colour;update();});
      return b;
    }));
    on($('stoneTint'),'input',e=>{look.colour=e.target.value;update();});
    for(const key of ['growth','glow'])on($(key),'input',e=>{look[key]=Number(e.target.value);update();});
    let lastX=0;
    on(canvas,'pointerdown',e=>{lastX=e.clientX;canvas.setPointerCapture(e.pointerId);});
    on(canvas,'pointermove',e=>{
      if(!canvas.hasPointerCapture(e.pointerId))return;
      angle+=(e.clientX-lastX)*.016;lastX=e.clientX;dirty=true;
    });
    on(canvas,'keydown',e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();angle+=e.key==='ArrowLeft'?-.25:.25;dirty=true;
    });
    panel.removeAttribute('aria-busy');
    update();
  }
  return {
    customize,
    preview(common,t){
      if(!dirty)return;
      const canvas=document.getElementById('stoneView');
      if(!canvas.clientWidth)return;
      studio??=portraitTarget(gl,canvas);
      const c=Math.cos(angle),s=Math.sin(angle);
      studio.render(()=>{
        common(shader,[0,.94,4],studio.projection,1,t);
        gl.uniform1i(shader.u('uStudio'),1);
        try{skin.draw(idle,[0,0,0],[c,0,-s,0,1,0,s,0,c],1,0);}
        finally{gl.uniform1i(shader.u('uStudio'),0);}
      });
      dirty=false;
    },
    draw:(...args)=>skin.draw(frames,...args),
    dispose(){generation++;events.abort();studio?.dispose();skin.dispose();}
  };
}

// Reuse the world shader, textures and palette. Read back only on edits or drag,
// after the world pass. Flip projection Y so row zero is the top of the portrait.
function portraitTarget(gl,canvas){
  const {width:w,height:h}=canvas,ctx=canvas.getContext('2d');
  const image=ctx.createImageData(w,h),bytes=new Uint8Array(image.data.buffer);
  const target=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  function attach(slot,format){
    const r=gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER,r);
    gl.renderbufferStorage(gl.RENDERBUFFER,format,w,h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,slot,gl.RENDERBUFFER,r);
    return r;
  }
  const color=attach(gl.COLOR_ATTACHMENT0,gl.RGBA8),depth=attach(gl.DEPTH_ATTACHMENT,gl.DEPTH_COMPONENT16);
  gl.bindRenderbuffer(gl.RENDERBUFFER,null);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  return {
    projection:[h/w,0,0,0, 0,-1,0,0, 0,0,-1,0, 0,.86,0,1],
    render(draw){
      gl.bindFramebuffer(gl.FRAMEBUFFER,target);
      gl.viewport(0,0,w,h);
      gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);
      gl.clearBufferfv(gl.COLOR,0,[0,0,0,0]);gl.clearBufferfv(gl.DEPTH,0,[1]);
      try{
        draw();
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
        ctx.putImageData(image,0,0);
      }finally{
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
        gl.disable(gl.DEPTH_TEST);
      }
    },
    dispose(){gl.deleteRenderbuffer(color);gl.deleteRenderbuffer(depth);gl.deleteFramebuffer(target);}
  };
}
