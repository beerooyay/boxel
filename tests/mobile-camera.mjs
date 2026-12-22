import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileCamera, mobileSession } from '../demo/mobile-camera.js';

function fixture() {
  const storage = new Map(), host = new EventTarget();
  host.sessionStorage = {
    setItem:(k,v)=>storage.set(k,v), getItem:k=>storage.get(k), removeItem:k=>storage.delete(k)
  };
  const gl = {
    TIMEOUT_EXPIRED:1, WAIT_FAILED:2, status:0, live:0,
    fenceSync(){ this.live++; return {}; },
    deleteSync(){ this.live--; },
    flush(){},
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
  assert.equal(storage.size,0);
  camera.turn(1130);
  assert.equal(storage.size,1);
  camera.turn(2100);
  camera.submit(2200);
  camera.ready(2230);
  assert.equal(storage.size,1);
  camera.submit(2500);
  camera.ready(2516);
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

test('recover before allocating the valley after an interrupted boot or first frame', () => {
  const {host,gl,storage}=fixture();
  mobileSession(host).arm();
  const session=mobileSession(host);
  assert.equal(session.recovery,true);
  session.arm();
  session.clear();
  assert.equal(storage.size,0);
  const camera=mobileCamera(gl,host,session);
  camera.enter(100);
  camera.submit(112);
  assert.ok(camera.ready(150));
  assert.equal(mobileSession(host).recovery,true);
});

test('a completed entry clears recovery even if the camera never moves', () => {
  const {open,storage}=fixture();
  const camera=open();
  camera.enter(100);
  camera.submit(1150);
  camera.ready(1180);
  assert.equal(storage.size,0);
});

test('a slow or backgrounded GPU never admits a second frame on timeout', () => {
  const {gl,open}=fixture();
  const camera=open();
  camera.submit(0);
  gl.status=gl.TIMEOUT_EXPIRED;
  assert.equal(camera.ready(1700),false);
  assert.equal(camera.ready(30000),false);
  assert.equal(gl.live,1);
  gl.status=0;
  assert.equal(camera.ready(30020),true);
  assert.equal(gl.live,0);
});

test('a stalled turn stops rendering and offers one retry even if the context survives', () => {
  const {gl,host,storage,open}=fixture();
  let retries=0;
  host.addEventListener('tarn-graphics-stalled',()=>retries++);
  const camera=open();
  camera.turn(0);
  camera.submit(1);
  gl.status=gl.TIMEOUT_EXPIRED;
  for(let t=51;t<=5051;t+=50) assert.equal(camera.ready(t),false);
  assert.equal(gl.live,0);
  assert.equal(storage.size,1);
  assert.equal(retries,1);
  assert.equal(open().recovery,true);
});
