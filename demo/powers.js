export const powers=[
  ['Current','Gather a crest ahead of you. Release to send it forward.','M2 20C16 21 8 4 21 4Q32 4 30 14Q26 7 21 13T9 20M11 18Q18 5 24 7'],
  ['Surge','Spread the water wide and push a breaking wave across the shore.','M2 18Q9 20 13 12T26 5M6 21Q13 22 18 14T32 8M3 12Q8 12 11 6T20 2'],
  ['Vortex','Spin a whirlpool around your aim. Release to collapse it.','M3 6C3 0 33 1 33 6S3 13 3 6M7 12Q11 17 28 13M12 17Q16 19 23 17L17 22'],
  ['Floe','Freeze a temporary stepping stone on the water or ground.','M2 13L15 4L33 9L19 18ZM3 17L19 22L32 13M13 6L17 10L13 14'],
  ['Barricade','Raise a solid wall of ice. Cast again to shatter it.','M3 20V6L12 3L22 5L32 3V20ZM12 3V20M22 5V20'],
  ['Hail','Freeze the lifted spray. Release to send a flurry of shattering ice.','M7 2L11 7L7 12L3 7ZM20 10L25 16L20 22L15 16ZM29 2L32 6L29 10L26 6ZM3 18L6 15M14 7L18 3'],
  ['Airblade','Sweep a crescent of pressure forward through the shallows.','M2 20Q7 2 33 3Q14 6 2 20ZM13 17Q19 10 30 9'],
  ['Skybreak','Lift a fan of wind and spray ahead of you.','M4 19Q12 16 10 7M18 22V2M12 9L18 2L24 9M32 19Q24 16 26 7'],
  ['Tempest','Carry a cyclone of cutting wind as you move.','M4 6C8 1 31 1 32 7S7 15 5 11M9 16Q22 20 29 13M13 20L20 22L24 18'],
  ['Cinderwake','Send a rolling wall of flame along the ground.','M2 20Q8 18 9 10L12 15L21 3L20 12L31 7L23 20ZM13 20L17 16'],
  ['Flashpoint','Burst outward and consume nearby fire for a wider blast.','M18 1L21 9L33 6L25 13L31 20L20 16L16 23L14 15L3 17L11 10L7 4L16 9Z'],
  ['Caldera','Look up or down to aim a sequence of molten eruptions.','M2 21L11 11L16 14L23 10L33 21ZM17 9L14 2M21 7L25 2M8 6L5 4'],
  ['Faultline','Split the ground ahead into a temporary ridge of broken stone.','M2 20L9 9L14 13L20 3L32 20ZM20 4L17 12L22 11L18 21'],
  ['Stonewake','Charge behind a moving ridge and finish with a stone slam.','M2 8H13L18 14L12 20H3M16 5L25 3L33 14L24 21L20 17M4 14H12'],
  ['Upheaval','Look up or down to place a field of rising basalt pillars.','M3 21V12L10 10V21ZM14 21V4L21 2V21ZM25 21V9L32 11V21Z']
];
// Saved ids are append-only, three skills per branch.
export const elements=['water','ice','air','fire','earth'];
export const elementOf=id=>elements[Math.floor(id/3)];
export const bindings=['LB','RB','LB + RB'];
export const powerKeys=['KeyE','KeyF','KeyZ','KeyB'];
export const FREE_BEND=3; // Input only. Never saved as an equipped power.
export function bendControls(){
  let scale=1,reach=3.2,pressed=-1;
  return {
    get scale(){return scale;},
    get reach(){return reach;},
    move(delta){reach=Math.max(1.6,Math.min(7,reach+delta));},
    resize(delta){if(!Number.isFinite(delta))return;scale=Math.max(.45,Math.min(2.4,scale*Math.exp(delta)));},
    press(slot){pressed=slot;},
    sample(held){
      // Keep a tap even if the browser delivered both edges between frames.
      const slot=pressed>=0?pressed:held;
      pressed=-1;
      return slot;
    }
  };
}
export function loadSlots(value){
  return Array.isArray(value)&&value.length===3&&new Set(value).size===3&&
    value.every(i=>Number.isInteger(i)&&i>=0&&i<powers.length)?value.slice():[0,1,3];
}
export function equip(slots,index,id){
  const old=slots.indexOf(id);
  if(old>=0)slots[old]=slots[index];
  slots[index]=id;
}

// Defer a lone bumper briefly. A chord stays latched until both are up,
// so releasing the two switches on different frames never fires a single.
export function bumperInput(){
  let held=0,delay=0,locked=0;
  function reset(){held=locked=delay=0;}
  function poll(left,right,dt){
    const mask=Number(!!left)+2*Number(!!right);
    if(!mask){
      const tap=locked?0:held;
      reset();return tap;
    }
    if(locked)return mask===locked?locked:0;
    if(mask===3)return locked=3;
    if(!held)held=mask;
    else delay+=dt;
    if(delay>=.085)return locked=held;
    return 0;
  }
  return {poll,reset};
}

