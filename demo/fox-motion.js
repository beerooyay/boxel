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
  const strength = Math.min(1, Math.hypot(mx, forward));
  const reverse = forward < -0.24 && -forward > Math.abs(mx)*0.9;
  pose.backing = reverse && !sprint;
  // When backing, the fox keeps its own heading even if the camera orbits.
  // Lateral input steers the haunches. Commit a running about-face once per press.
  if (reverse && sprint) pose.reverseYaw ??= pose.yaw + Math.PI;
  else pose.reverseYaw = null;
  let desired = cameraYaw + Math.atan2(mx, forward);
  if (pose.backing) desired = pose.yaw - 0.42*mx;
  else if (pose.reverseYaw !== null) desired = pose.reverseYaw + Math.atan2(-mx,-forward);
  const error = strength > 0.04 ? Math.atan2(Math.sin(desired-pose.yaw), Math.cos(desired-pose.yaw)) : 0;
  // Bleed speed in a tight switchback. The paws can step through the turn
  // while the hindquarters catch up and the chest starts the new heading.
  const freeRate=sprint ? 4.6 : 5.6;
  const edge=Math.min(1,Math.max(0,(Math.abs(error)-.22)/.62));
  const groundRate=steppingPivot ? freeRate+(2.65-freeRate)*edge*edge*(3-2*edge) : freeRate;
  const rate=airborne ? 1.7 : pose.backing ? 2.4 : groundRate;
  const turn = Math.max(-rate*dt, Math.min(rate*dt, error * -Math.expm1(-10*dt)));
  pose.yaw += turn;
  pose.turn = turn;
  pose.bend = Math.max(-0.36, Math.min(0.36, 0.32*error + 0.038*turn/dt));
  const alignment = Math.max(0, Math.cos(error-turn));
  return strength * (pose.backing ? -1.24 : swimming ? (sprint ? 4.2 : 1.9) : sprint ? runSpeed : walkSpeed) * alignment;
}
