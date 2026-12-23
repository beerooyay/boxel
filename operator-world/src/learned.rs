//! A fixed 32³ local, action-conditioned smoke density emulator. One frame of
//! history and an inflow map are sufficient state for *this network*.
//! Comparisons for reuse always happen after the same u16 quantization.
use crate::{BRICK_VALUES, BrickKey, RenderAtlas, flux::ConservativeField};

const N: usize = 32;
const P: usize = N + 2;
type Rows = [u32; N * N];

#[derive(Clone)]
pub struct Volume {
    padded: Vec<u16>,
    nz: Box<Rows>,
}

fn addr(row: usize, x: usize) -> usize {
    ((row / N + 1) * P + row % N + 1) * P + x + 1
}

impl Volume {
    fn zero() -> Self {
        Self { padded: vec![0; P.pow(3)], nz: Box::new([0; N * N]) }
    }
    pub fn new(values: &[u16]) -> Self {
        assert_eq!(values.len(), N.pow(3));
        let mut v = Self::zero();
        for (row, vals) in values.chunks_exact(N).enumerate() {
            for (x, &a) in vals.iter().enumerate() {
                v.padded[addr(row, x)] = a;
                v.nz[row] |= u32::from(a != 0) << x;
            }
        }
        v
    }
    pub fn samples(&self) -> impl Iterator<Item = u16> + '_ {
        (0..N * N).flat_map(|r| self.padded[addr(r, 0)..addr(r, 0) + N].iter().copied())
    }
}

/// Time multiplex four successive density planes into one Prism snapshot.
/// The active CPU working set is decoded. Storage uses the production codec.
pub fn archive(planes: [&Volume; 4]) -> ConservativeField {
    let blocks = (0..64).map(|i| {
        let [bx, by, bz] = [i % 4, i / 4 % 4, i / 16];
        let mut values = Box::new([0; BRICK_VALUES]);
        for j in 0..512 {
            let k = addr((bz * 8 + j / 64) * N + by * 8 + j / 8 % 8, bx * 8 + j % 8);
            for c in 0..4 {
                values[j * 4 + c] = planes[c].padded[k];
            }
        }
        (BrickKey([bx as i64, by as i64, bz as i64]), values)
    });
    ConservativeField::from_exact_bricks(blocks, true)
}

pub fn restore(snapshot: &ConservativeField) -> [Volume; 4] {
    let mut a = RenderAtlas::default();
    snapshot.render_atlas([0; 3], N, &mut a);
    let mut planes = std::array::from_fn(|_| Volume::zero());
    for (i, &slot) in a.pages.iter().enumerate() {
        if slot == u32::MAX {
            continue;
        }
        for j in 0..512 {
            let row = (i / 16 * 8 + j / 64) * N + i / 4 % 4 * 8 + j / 8 % 8;
            let x = i % 4 * 8 + j % 8;
            for (c, plane) in planes.iter_mut().enumerate() {
                let v = a.values[slot as usize * BRICK_VALUES + j * 4 + c];
                plane.padded[addr(row, x)] = v;
                plane.nz[row] |= u32::from(v != 0) << x;
            }
        }
    }
    planes
}

pub struct SmokeRule {
    weights: [[f32; 16]; 81],
    readout: [f32; 16],
    linear: bool,
    shave: u32,
}

/// A cache is bound to a particular model, seed and action template. The
/// branch method only accepts a replacement sequence of on/off decisions.
pub struct Forecast<'a> {
    rule: &'a SmokeRule,
    frames: Vec<Volume>,
    template: Volume,
    background: Volume,
    edited: Box<Rows>,
    actions: Vec<bool>,
    pub calls: usize,
}

#[derive(Clone, Copy, Debug)]
pub enum Strategy {
    Full,
    Cone,
    Exact,
}

pub struct Branch {
    pub frames: Vec<Volume>,
    pub calls: usize,
    pub changed: usize,
    pub prefix: usize,
}