export function powerMenu(read,save){
  let saved;
  try{saved=JSON.parse(read('powers'));}catch{}
  const slots=loadSlots(saved),root=document.getElementById('powers');
  const icons=powers.map(([, ,path])=>`<svg viewBox="0 0 36 24" aria-hidden="true"><path d="${path}"/></svg>`);
  // DOM order is left, chord, right. Persisted indices and inputs remain left, right, chord.
  const actions=[],sockets=[];
  let selected=0,touch=-1,last=-1;
  const control=bendControls(),free=document.getElementById('freeBend');
  const readout=free.querySelector('span');
  let dragX,dragY;
  free.onpointerdown=e=>{
    e.preventDefault();free.setPointerCapture(e.pointerId);
    touch=FREE_BEND;control.press(touch);dragX=e.clientX;dragY=e.clientY;
  };
  free.onpointermove=e=>{
    if(!free.hasPointerCapture(e.pointerId))return;
    control.move((e.clientX-dragX)*.027);dragX=e.clientX;
    control.resize((dragY-e.clientY)*.009);dragY=e.clientY;
  };
  for(const type of ['pointerup','pointercancel','lostpointercapture','blur'])
    free.addEventListener(type,()=>{if(touch===FREE_BEND)touch=-1;});
  free.onwheel=e=>{e.preventDefault();control.resize(-e.deltaY*(e.deltaMode===1?.07:.002));};
  const row=root.querySelector('.sockets'),hint=root.querySelector('output');
  const choices=powers.map(([name,info],id)=>{
    const button=document.createElement('button');
    button.type='button';button.innerHTML=icons[id]+name+'<small></small>';
    button.title=info;
    button.onfocus=button.onmouseenter=()=>{hint.textContent=info;};
    button.onclick=()=>{
      equip(slots,selected,id);save('powers',JSON.stringify(slots));refresh();
      hint.textContent=name+' equipped on '+bindings[selected]+'. '+info;
    };
    root.querySelector('.branch[data-element='+elementOf(id)+']').append(button);
    return button;
  });
  for(const a of document.querySelectorAll('[data-power]')){
    const i=Number(a.dataset.power);
    actions[i]=a;
    const b=document.createElement('button');
    b.type='button';row.append(b);
    b.onclick=()=>{selected=i;refresh();hint.textContent='Choose a power for '+bindings[i]+'.';};
    a.onpointerdown=e=>{
      e.preventDefault();a.setPointerCapture(e.pointerId);touch=i;control.press(i);
    };
    const stop=()=>{if(touch===i)touch=-1;};
    for(const type of ['pointerup','pointercancel','lostpointercapture','blur'])a.addEventListener(type,stop);
    for(const type of ['keydown','keyup'])a.addEventListener(type,e=>{
      if(e.code!=='Space'&&e.code!=='Enter')return;
      e.preventDefault();e.stopPropagation();
      if(type==='keydown'){touch=i;if(!e.repeat)control.press(i);}else stop();
    });
    sockets[i]=b;
  }
  function refresh(){
    slots.forEach((id,i)=>{
      const [name,info]=powers[id];
      sockets[i].innerHTML=icons[id]+'<small>'+bindings[i]+' · '+powerKeys[i].slice(-1)+'</small>'+name;
      sockets[i].setAttribute('aria-pressed',String(i===selected));
      actions[i].dataset.element=sockets[i].dataset.element=elementOf(id);
      actions[i].title=info;
      actions[i].innerHTML=icons[id]+'<span>'+name+'</span><kbd class="input-key" data-pad="'+bindings[i]+'">'+powerKeys[i].slice(-1)+'</kbd>';
    });
    choices.forEach((button,id)=>{
      button.querySelector('small').textContent=bindings[slots.indexOf(id)]||'';
      button.setAttribute('aria-pressed',String(slots[selected]===id));
    });
  }
  function highlight(i){
    const label=i===FREE_BEND?control.scale.toFixed(1)+'×':'Bend';
    if(readout.textContent!==label)readout.textContent=label;
    if(last===i)return;
    free.setAttribute('aria-pressed',String(i===FREE_BEND));
    actions.forEach((a,k)=>a.setAttribute('aria-pressed',String(k===i)));last=i;
  }
  refresh();highlight(-2);
  return {slots,highlight,control,reset(){touch=-1;control.press(-1);highlight(-1);},
    input(keys,pad){return control.sample(touch>=0?touch:pad?pad-1:powerKeys.findIndex(k=>keys[k]));}};
}
