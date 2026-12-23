use boxel_operator_world::{
    AEROSOL, CHANNELS, HEAT, LIGHT, MOISTURE,
    flux::{ConservativeField, FluxLaw},
    optics::{Interval, OpticalLaw, Q},
};
use std::time::Instant;

const SIDE: i64 = 48;

fn main() {
    let laws =
        std::array::from_fn(|channel| FluxLaw::projected(std::array::from_fn(|i| (24 + 5 * i + channel * 8) as u16)));
    let mut fields = [0, 64, 512].map(ConservativeField::new);
    for z in -8i64..8 {
        for y in -6i64..6 {
            for x in -8i64..8 {
                let radius = x * x + z * z + 2 * y * y;
                if radius >= 81 {
                    continue;
                }
                for (c, v) in [(AEROSOL, 640), (MOISTURE, 510), (HEAT, 410), (LIGHT, 750)] {
                    let amount = ((81 - radius) * v).min(65535) as u16;
                    for field in &mut fields {
                        assert_eq!(field.deposit([x, y, z], c, amount), amount);
                    }
                }
            }
        }
    }
    let totals = fields[0].totals();
    for _ in 0..8 {
        for field in &mut fields {
            field.step(&laws);
            assert_eq!(field.totals(), totals);
        }
    }
    let mut extinction = [0; CHANNELS];
    extinction[AEROSOL] = 100;
    extinction[MOISTURE] = 24;
    let mut source = [[0; CHANNELS]; 3];
    for (c, (h, l)) in [(48000, 35000), (20000, 40000), (5000, 48000)].into_iter().enumerate() {
        source[c][HEAT] = h;
        source[c][LIGHT] = l;
    }
    let law = OpticalLaw::new(extinction, source);
    let background = [Q * 3 / 10, Q * 4 / 10, Q * 6 / 10];
    let count = SIDE.pow(3) as usize;
    let states: Vec<Vec<[u16; CHANNELS]>> = fields
        .iter()
        .map(|field| {
            let mut samples = Vec::with_capacity(count);
            for z in -SIDE / 2..SIDE / 2 {
                for x in -SIDE / 2..SIDE / 2 {
                    for y in (-SIDE / 2..SIDE / 2).rev() {
                        samples.push(std::array::from_fn(|c| field.sample([x, y, z], c)));
                    }
                }
            }
            samples
        })
        .collect();
    let mut reference = Vec::new();
    let start = Instant::now();
    for ray in states[0].chunks_exact(SIDE as usize) {
        reference.push(ray.iter().fold(background, |behind, &state| law.segment(state).over(behind)));
    }
    let exact_ms = start.elapsed().as_secs_f64() * 1000.;
    println!(
        "tolerance,state_bound,packed_payload_bytes,resident_bricks,rays,covered_rays,max_actual_rgb_error,max_interval_width,mean_max_width,rays_within_1pct_width,exact_composite_ms,adaptive_and_interval_ms"
    );
    for (i, field) in fields.iter().enumerate() {
        let mut covered = 0;
        let mut max_actual = 0;
        let mut max_width = 0;
        let mut total_width = 0;
        let mut narrow = 0;
        let start = Instant::now();
        for (ray, target) in states[i].chunks_exact(SIDE as usize).zip(&reference) {
            let (actual, bounds) =
                ray.iter().fold((background, background.map(|v| Interval::new(v, v))), |(behind, bounds), &state| {
                    (law.segment(state).over(behind), law.bounded(state, field.bound()).over(bounds))
                });
            if bounds.iter().zip(target).all(|(b, &v)| b.contains(v)) {
                covered += 1;
            }
            let width = bounds.iter().map(|b| b.width()).max().unwrap();
            max_width = max_width.max(width);
            total_width += u64::from(width);
            narrow += usize::from(width <= Q / 100);
            max_actual = max_actual.max(actual.into_iter().zip(target).map(|(a, b)| a.abs_diff(*b)).max().unwrap());
        }
        let elapsed = start.elapsed().as_secs_f64() * 1000.;
        let rays = reference.len();
        assert_eq!(covered, rays);
        if i == 0 {
            assert_eq!(max_actual, 0);
            assert_eq!(max_width, 0);
        }
        println!(
            "{},{},{},{},{rays},{covered},{max_actual},{max_width},{:.2},{narrow},{exact_ms:.4},{elapsed:.4}",
            [0, 64, 512][i],
            field.bound(),
            field.payload_bytes(),
            field.resident(),
            total_width as f64 / rays as f64
        );
    }
}
