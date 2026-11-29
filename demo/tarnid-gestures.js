// Gesture timing is art direction, informed by the class codex's organ designs.
const voices = {
  plume:    { syllables:3, duration:1.22, jaw:.34, nod:.10, beats:3, swing:.45, lag:.32 },
  mineral:  { syllables:2, duration:1.36, jaw:.31, nod:.08, beats:2, swing:.37, lag:2.8 },
  heavy:    { syllables:2, duration:1.55, jaw:.42, nod:.15, beats:2, swing:.28, lag:0 },
  sail:     { syllables:4, duration:1.14, jaw:.29, nod:.08, beats:3, swing:.38, lag:.64 },
  filament: { syllables:4, duration:1.02, jaw:.26, nod:.07, beats:4, swing:.23, lag:.43 },
  brush:    { syllables:2, duration:1.05, jaw:.31, nod:.09, beats:3, swing:.52, lag:0 },
  brace:    { syllables:2, duration:1.45, jaw:.32, nod:.09, beats:2, swing:.21, lag:.37 },
  streamer: { syllables:3, duration:1.34, jaw:.29, nod:.07, beats:2, swing:.46, lag:.66 },
};
export function gestures(form) {
  const voice=voices[form];
  let talk=1,wag=1;
  return {
    voice, jaw:0, nod:0, wagPhase:0, wagWeight:0,
    trigger(action) {
      if(action==='talk' && talk===1) talk=0;
      if(action==='wag' && wag===1) wag=0;
    },
    advance(dt) {
      talk=Math.min(1,talk+dt/voice.duration);
      wag=Math.min(1,wag+dt/(voice.duration+.55));
      const accent=Math.sin(Math.PI*talk);
      const pulse=Math.sin(Math.PI*voice.syllables*talk+.18*Math.sin(talk*2*Math.PI))**2;
      this.jaw=talk===1?0:voice.jaw*accent*pulse;
      this.nod=talk===1?0:voice.nod*accent*(.45+.55*pulse);
      this.wagPhase=2*Math.PI*voice.beats*wag;
      this.wagWeight=wag===1?0:Math.sin(Math.PI*wag)**2;
    }
  };
}

// Rotate the lower jaw in bind space about the hinge before applying the
// posed head matrix. The nose, eyes and upper muzzle stay on the head joint.
export function poseJaw(jaw,head,angle,y,z) {
  jaw.set(head);
  if(!angle) return;
  const c=Math.cos(angle),s=Math.sin(angle);
  for(let r=0;r<3;r++) {
    jaw[r+4]=head[r+4]*c+head[r+8]*s;
    jaw[r+8]=head[r+8]*c-head[r+4]*s;
    jaw[r+12]+=(head[r+4]-jaw[r+4])*y+(head[r+8]-jaw[r+8])*z;
  }
}
