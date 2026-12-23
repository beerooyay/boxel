//! Decision-only forecast. Only the unedited history and the learned weights
//! are available to this executable. Ground truth is scored independently.
use boxel_operator_world::learned::{SmokeRule, Strategy, Volume, archive, restore};
use std::{fs, hint::black_box, io::Write, path::Path, time::Instant};

fn view(source: &[u16], bg: &[u16]) -> Vec<[usize; 3]> {
    let mut w = 0u64;
    let mut coord = [0u64; 3];
    for (i, (&a, &b)) in source.iter().zip(bg).enumerate() {
        let d = (a - b) as u64;
        w += d;
        for (axis, tot) in coord.iter_mut().enumerate() {
            *tot += d * ((i >> (5 * axis)) % 32) as u64;
        }
    }
    assert!(w > 0);
    let [x, y, z] = coord.map(|v| (v as f64 / w as f64).round_ties_even() as usize);
    assert!((4..=27).contains(&x) && (6..=25).contains(&y) && z + 5 < 32);
    let mut pts = Vec::new();
    for k in z + 3..=z + 5 {
        for i in x - 4..=x + 4 {
            for j in y - 6..=y + 6 {
                pts.push([i, j, k]);
            }
        }
    }
    pts
}

fn opacity(v: &[u16]) -> f64 {
    assert_eq!(v.len(), 351);
    v.chunks_exact(13)
        .map(|ray| {
            let sum = ray.iter().map(|&x| u32::from(x)).sum::<u32>();
            1. - (-0.35 * sum as f64 / 65535.).exp()
        })
        .sum::<f64>()
        / 27.
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    let root = Path::new(&args[1]);
    let weights = Path::new(&args[2]);
    let mut times = fs::File::create(&args[3]).unwrap();
    writeln!(times, "sid,model,bits,trial,method,sliced,ms,calls").unwrap();
    println!("sid,model,bits,delay,opacity_pred");
    for sid in (110..120).chain(210..220) {
        use std::io::Read;
        let mut raw = vec![0; 16 * 32768 * 2];
        fs::File::open(root.join(format!("{sid}-keep/density.u16"))).unwrap().read_exact(&mut raw).unwrap();
        let samples: Vec<_> = raw.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect();
        let frame = |t: usize| &samples[(t - 1) * 32768..t * 32768];
        let mut off = frame(1).to_vec();
        for (i, x) in off.iter_mut().enumerate() {
            if sid < 200 || (i % 32 < 16 && i / 32 % 32 < 16) {
                *x = 0;
            }
        }
        let points = view(frame(1), &off);
        let seed =
            archive([&Volume::new(frame(15)), &Volume::new(frame(16)), &Volume::new(frame(1)), &Volume::new(&off)]);
        for (name, file, bits) in [
            ("linear", "linear-43", 16),
            ("net-43", "net-43", 12),
            ("net-43", "net-43", 10),
            ("net-43", "net-43", 8),
            ("net-43", "net-43", 16),
        ] {
            let weights: Vec<f32> = fs::read(weights.join(format!("{file}.f32")))
                .unwrap()
                .chunks_exact(4)
                .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
                .collect();
            let net = SmokeRule::from_weights(&weights).shave_low(16 - bits);
            let modes = [Strategy::Full, Strategy::Cone, Strategy::Exact];
            let reference = net.shutdown_samples(restore(&seed), 16, &points, Strategy::Full, false).0;
            let trials = if bits == 16 && name == "net-43" { 12 } else { 0 };
            for rep in 0..=trials {
                for j in 0..6 {
                    let idx = (j + sid + rep) % 6;
                    let method = modes[idx % 3];
                    let sliced = idx >= 3;
                    let start = Instant::now();
                    let (v, calls) = net.shutdown_samples(restore(&seed), 16, &points, method, sliced);
                    let score: Vec<_> = v.iter().map(|x| opacity(x)).collect();
                    black_box(&score);
                    let ms = start.elapsed().as_secs_f64() * 1000.;
                    assert_eq!(v, reference, "query mismatch {sid} {method:?} {sliced}");
                    if rep > 0 {
                        writeln!(times, "{sid},{name},{bits},{rep},{method:?},{sliced},{ms:.6},{calls}").unwrap();
                    }
                    if rep == 0 && sliced && matches!(method, Strategy::Exact) {
                        for (d, p) in score.iter().enumerate() {
                            println!("{sid},{name},{bits},{d},{p}");
                        }
                    }
                }
            }
        }
    }
}
