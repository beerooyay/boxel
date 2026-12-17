import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileCamera } from '../demo/mobile-camera.js';

function fixture() {
  const storage = new Map(), host = new EventTarget();
  host.sessionStorage = {
    setItem:(k,v)=>storage.set(k,v), getItem:k=>storage.get(k), removeItem:k=>storage.delete(k)
  };
  const gl = {
    TIMEOUT_EXPIRED:1, WAIT_FAILED:2, status:0, live:0,
    fenceSync(){ this.live++; return {}; },
    deleteSync(){ this.live--; },
    isContextLost(){return false;},
    clientWaitSync(_,flags,timeout){ assert.equal(timeout,0); return this.status; }
  };
  return {gl,host,storage,open:()=>mobileCamera(gl,host)};
}

test('pending turn survives a killed renderer and only affects the next load', () => {
  const {open}=fixture();
  const camera=open();
  assert.equal(camera.recovery,false);
  camera.turn(0);
  camera.submit(1);
  assert.equal(open().recovery,true);
  assert.equal(open().recovery,false);
});

test('GPU backlog defers submission without blocking and the last completed turn clears recovery', () => {
  const {gl,storage,open}=fixture();
  const camera=open();
  camera.submit(0);
  camera.turn(10);
  gl.status=gl.TIMEOUT_EXPIRED;
  assert.equal(camera.ready(30),false);
  assert.equal(gl.live,1);
  gl.status=0;
  assert.equal(camera.ready(50),true);
  assert.equal(gl.live,0);
  camera.submit(60);
  assert.ok(camera.ready(1100));
  assert.equal(storage.size,1);
  camera.submit(1100);
  assert.ok(camera.ready(1116));
  camera.turn(1130);
  assert.equal(storage.size,0);
});

test('navigation and unavailable storage are safe', () => {
  const {open,host}=fixture();
  open().turn(20);
  host.dispatchEvent(new Event('pagehide'));
  assert.equal(open().recovery,false);
  Object.defineProperty(host,'sessionStorage',{get(){throw Error('private');}});
  const camera=open();
  camera.turn(30);
  camera.submit(50);
  assert.ok(camera.ready(60));
});
