//! Emit native full-volume forecasts for one history, in order 0..=16.
//! The process has only three observed planes, the model and a multiplicity bit.
use boxel_operator_world::learned::{SmokeRule, Strategy, Volume};
use std::{
    env, fs,
    io::{self, Read, Write},
};

const N: usize = 32 * 32 * 32;
fn main() {
    let args: Vec<_> = env::args().collect();
    let weights = fs::read(&args[1]).unwrap();
    assert_eq!(weights.len(), 4 * 1312);
    let weights: Vec<_> = weights.chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
    let rule = SmokeRule::from_weights(&weights);
    let multi = args[2].parse::<bool>().unwrap();
    let all_frames = args[3].parse::<bool>().unwrap();
    let mut inputs = vec![];
    io::stdin().read_to_end(&mut inputs).unwrap();
    assert_eq!(inputs.len(), 3 * N * 2);
    let planes: Vec<_> = inputs.chunks_exact(2).map(|b| u16::from_le_bytes(b.try_into().unwrap())).collect();
    let mut off = planes[..N].to_vec();
    for (i, v) in off.iter_mut().enumerate() {
        if !multi || (i / 32 % 32 < 16 && i % 32 < 16) {
            *v = 0;
        }
    }
    let keep = rule.forecast(
        Volume::new(&planes[N..2 * N]),
        Volume::new(&planes[2 * N..]),
        Volume::new(&planes[..N]),
        Volume::new(&off),
        &[true; 16],
    );
    let mut out = io::BufWriter::new(io::stdout().lock());
    for d in 0..=16 {
        let mut actions = [true; 16];
        actions[d..].fill(false);
        let branch = keep.branch(&actions, Strategy::Full);
        assert_eq!(branch.prefix, d);
        let frames = keep.output()[..d].iter().chain(branch.frames.iter());
        for frame in frames.skip(if all_frames { 0 } else { 15 }) {
            let bytes: Vec<_> = frame.samples().flat_map(u16::to_le_bytes).collect();
            out.write_all(&bytes).unwrap();
        }
    }
    out.flush().unwrap();
}
