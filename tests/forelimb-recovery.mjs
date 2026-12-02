import test from 'node:test';
import assert from 'node:assert/strict';
import { forelimbRecovery, recoveryProfile } from '../demo/forelimb-recovery.js';

test('loaded paws and disabled gaits receive no recovery offset', () => {
  const zero={fold:0,roll:0,wrist:0};
  for (const rise of [-.1,0,.02,.025]) {
    const r=forelimbRecovery(rise,1,.2,1,1);
    for(const key of Object.keys(zero)) assert.equal(Math.abs(r[key]),0);
  }
  assert.deepEqual(forelimbRecovery(.2,1,.2,0,1),zero);
});

test('recovery folds away from vertical, mirrors lateral clearance and bounds toe drop', () => {
  for(const height of [.5,1,2]) for(const side of [-1,1]) {
    for(let i=0;i<=100;i++) {
      const rise=height*i/300, lean=.2*height;
      const a=forelimbRecovery(rise,height,lean,1,side);
      const b=forelimbRecovery(rise,height,-lean,1,-side);
      assert.ok(a.fold<=0 && b.fold>=0);
      assert.ok(Math.abs(a.fold+b.fold)<1e-9);
      assert.ok(Math.abs(a.roll+b.roll)<1e-9);
      assert.ok(a.wrist>=0 && a.wrist<=.62);
      assert.ok(.36*height*Math.sin(a.wrist)<=.55*rise+1e-9);
    }
  }
  assert.ok(forelimbRecovery(.2,1,.2,1,1).wrist>.2);
});

test('the sampled footfall clock interpolates continuously across stride wrap', () => {
  const samples=[{rise:0,lean:.2},{rise:.2,lean:0},{rise:0,lean:-.2},{rise:0,lean:0}];
  assert.ok(Math.abs(recoveryProfile(samples,.125).rise-.1)<1e-9);
  assert.deepEqual(recoveryProfile(samples,0),recoveryProfile(samples,1));
  assert.deepEqual(recoveryProfile(samples,-.25),recoveryProfile(samples,.75));
});
