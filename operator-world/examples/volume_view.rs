//! Render the actual four-channel state using a continuous, trilinear volume
//! sampler. The same camera and transfer function are used for both states.
use boxel_operator_world::*;
use std::{
    fs::File,
    io::{BufWriter, Write},
    path::Path,
};

const N: usize = 64;
const ORIGIN: i64 = -32;
type Vec3 = [f64; 3];
fn add(a: Vec3, b: Vec3) -> Vec3 {
    std::array::from_fn(|i| a[i] + b[i])
}
fn scale(a: Vec3, s: f64) -> Vec3 {
    a.map(|v| v * s)
}
fn dot(a: Vec3, b: Vec3) -> f64 {
    (0..3).map(|i| a[i] * b[i]).sum()
}
fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn normalize(v: Vec3) -> Vec3 {
    scale(v, 1. / dot(v, v).sqrt())
}
fn cube_index(x: usize, y: usize, z: usize) -> usize {
    (z * N + y) * N + x
}
fn points(t: f64) -> Vec3 {
    let u = 1. - t;
    let p = [[-15., -5., -9.], [-17., 15., 2.], [13., 13., -8.], [15., -3., 8.]];
    std::array::from_fn(|i| {
        u * u * u * p[0][i] + 3. * u * u * t * p[1][i] + 3. * u * t * t * p[2][i] + t * t * t * p[3][i]
    })
}
fn deposit(world: &mut Sparse, p: Vec3, amounts: [u16; 4], radius: f64) {
    let mut events = Vec::new();
    let c = p.map(|v| v.round() as i64);
    let r = radius.ceil() as i64;
    for z in c[2] - r..=c[2] + r {
        for y in c[1] - r..=c[1] + r {
            for x in c[0] - r..=c[0] + r {
                let d = ((x as f64 - p[0]).powi(2) + (y as f64 - p[1]).powi(2) + (z as f64 - p[2]).powi(2)).sqrt();
                if d > radius {
                    continue;
                }
                let w = (1. - (d / radius).powi(2)).powi(2);
                for (i, &v) in amounts.iter().enumerate() {
                    events.push(([x, y, z], i, (f64::from(v) * w).round() as u16));
                }
            }
        }
    }
    world.deposit_many(events);
}
fn snapshot(world: &Sparse) -> Vec<[f32; 4]> {
    let mut out = vec![[0.; 4]; N * N * N];
    for z in 0..N {
        for y in 0..N {
            for x in 0..N {
                out[cube_index(x, y, z)] = std::array::from_fn(|c| {
                    world.sample([x as i64 + ORIGIN, y as i64 + ORIGIN, z as i64 + ORIGIN], c) as f32 / 65535.
                });
            }
        }
    }
    out
}
fn sample(data: &[[f32; 4]], p: Vec3) -> [f64; 4] {
    let q = p.map(|x| x - ORIGIN as f64);
    let b = q.map(|v| v.floor() as i64);
    if b.iter().any(|&v| v < 0 || v >= N as i64 - 1) {
        return [0.; 4];
    }
    let f = std::array::from_fn::<_, 3, _>(|i| q[i] - b[i] as f64);
    let mut out = [0.; 4];
    for z in 0..2 {
        for y in 0..2 {
            for x in 0..2 {
                let w =
                    [x, y, z].iter().enumerate().map(|(i, &v)| if v == 1 { f[i] } else { 1. - f[i] }).product::<f64>();
                let v = data[cube_index(b[0] as usize + x, b[1] as usize + y, b[2] as usize + z)];
                for c in 0..4 {
                    out[c] += w * f64::from(v[c]);
                }
            }
        }
    }
    out
}
fn terrain_distance(p: Vec3, rocks: &[&Capsule]) -> f64 {
    rocks.iter().map(|rock| rock.distance(p)).fold(p[1] + 8.5, f64::min)
}
fn surface_shade(p: Vec3, eye: Vec3, data: &[[f32; 4]], rocks: &[&Capsule]) -> [f64; 3] {
    let normal = normalize(std::array::from_fn(|axis| {
        let mut a = p;
        let mut b = p;
        a[axis] += 0.06;
        b[axis] -= 0.06;
        terrain_distance(a, rocks) - terrain_distance(b, rocks)
    }));
    let sun = normalize([-0.55, 0.8, 0.35]);
    let mut shadow: f64 = 1.0;
    let mut t = 0.2;
    for _ in 0..30 {
        let d = terrain_distance(add(add(p, scale(normal, 0.12)), scale(sun, t)), rocks);
        if d < 0.06 {
            shadow = 0.0;
            break;
        }
        shadow = shadow.min(6. * d / t);
        t += d.clamp(0.12, 1.5);
        if t > 30. {
            break;
        }
    }
    let [heat, wet, light, _] = sample(data, p);
    let diffuse = dot(normal, sun).max(0.) * shadow;
    let half = normalize(add(sun, eye));
    let specular = dot(normal, half).max(0.).powf(12. + wet * 60.) * (0.04 + wet * 0.32) * shadow;
    let grain = (p[0] * 2.9 + p[2] * 1.3 + p[1] * 0.4).sin() * (p[2] * 3.9 - p[1] * 2.7).sin();
    let rock = rocks.iter().any(|r| r.distance(p) < 0.20);
    let color = if rock { [0.20, 0.145, 0.105] } else { [0.037, 0.046, 0.053] };
    std::array::from_fn(|i| {
        color[i] * (0.85 + grain * 0.11) * (1. - wet * 0.40) * (0.24 + diffuse * 0.76)
            + specular
            + heat * [0.25, 0.055, 0.006][i]
            + light * [0.04, 0.12, 0.19][i]
    })
}
fn render(data: &[[f32; 4]], rocks: &[&Capsule], path: &Path) -> std::io::Result<()> {
    let (width, height) = (800, 460);
    let mut file = BufWriter::new(File::create(path)?);
    write!(file, "P6\n{width} {height}\n255\n")?;
    let eye = normalize([0.63, 0.29, 1.]);
    let right = normalize(cross([0., 1., 0.], eye));
    let up = cross(eye, right);
    let step = 0.55;
    let span = 46.;
    for y in 0..height {
        for x in 0..width {
            let u = (x as f64 + 0.5 - width as f64 / 2.) * span / width as f64;
            let v = (height as f64 / 2. - y as f64 - 0.5) * span / width as f64;
            let base = add(add(scale(right, u), scale(up, v)), [0., 3., 0.]);
            let mut ray = add(base, scale(eye, 48.));
            let mut trans = 1.;
            let mut col = [0.; 3];
            for _ in 0..175 {
                if terrain_distance(ray, rocks) < 0.06 {
                    // Refine the surface hit against the same vector geometry
                    // that assigned the solid material's operator.
                    let mut lo = 0.0;
                    let mut hi = step;
                    for _ in 0..7 {
                        let mid = (lo + hi) * 0.5;
                        if terrain_distance(add(ray, scale(eye, mid)), rocks) < 0.06 {
                            lo = mid;
                        } else {
                            hi = mid;
                        }
                    }
                    let hit = add(ray, scale(eye, lo));
                    let shaded = surface_shade(hit, eye, data, rocks);
                    for c in 0..3 {
                        col[c] += trans * shaded[c];
                    }
                    trans = 0.;
                    break;
                }
                let [heat, wet, light, fog] = sample(data, ray);
                let density = heat * 0.32 + wet * 0.65 + light * 0.16 + fog * 1.4;
                if density > 0.0 {
                    let alpha = 1. - (-density * step * 2.8).exp();
                    let inv = 1. / (density + 1e-12);
                    let color = [
                        (heat * 1.25 + wet * 0.03 + light * 0.38 + fog * 0.22) * inv,
                        (heat * 0.30 + wet * 0.49 + light * 0.83 + fog * 0.42) * inv,
                        (heat * 0.025 + wet * 0.68 + light * 1.05 + fog * 0.56) * inv,
                    ];
                    for c in 0..3 {
                        col[c] += trans * alpha * color[c];
                    }
                    trans *= 1. - alpha;
                    if trans < 0.002 {
                        break;
                    }
                }
                ray = add(ray, scale(eye, -step));
            }
            let halo = (-0.0024 * (u * u + v * v)).exp();
            let background = [0.010 + halo * 0.017, 0.014 + halo * 0.023, 0.022 + halo * 0.037];
            let rgb: [u8; 3] = std::array::from_fn(|c| {
                let linear = col[c] + trans * background[c];
                let mapped = 1. - (-linear * 1.15).exp();
                (mapped.powf(1. / 2.2) * 255.).round().clamp(0., 255.) as u8
            });
            file.write_all(&rgb)?;
        }
    }
    Ok(())
}
fn main() {
    let output = std::env::args().nth(1).expect("output directory");
    let out = Path::new(&output);
    std::fs::create_dir_all(out).unwrap();
    let mut layout = Layout::new(0);
    layout.cubic([[-15., -5., -9.], [-17., 15., 2.], [13., 13., -8.], [15., -3., 8.]], 3.4, 0.1, 1).unwrap();
    layout.push(Capsule::new([-15., -6., -9.], [-4., -6., -3.], 3.4, 2).unwrap());
    layout.push(Capsule::new([10., -7., 7.], [15., -5., 9.], 3.0, 2).unwrap());
    layout.push(Capsule::new([2., -8., -3.], [2., -5., -3.], 2.5, 2).unwrap());
    let bank = Bank::new(&[
        Operator::medium([0.2, 0.5, 0.1], 11, 18, 23, 10, 8).unwrap(),
        Operator::medium([1., 0.3, -0.4], 8, 52, 24, 15, 14).unwrap(),
        Operator::medium([-0.1, 1., 0.1], 10, 23, 32, 20, 22).unwrap(),
    ])
    .unwrap();
    let mut exact = Sparse::exact();
    let mut shaved = Sparse::new(512);
    let mut focused = Sparse::new(512);
    for frame in 0..60 {
        // Slowly advect a light/moisture emitter along the vector path; a fixed
        // warm source interacts with the transported moisture underneath it.
        let t = frame as f64 / 59.;
        let p = points(t);
        for world in [&mut exact, &mut shaved, &mut focused] {
            deposit(world, p, [11000, 39000, 65000, 8000], 2.8);
            deposit(world, points((t + 0.22).min(1.)), [53000, 12000, 15000, 3000], 2.3);
            if frame % 3 == 0 {
                deposit(world, [-11., -4., -7.], [55000, 36000, 24000, 4000], 3.0);
            }
        }
        exact.step(&layout, &bank).unwrap();
        shaved.step(&layout, &bank).unwrap();
        // Keep more evidence near the authored/visible scene without forcing
        // the same precision on peripheral bricks.
        focused
            .step_with_precision(&layout, &bank, |key| {
                let centre = key.origin().map(|v| v as f64 + 3.5);
                let d = ((centre[0] - 4.).powi(2) + (centre[1] - 2.).powi(2) + (centre[2] - 1.).powi(2)).sqrt();
                if d < 20. { 8 } else { u16::MAX }
            })
            .unwrap();
    }
    let a = snapshot(&exact);
    let b = snapshot(&shaved);
    let c = snapshot(&focused);
    let max_err = a.iter().zip(&b).flat_map(|(x, y)| (0..4).map(move |c| (x[c] - y[c]).abs())).fold(0.0_f32, f32::max);
    assert!(max_err <= f32::from(shaved.bound()) / 65535. + 1e-6);
    let rocks: Vec<_> = layout.shapes().iter().filter(|s| s.material_id() == 2).collect();
    render(&a, &rocks, &out.join("volume-exact.ppm")).unwrap();
    render(&b, &rocks, &out.join("volume-adaptive.ppm")).unwrap();
    render(&c, &rocks, &out.join("volume-focused.ppm")).unwrap();
    let focused_error =
        a.iter().zip(&c).flat_map(|(x, y)| (0..4).map(move |c| (x[c] - y[c]).abs())).fold(0.0_f32, f32::max);
    assert!(focused_error <= f32::from(focused.bound()) / 65535. + 1e-6);
    println!(
        "focused bound={}, observed normalized error={focused_error:.7}, bricks={}, payload={}",
        focused.bound(),
        focused.resident(),
        focused.payload_bytes()
    );
    println!(
        "final bound={}, observed normalized error={max_err:.7}, exact bricks={}, adaptive bricks={}, exact payload={}, adaptive payload={}",
        shaved.bound(),
        exact.resident(),
        shaved.resident(),
        exact.payload_bytes(),
        shaved.payload_bytes()
    );
}
