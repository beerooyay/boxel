import assert from 'node:assert/strict';
import test from 'node:test';
import { waterBounds, mirrorRegion, mirrorTurnLimit } from '../demo/water-view.js';

const vp = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0];
const visible = () => false;
const patch = (x0, y0, z0, width, height, depth) => ({ x0, y0, z0, width, y1: y0 + height, depth });

test('the water lookup includes wave distortion and a bilinear footprint at odd resolutions', () => {
  const w = 801, h = 519, front = patch(-0.8, -1.5, 3, 1.2, 0.18, 5);
  const rect = waterBounds([front], vp, [], visible, 0.05, w, h);
  assert.ok(rect[0] > 0 && rect[1] > 0 && rect[2] < 1 && rect[3] < 1);
  for (const x of [-0.8, 0.4]) for (const y of [-1.5, -1.32]) for (const z of [3, 8]) {
    const u = 0.5 + 0.5 * x / z, v = 0.5 + 0.5 * y / z;
    assert.ok(rect[0] <= u - (0.16 * h + 2) / w && rect[2] >= u + (0.16 * h + 2) / w);
    assert.ok(rect[1] <= v - 0.16 - 2 / h && rect[3] >= v + 0.16 + 2 / h);
  }
});

test('walking through the near plane retains the visible water and rejects patches behind the eye', () => {
  const bounds = patches => waterBounds(patches, vp, [], visible, 0.05, 721, 479);
  assert.equal(bounds([patch(-2, -1, -5, 3, 1, 3)]), null);
  assert.deepEqual(bounds([patch(-2, -1, -1, 3, 2, 3)]), [0, 0, 1, 1]);
  // The upper edge is confined to the lower half until the eye dips into the waves.
  const below = bounds([patch(-2, -2, -1, 3, 0.2, 7)]);
  assert.equal(below[0], 0); assert.equal(below[2], 1);
  assert.ok(below[3] < 0.53);
});

test('a mobile reflection covers both viewport edges and keeps filtering inside the scissor', () => {
  const scale = .9, crop = new Float32Array(4), limits = new Float32Array(4);
  for (const [w,h] of [[253,431],[431,253],[91,167]]) {
    for (const rect of [[0,0,1,1],[0,.36,.85,.78],[.31,.11,1,.72]]) {
      mirrorRegion(rect,scale,w,h,crop,limits);
      for (let i=0;i<2;i++) {
        const size = i ? h : w;
        assert.ok(Math.abs((limits[i]-crop[i])*size - .5) < .0001);
        assert.ok(Math.abs((crop[i+2]-limits[i+2])*size - .5) < .0001);
        // Both sides have usable scenery even after turning 4% of the view.
        assert.ok(limits[i] < .5 + (rect[i]-.5)*scale - .04);
        assert.ok(limits[i+2] > .5 + (rect[i+2]-.5)*scale + .04);
      }
    }
  }
  mirrorRegion([0,0,1,1],1,128,64,crop,limits);
  assert.deepEqual([...crop],[0,0,1,1]);
  assert.deepEqual([...limits],[.5/128,.5/64,1-.5/128,1-.5/64]);
});

test('camera turns invalidate the mirror before the narrower axis runs out of image', () => {
  for (const aspect of [.46,.59,1,1.78,2.16]) {
    const y = Math.tan(1.04/2), x = y*aspect, scale = .9;
    const limit = mirrorTurnLimit(x,y,scale);
    const shifts = [x,y].map(tan => scale*Math.tan(Math.atan(tan)+2*Math.asin(limit/2))/tan);
    assert.ok(Math.abs(Math.max(...shifts)-1)<1e-9);
    assert.ok(limit>.02 && limit<.06);
  }
});
