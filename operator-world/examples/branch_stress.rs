//! Break-even controls. Deliberately changing most inputs erases the
//! advantage of local replay. These are runtime fixtures, not smoke truth.
use boxel_operator_world::learned::{SmokeRule, Strategy, Volume};
use std::{fs, hint::black_box, path::Path, time::Instant};

fn main() {
    let args: Vec<_> = std::env::args().collect();
    let w: Vec<_> =
        fs::read(&args[2]).unwrap().chunks_exact(4).map(|v| f32::from_le_bytes(v.try_into().unwrap())).collect();
    let net = SmokeRule::from_weights(&w);
    println!("scene,edit,trial,full_ms,cone_ms,exact_ms,full_calls,cone_calls,exact_calls");
    for sid in 200..210 {
        let bytes = fs::read(Path::new(&args[1]).join(format!("{sid}-keep/density.u16"))).unwrap();
        let values: Vec<_> = bytes.chunks_exact(2).map(|v| u16::from_le_bytes(v.try_into().unwrap())).collect();
        let cell = 32 * 32 * 32;
        let seed = |i| Volume::new(&values[i * cell..(i + 1) * cell]);
        let zero = Volume::new(&vec![0; cell]);
        for kind in ["all_sources_off", "whole_grid_on"] {
            let (base, edit) = if kind == "all_sources_off" {
                (seed(0), zero.clone())
            } else {
                (zero.clone(), Volume::new(&vec![14000; cell]))
            };
            let tape = net.forecast(seed(14), seed(15), base, edit, &[true; 16]);
            let reference = tape.branch(&[false; 16], Strategy::Full);
            for rep in 0..=9 {
                let mut ms = [0.; 3];
                let mut calls = [0; 3];
                for j in 0..3 {
                    let k = (j + rep + sid) % 3;
                    let mode = [Strategy::Full, Strategy::Cone, Strategy::Exact][k];
                    let t = Instant::now();
                    let out = black_box(tape.branch(&[false; 16], mode));
                    ms[k] = t.elapsed().as_secs_f64() * 1000.;
                    calls[k] = out.calls;
                    if rep == 0 {
                        assert_eq!(out.frames.len(), 16);
                        for (a, b) in out.frames.iter().zip(&reference.frames) {
                            assert!(a.samples().eq(b.samples()));
                        }
                    }
                }
                if rep > 0 {
                    let [a, b, c] = ms;
                    let [x, y, z] = calls;
                    println!("{sid},{kind},{rep},{a:.6},{b:.6},{c:.6},{x},{y},{z}");
                }
            }
        }
    }
}
