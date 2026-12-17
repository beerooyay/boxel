// A renderer killed by the OS cannot report its own death. Arm a short,
// per-tab window on the first camera move and clear it on normal navigation
// or after the GPU has actually finished the first second of turns.
export function mobileCamera(gl, host) {
  const key = 'tarn.pendingTurn.v1';
  let recovery = false, armed = false, checked = false, fence = null, submitted = 0, start;
  try {
    const saved = Number(host.sessionStorage.getItem(key));
    recovery = saved > 0 && Math.abs(Date.now()-saved) < 120000;
    host.sessionStorage.removeItem(key);
  } catch {}
  function clear() {
    if (!armed) return;
    armed = false;
    try { host.sessionStorage.removeItem(key); } catch {}
  }
  host.addEventListener('pagehide', clear);
  return {
    recovery,
    turn(now) {
      if (checked || armed) return;
      start = now;
      armed = true;
      try { host.sessionStorage.setItem(key,String(Date.now())); } catch {}
      host.cameraCheck?.('First camera movement');
    },
    ready(now) {
      if (gl.isContextLost()) return false;
      if (!fence) return true;
      const result = gl.clientWaitSync(fence,0,0);
      if (result === gl.TIMEOUT_EXPIRED && now-submitted < 1500) return false;
      gl.deleteSync(fence);
      fence = null;
      if (result === gl.WAIT_FAILED || result === gl.TIMEOUT_EXPIRED) {
        host.cameraCheck?.('GPU completion unconfirmed',true);
      } else if (armed && submitted >= start) {
        host.cameraCheck?.('Camera frame completed on GPU');
        if (submitted-start >= 1000) {
          checked = true;
          clear();
          host.cameraCheck?.('Camera stable for one second');
        }
      }
      return true;
    },
    submit(now) {
      // Never block on a GPU wait. Touch handlers keep accumulating input
      // while the previous frame is in flight.
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      submitted = now;
      if (armed && !this.reported) {
        this.reported = true;
        host.cameraCheck?.('Turn submitted to GPU');
      }
    }
  };
}
