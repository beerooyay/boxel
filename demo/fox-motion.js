// Movement uses metres and seconds. The rendered skeleton consumes the same
// heading and flight phase as the collision body, independently of the camera.
// Travel is a property of the controller. Rig stride lengths only set cadence.
export const walkSpeed=1.8, runSpeed=4.8, surfSpeed=7.2;
export const chargeSeconds=.6, chargedRatio=.50/.38, pushSeconds=.20;
export const JUMP_HEIGHT = 3.85, GRAVITY = 12.4;
const launchSpeed = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
export const jumpDuration = 2 * launchSpeed / GRAVITY;

export function requestJump(player,heightRatio=1) {
  if (!player.grounded) return false;
  player.grounded = false;
  player.vy = launchSpeed*Math.sqrt(heightRatio);
  player.flightDuration=2*player.vy/GRAVITY;
  player.flight = 0;
  return true;
}

export function advanceFlight(player, ground, dt) {
  const next = player.y + (player.vy - 0.5 * GRAVITY * dt) * dt;
  player.vy -= GRAVITY * dt;
  player.flight += dt;
  if (next <= ground && player.vy <= 0) {
    player.y = ground;
    player.vy = 0;
    player.grounded = true;
    return true;
  }
  player.y = Math.max(ground, next);
  return false;
}

// Follow the collision body through the arc. A short velocity lead offsets
// camera damping on ascent and descent, then naturally goes to zero at the apex.
export function followFlightHeight(previous, y, vy, dt) {
  const target = y + .025 * vy;
  return previous + (target - previous) * -Math.expm1(-22 * dt);
}

export function steerFox(pose, mx, forward, cameraYaw, sprint, dt, airborne, steppingPivot=false, swimming=false) {
  // Every stick direction is camera-relative. Near an exact about-face,
  // stay on the chosen side of the angle seam through small input noise.
  const strength=Math.min(1,Math.hypot(mx,forward));
  const directed=strength>.04;
  const delta=cameraYaw+Math.atan2(mx,forward)-pose.yaw;
  let error=directed ? Math.atan2(Math.sin(delta),Math.cos(delta)) : 0;
  const prior=pose.turnRate||0;
  if(Math.abs(error)>Math.PI-.14 && Math.abs(prior)>.15 && error*prior<0)
    error+=Math.sign(prior)*2*Math.PI;

  // Lead with the gaze, then accelerate the body through the pivot.
  // Ease the last fraction of the arc and let go promptly on interruption.
  const limit=airborne ? 1.7 : steppingPivot && !swimming ? 3.75 : sprint ? 4.6 : 5.6;
  const goal=Math.max(-limit,Math.min(limit,10*error));
  const response=directed && Math.abs(goal)>Math.abs(prior) && goal*prior>=0 ? 17 : 32;
  const rate=goal+(prior-goal)*Math.exp(-response*dt);
  let turn=Math.max(-limit,Math.min(limit,rate))*dt;
  if(directed && turn*error>=0 && Math.abs(turn)>=Math.abs(error))turn=error;
  pose.turnRate=dt>0 ? turn/dt : 0;
  pose.yaw+=turn;
  pose.turn=turn;
  pose.bend=Math.max(-.36,Math.min(.36,.32*error+.038*pose.turnRate));
  const alignment=Math.max(0,Math.cos(error-turn));
  const speed=swimming ? (sprint ? 4.2 : 1.9) : sprint ? runSpeed : walkSpeed;
  return directed ? strength*speed*alignment : 0;
}
