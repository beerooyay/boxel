// Leave a short, per-tab breadcrumb while the page is most vulnerable. An OS
// renderer kill can't fire an error handler. Read this before allocating the
// valley so recovery can change mesh and texture sizes as well as resolution.
export function mobileSession(host) {
  const key = 'tarn.pendingTurn.v1';
  let recovery = false, armed = false;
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
    recovery, clear,
    arm() {
      if (armed) return;
      armed = true;
      try { host.sessionStorage.setItem(key,String(Date.now())); } catch {}
    }
  };
}

export function mobileCamera(gl, host, session = mobileSession(host)) {
  let fence = null, submitted = 0, start = null, lastTurn = -Infinity;
  let reported = false, stopped = false, waiting = 0, lastPoll = 0;
  function stop() {
    stopped = true;
    host.cameraCheck?.('GPU completion unconfirmed',true);
    host.dispatchEvent(new Event('tarn-graphics-stalled'));
    return false;
  }
  return {
    recovery:session.recovery,
    enter(now) {
      session.arm();
      start = now;
    },
    turn(now) {
      // One storage write per burst, never one per touchmove. Keep the
      // breadcrumb until the GPU has finished the last frame of the turn.
      if (lastTurn === -Infinity) {
        host.cameraCheck?.('First camera movement');
        session.arm();
        start = now;
        reported = false;
      }
      lastTurn = now;
    },
    ready(now) {
      if (stopped || gl.isContextLost()) return false;
      if (!fence) return true;
      const result = gl.clientWaitSync(fence,0,0);
      // A timeout means the GPU still owns that frame. Never pile another
      // view on top. Count polling time, not time spent in a background tab.
      if (result === gl.TIMEOUT_EXPIRED) {
        waiting += Math.min(100, Math.max(0,now-lastPoll));
        lastPoll = now;
        if (waiting < 4000) return false;
      }
      gl.deleteSync(fence);
      fence = null;
      if (result === gl.WAIT_FAILED || result === gl.TIMEOUT_EXPIRED) {
        return stop();
      }
      if (start !== null && submitted >= start) {
        const turning = lastTurn !== -Infinity;
        if (turning) host.cameraCheck?.('Camera frame completed on GPU');
        if (submitted-start >= 1000 && submitted-lastTurn >= 350) {
          session.clear();
          start = null;
          lastTurn = -Infinity;
          if (turning) host.cameraCheck?.('Camera stable for one second');
        }
      }
      return true;
    },
    submit(now) {
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      if (!fence) return stop();
      // Send this frame now so the GPU can work while the browser handles
      // input and HUD updates, retaining at most one frame in flight.
      gl.flush();
      submitted = lastPoll = now;
      waiting = 0;
      if (lastTurn !== -Infinity && !reported) {
        reported = true;
        host.cameraCheck?.('Turn submitted to GPU');
      }
    }
  };
}