impl SmokeRule {
    /// Conv3d [16,3,3,3,3], ReLU, Conv3d [1,16,1,1,1], no biases.
    /// A single [1,3,3,3,3] filter gives the fitted affine control.
    pub fn from_weights(values: &[f32]) -> Self {
        assert!(values.len() == 81 || values.len() == 82 * 16);
        assert!(values.iter().all(|v| v.is_finite()));
        let linear = values.len() == 81;
        let mut weights = [[0.; 16]; 81];
        let mut readout = [0.; 16];
        for h in 0..if linear { 1 } else { 16 } {
            for k in 0..81 {
                weights[k][h] = values[h * 81 + k];
            }
            if !linear {
                readout[h] = values[81 * 16 + h];
            }
        }
        Self { weights, readout, linear, shave: 0 }
    }

    /// Truncate recurrent predictions only. Zero is the full reference.
    pub fn shave_low(mut self, bits: u32) -> Self {
        assert!(bits <= 8);
        self.shave = bits;
        self
    }

    #[inline]
    fn infer(&self, old: &Volume, now: &Volume, template: &Volume, i: usize) -> u16 {
        let mut hidden = [0f32; 16];
        let mut k = 0;
        for z in 0..3 {
            for y in 0..3 {
                let start = i - (P * P + P + 1) + z * P * P + y * P;
                for j in start..start + 3 {
                    let x = now.padded[j] as f32;
                    let d = (x - old.padded[j] as f32) * 6.;
                    let u = template.padded[j] as f32;
                    let w = &self.weights;
                    for (h, v) in hidden.iter_mut().enumerate() {
                        *v += x * w[k][h] + d * w[k + 27][h] + u * w[k + 54][h];
                    }
                    k += 1;
                }
            }
        }
        let correction =
            if self.linear { hidden[0] } else { hidden.iter().zip(self.readout).map(|(&v, w)| v.max(0.) * w).sum() };
        let x = now.padded[i] as f32;
        let out = x + 0.65 * (x - old.padded[i] as f32) + correction;
        let floor = template.padded[i];
        ((out.round() as u16).max(floor) >> self.shave) << self.shave
    }

    pub fn forecast(
        &self,
        old: Volume,
        now: Volume,
        template: Volume,
        background: Volume,
        actions: &[bool],
    ) -> Forecast<'_> {
        self.forecast_in([old, now, template, background], actions, &[])
    }

    /// Compute only the final samples requested for each shutdown time.
    /// Never expose incomplete frames through the general Forecast API.
    /// A true 'slice' intersects every active set with the backward cone
    /// of the query. Coordinates are x,y,z in the 32³ grid.
    pub fn shutdown_samples(
        &self,
        seed: [Volume; 4],
        horizon: usize,
        points: &[[usize; 3]],
        strategy: Strategy,
        slice: bool,
    ) -> (Vec<Vec<u16>>, usize) {
        assert!(horizon > 0);
        let indices = points
            .iter()
            .map(|&[x, y, z]| {
                assert!(x < N && y < N && z < N);
                addr(z * N + y, x)
            })
            .collect::<Vec<_>>();
        let mut need = Vec::new();
        if slice {
            let mut last = Box::new([0; N * N]);
            for &[x, y, z] in points {
                last[z * N + y] |= 1 << x;
            }
            need.push(last);
            // Stencil is symmetric and includes the centre. Each dilation
            // therefore covers both input lags for all later requested sites.
            for t in 1..horizon {
                need.push(expand(&need[t - 1], &need[t - 1], None));
            }
            need.reverse();
        }
        let mut actions = vec![true; horizon];
        let keep = self.forecast_in(seed, &actions, &need);
        let mut calls = keep.calls;
        let read = |v: &Volume| indices.iter().map(|&i| v.padded[i]).collect::<Vec<_>>();
        let mut out = Vec::with_capacity(horizon + 1);
        for d in 0..horizon {
            actions[d..].fill(false);
            let branch = keep.branch_in(&actions, strategy, &need);
            calls += branch.calls;
            out.push(read(branch.frames.last().unwrap()));
            actions[d] = true;
        }
        out.push(read(keep.frames.last().unwrap()));
        (out, calls)
    }

    fn forecast_in(
        &self,
        [old, now, template, background]: [Volume; 4],
        actions: &[bool],
        need: &[Box<Rows>],
    ) -> Forecast<'_> {
        let mut edited = Box::new([0u32; N * N]);
        for (r, row) in edited.iter_mut().enumerate() {
            for x in 0..N {
                let i = addr(r, x);
                *row |= u32::from(template.padded[i] != background.padded[i]) << x;
            }
        }
        let mut tape = Forecast {
            background,
            edited,
            rule: self,
            frames: vec![old, now],
            template,
            actions: actions.to_vec(),
            calls: 0,
        };
        for (t, &on) in actions.iter().enumerate() {
            let mut out = Volume::zero();
            let mut active = expand(&tape.frames[t].nz, &tape.frames[t + 1].nz, Some(&tape.source(on).nz));
            restrict(&mut active, need.get(t).map(Box::as_ref));
            tape.calls += tape.compute(&tape.frames[t], &tape.frames[t + 1], on, &active, &mut out);
            tape.frames.push(out);
        }
        tape
    }
}

