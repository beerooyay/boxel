use boxel_operator_world::flux::FluxLaw;
use std::{hint::black_box, time::Instant};

unsafe extern "C" {
    fn prism_exchange_pairs_c(data: *mut u16, n: usize, slopes: *const u16, prefix: *const u16);
}

fn target(d: u16) -> u16 {
    let x = f64::from(d);
    (0.08 * x + 0.32 * x * x / (x + 8000.0)) as u16
}
fn main() {
    let training: Vec<_> = (0..=65535u16).step_by(67).map(|d| (d, target(d))).collect();
    let learned = FluxLaw::fit(&training);
    let numerator: f64 = training.iter().map(|&(x, y)| f64::from(x) * f64::from(y) * 256.0).sum();
    let denominator: f64 = training.iter().map(|&(x, _)| f64::from(x).powi(2)).sum();
    let baseline = FluxLaw::projected([(numerator / denominator).round() as u16; 16]);
    eprintln!("learned slopes: {:?}; linear slope: {}", learned.slopes(), baseline.slopes()[0]);
    for (name, law) in [("learned", &learned), ("linear", &baseline)] {
        let errors: Vec<_> =
            (0..=65535u16).filter(|d| d % 67 != 0).map(|d| target(d).abs_diff(law.magnitude(d))).collect();
        eprintln!(
            "{name} held-out MAE {:.3}, max {} ({} gradients)",
            errors.iter().map(|&v| f64::from(v)).sum::<f64>() / errors.len() as f64,
            errors.iter().max().unwrap(),
            errors.len()
        );
    }
    let mut seed = 1729u64;
    let input: Vec<u16> = (0..2_000_000)
        .map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed as u16
        })
        .collect();
    let mut expected = input.clone();
    learned.exchange_pairs(&mut expected);
    println!("trial,backend,pairs,ms");
    for trial in 0..24 {
        for backend in (0..3).map(|i| (trial + i) % 3) {
            let mut values = input.clone();
            let start = Instant::now();
            match backend {
                0 => learned.exchange_pairs(black_box(&mut values)),
                1 => learned.exchange_pairs_praetor(black_box(&mut values)),
                _ => unsafe {
                    prism_exchange_pairs_c(
                        black_box(values.as_mut_ptr()),
                        values.len() / 2,
                        learned.slopes().as_ptr(),
                        learned.prefix().as_ptr(),
                    )
                },
            }
            let elapsed = start.elapsed().as_secs_f64() * 1000.0;
            assert_eq!(values, expected);
            if trial >= 3 {
                println!("{trial},{},1000000,{elapsed:.6}", ["rust", "praetor", "c"][backend]);
            }
        }
    }
}
