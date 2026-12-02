// The Walk clip provides the footfall clock, not a generic sine wave.
const clamp01 = x => Math.max(0, Math.min(1, x));
const smooth = x => { const t=clamp01(x); return t*t*(3-2*t); };
export const WALK_SAMPLES = 64;

export function recoveryProfile(samples, phase) {
  const f=((phase%1+1)%1)*samples.length, i=Math.floor(f), t=f-i;
  const a=samples[i%samples.length], b=samples[(i+1)%samples.length];
  return {rise:a.rise+(b.rise-a.rise)*t, lean:a.lean+(b.lean-a.lean)*t};
}

// All lengths use the same unscaled model frame. Do not articulate a loaded
// paw. Reserve most of its authored clearance for toe rotation and uneven ground.
export function forelimbRecovery(rise, height, lean, drive, side) {
  if (!(height>0) || !(drive>0)) return {fold:0, roll:0, wrist:0};
  const weight=smooth((rise-.025*height)/(.085*height))*clamp01(drive);
  if (!weight) return {fold:0, roll:0, wrist:0};
  // Fold away from vertical in the existing direction of the forearm.
  const fold=-.30*weight*Math.max(-1,Math.min(1,lean/(.10*height)));
  const roll=.075*weight*side;
  // Positive pitch lets the toes hang down and trail as the wrist leads.
  // Bound the pitch by available lift, using a conservative paw reach.
  const wrist=Math.min(.62*weight, Math.asin(clamp01(.55*rise/(.36*height))));
  return {fold, roll, wrist};
}