fn restrict(mask: &mut Rows, need: Option<&Rows>) {
    if let Some(m) = need {
        for (bits, &required) in mask.iter_mut().zip(m.iter()) {
            *bits &= required;
        }
    }
}

/// A radius-one Chebyshev dilation, including corners and zero boundaries.
fn expand(a: &Rows, b: &Rows, c: Option<&Rows>) -> Box<Rows> {
    let mut out = Box::new([0; N * N]);
    for r in 0..N * N {
        let m = a[r] | b[r] | c.map_or(0, |v| v[r]);
        if m == 0 {
            continue;
        }
        let m = m | (m << 1) | (m >> 1);
        let (y, z) = (r % N, r / N);
        for zz in z.saturating_sub(1)..=(z + 1).min(N - 1) {
            for yy in y.saturating_sub(1)..=(y + 1).min(N - 1) {
                out[zz * N + yy] |= m;
            }
        }
    }
    out
}

impl Forecast<'_> {
    fn source(&self, on: bool) -> &Volume {
        if on { &self.template } else { &self.background }
    }
    pub fn output(&self) -> &[Volume] {
        &self.frames[2..]
    }

    fn compute(&self, old: &Volume, now: &Volume, on: bool, active: &Rows, out: &mut Volume) -> usize {
        let mut calls = 0;
        for (r, &mask) in active.iter().enumerate() {
            let mut mask = mask;
            calls += mask.count_ones() as usize;
            while mask != 0 {
                let x = mask.trailing_zeros();
                mask &= mask - 1;
                let i = addr(r, x as usize);
                let v = self.rule.infer(old, now, self.source(on), i);
                out.padded[i] = v;
                out.nz[r] = (out.nz[r] & !(1 << x)) | (u32::from(v != 0) << x);
            }
        }
        calls
    }

    /// Every strategy shares the exact unchanged prefix. Full computes only
    /// stencils that intersect nonzero inputs. Cone bounds influence by
    /// geometry alone. Exact rechecks actual differences after quantization.
    pub fn branch(&self, actions: &[bool], strategy: Strategy) -> Branch {
        self.branch_in(actions, strategy, &[])
    }

    fn branch_in(&self, actions: &[bool], strategy: Strategy, need: &[Box<Rows>]) -> Branch {
        assert_eq!(actions.len(), self.actions.len());
        let prefix = actions.iter().zip(&self.actions).take_while(|(u, v)| u == v).count();
        let mut frames: Vec<Volume> = Vec::with_capacity(actions.len() - prefix);
        let mut calls = 0;
        let mut changed = 0;
        let mut masks = (!matches!(strategy, Strategy::Full)).then(|| (Box::new([0; N * N]), Box::new([0; N * N])));
        for (t, &on) in actions.iter().enumerate().skip(prefix) {
            let prev = |i: usize| if i < 2 + prefix { &self.frames[i] } else { &frames[i - 2 - prefix] };
            let (old, now) = (prev(t), prev(t + 1));
            let mut active = expand(&old.nz, &now.nz, Some(&self.source(on).nz));
            restrict(&mut active, need.get(t).map(Box::as_ref));
            let Some((lag, recent)) = masks.as_mut() else {
                let mut out = Volume::zero();
                calls += self.compute(old, now, on, &active, &mut out);
                frames.push(out);
                continue;
            };
            let mut influence = expand(lag, recent, (on != self.actions[t]).then_some(&self.edited));
            restrict(&mut influence, need.get(t).map(Box::as_ref));
            let base = &self.frames[t + 2];
            let mut out = base.clone();
            for r in 0..N * N {
                // Erase stale predictions even where a newly empty stencil
                // guarantees a zero output without running the network.
                let mut clear = base.nz[r] & influence[r] & !active[r];
                out.nz[r] &= !clear;
                while clear != 0 {
                    let x = clear.trailing_zeros() as usize;
                    clear &= clear - 1;
                    out.padded[addr(r, x)] = 0;
                }
                active[r] &= influence[r];
            }
            calls += self.compute(old, now, on, &active, &mut out);
            if matches!(strategy, Strategy::Exact) {
                for r in 0..N * N {
                    let mut bits = influence[r] & (out.nz[r] | base.nz[r]);
                    let mut diff = 0;
                    while bits != 0 {
                        let x = bits.trailing_zeros();
                        bits &= bits - 1;
                        let i = addr(r, x as usize);
                        diff |= u32::from(out.padded[i] != base.padded[i]) << x;
                    }
                    changed += diff.count_ones() as usize;
                    influence[r] = diff;
                }
            }
            *lag = std::mem::replace(recent, influence);
            frames.push(out);
        }
        Branch { frames, calls, changed, prefix }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn edit_replay_matches_dense_at_edges_and_after_reversal() {
        let mut x = vec![0; N.pow(3)];
        for i in [0, 30, 31, 32, 33, 1023, 1024, 16000, 32767] {
            x[i] = 44000;
        }
        let v = Volume::new(&x);
        let mut w = [0.; 82 * 16];
        w[..81].fill(0.019);
        w[81 * 16] = 0.25;
        let rule = SmokeRule::from_weights(&w);
        let tape = rule.forecast(Volume::zero(), v.clone(), v, Volume::zero(), &[true, false, true, false, true]);
        for actions in [[true, false, true, false, true], [false; 5], [true, false, false, true, false], [true; 5]] {
            let full = tape.branch(&actions, Strategy::Full);
            for mode in [Strategy::Exact, Strategy::Cone] {
                let edit = tape.branch(&actions, mode);
                assert_eq!(edit.prefix, full.prefix);
                for (a, b) in full.frames.iter().zip(&edit.frames) {
                    assert_eq!(a.padded, b.padded);
                    assert_eq!(a.nz, b.nz);
                }
            }
            let mut old = tape.frames[0].clone();
            let mut now = tape.frames[1].clone();
            for (t, &u) in actions.iter().enumerate() {
                let mut next = Volume::zero();
                tape.compute(&old, &now, u, &[u32::MAX; N * N], &mut next);
                let check = if t < full.prefix { &tape.frames[t + 2] } else { &full.frames[t - full.prefix] };
                assert_eq!(next.padded, check.padded);
                assert_eq!(next.nz, check.nz);
                old = now;
                now = next;
            }
        }
        let seed = [tape.frames[0].clone(), tape.frames[1].clone(), tape.template.clone(), tape.background.clone()];
        for points in [vec![[31, 31, 31], [0, 0, 0], [3, 1, 1], [16, 15, 15]], vec![[1, 0, 1]], vec![]] {
            let want = rule.shutdown_samples(seed.clone(), 7, &points, Strategy::Full, false);
            for strategy in [Strategy::Full, Strategy::Cone, Strategy::Exact] {
                let got = rule.shutdown_samples(seed.clone(), 7, &points, strategy, true);
                assert_eq!(got.0, want.0);
                assert!(got.1 <= want.1);
            }
        }
        let s = &tape.frames;
        let replay = restore(&archive([&s[0], &s[1], &s[2], &s[3]]));
        for (a, b) in replay.iter().zip(s) {
            assert_eq!(a.padded, b.padded);
        }
    }
}
