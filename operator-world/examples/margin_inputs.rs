//! Q16 optical and temporal test data. Exported samples are nearest/latest first.
use boxel_operator_world::optics::{SensorSegment, reaches};
use std::{
    env,
    fs::{self, File},
    io::{BufWriter, Write},
    path::Path,
};
const SIDE: usize = 512;

fn to_bytes(data: impl Iterator<Item = u16>) -> Vec<u8> {
    data.flat_map(u16::to_le_bytes).collect()
}
struct Batch {
    n: usize,
    depth: usize,
    code: Vec<u8>,
    value: Vec<u16>,
    background: Vec<u16>,
}
impl Batch {
    fn new(n: usize, depth: usize) -> Self {
        Self { n, depth, code: vec![0; n * depth], value: vec![0; n * depth], background: vec![0; n] }
    }
    fn save(&self, path: &Path, name: &str, cut: u16, constant: u8, ties: bool) {
        let mut file = BufWriter::new(File::create(path.join(format!("{name}.bin"))).unwrap());
        let lut: [u32; 256] = std::array::from_fn(|i| (65536. * (-(i as f64) / 32.).exp()).floor() as u32);
        for k in [self.n as u32, self.depth as u32, u32::from(constant)].into_iter().chain(lut) {
            file.write_all(&k.to_le_bytes()).unwrap();
        }
        let mut counts = vec![0usize; self.depth + 1];
        let (mut trimmed, mut hits, mut active, mut high_resolved) = (0, 0, 0, 0);
        let mut ray = Vec::with_capacity(self.depth);
        for i in 0..self.n {
            let bg = self.background[i];
            let mut lo = self.depth;
            let mut hi = 0;
            ray.clear();
            let mut approx = bg;
            for k in 0..self.depth {
                let j = k * self.n + i;
                let id = if constant > 0 { constant } else { self.code[j] };
                let t = lut[id as usize];
                if id > 0 {
                    lo = lo.min(k);
                    hi = k + 1;
                }
                ray.push(SensorSegment::new(t, self.value[j]));
            }
            if hi == 0 {
                lo = 0;
            } else {
                active += 1;
            }
            let truth = ray.iter().rev().fold(bg, |x, v| v.over(x));
            for k in (lo..hi).rev() {
                let j = k * self.n + i;
                let id = if constant > 0 { constant } else { self.code[j] };
                approx = SensorSegment::new(lut[id as usize], self.value[j] & 0xff00).over(approx);
            }
            assert!(truth >= approx && truth - approx <= 255);
            let target = if ties { truth } else { cut };
            high_resolved += usize::from(approx >= target || approx.saturating_add(255) < target);
            let (hit, used) = reaches(ray[lo..hi].iter().copied(), bg, target);
            assert_eq!(hit, truth >= target);
            hits += usize::from(hit);
            counts[used] += 1;
            trimmed += hi - lo;
            for value in [bg, target, lo as u16, hi as u16, truth, used as u16] {
                file.write_all(&value.to_le_bytes()).unwrap();
            }
        }
        if constant == 0 {
            file.write_all(&self.code).unwrap();
        }
        for slice in self.value.chunks(self.n) {
            file.write_all(&to_bytes(slice.iter().copied())).unwrap();
        }
        let total: usize = counts.iter().enumerate().map(|(i, n)| i * n).sum();
        println!("{name},{},{},{active},{hits},{trimmed},{total},{high_resolved}", self.n, self.depth);
        fs::write(
            path.join(format!("{name}.hist")),
            counts.iter().map(ToString::to_string).collect::<Vec<_>>().join(",") + "\n",
        )
        .unwrap();
    }
}

fn smoke(root: &Path) -> Batch {
    let mut batch = Batch::new(20 * 32 * 32 * 32, 32);
    for (scene, sid) in (120..130).chain(220..230).enumerate() {
        let v = fs::read(root.join(format!("{sid}-keep/density.u16"))).unwrap();
        assert_eq!(v.len(), 2 * 32usize.pow(4));
        for f in 0..32 {
            for z in 0..32 {
                for x in 0..32 {
                    let i = ((scene * 32 + f) * 32 + z) * 32 + x;
                    batch.background[i] = (8000 + z * 1300 + x * 230) as u16;
                    for y in 0..32 {
                        let j = 2 * (((f * 32 + z) * 32 + y) * 32 + x);
                        let density = u16::from_le_bytes([v[j], v[j + 1]]) as usize;
                        let at = y * batch.n + i;
                        batch.code[at] = (density * 64 / 65536) as u8;
                        batch.value[at] = (12000 + 800 * z + 350 * y + density / 4) as u16;
                    }
                }
            }
        }
    }
    batch
}
fn weather(phase: f64) -> Batch {
    // Many overlapping rain fronts provide exogenous u16 forcing. The
    // reservoir update itself is a scalar blend at each world location.
    let n = SIDE * SIDE;
    let mut b = Batch::new(n, 256);
    for y in 0..SIDE {
        for x in 0..SIDE {
            b.background[y * SIDE + x] = ((x * 97 + y * 231) % 65536) as u16;
        }
    }
    for j in 0..b.depth {
        let t = (b.depth - 1 - j) as f64;
        let layer = &mut b.value[j * n..(j + 1) * n];
        layer.fill(7000);
        for i in 0..18 {
            let r = 62 + (i * 41) % 100;
            let cx = 256 + (310. * (i as f64 * 2.65 + t * 0.011 + phase).sin()) as i32;
            let cy = 256 + (290. * (i as f64 * 4.92 + t * 0.017 - phase).cos()) as i32;
            for y in (cy - r).max(0)..(cy + r).min(SIDE as i32) {
                for x in (cx - r).max(0)..(cx + r).min(SIDE as i32) {
                    let h = (r * r - (x - cx).pow(2) - (y - cy).pow(2)).max(0);
                    let deposit = (52000 * h / (r * r)) as u16;
                    let v = &mut layer[y as usize * SIDE + x as usize];
                    *v = v.saturating_add(deposit);
                }
            }
        }
    }
    b
}
fn main() {
    let args: Vec<_> = env::args().collect();
    let out = Path::new(&args[2]);
    fs::create_dir_all(out).unwrap();
    println!("case,queries,depth,active,hits,span_reads,inverse_reads,high_only");
    if args[1] == "--validation" {
        for (j, phase) in [0.7, 1.4, 2.1].into_iter().enumerate() {
            weather(phase).save(out, &format!("phase{j}"), 45875, 4, false);
        }
        return;
    }
    let b = smoke(Path::new(&args[1]));
    b.save(out, "smoke", 32768, 0, false);
    // Stack eight different source scenes. Stride by two scenes to keep the
    // same frame and pixel coordinates through depth. Synthetic, not a bake.
    let mut stacked = Batch::new(b.n, 256);
    stacked.background.clone_from(&b.background);
    for block in 0..8 {
        for y in 0..32 {
            let dst = (block * 32 + y) * b.n;
            for i in 0..b.n {
                let src = y * b.n + (i + block * 2 * 32768) % b.n;
                stacked.value[dst + i] = b.value[src];
                stacked.code[dst + i] = b.code[src];
            }
        }
    }
    stacked.save(out, "stack", 32768, 0, false);
    drop(stacked);
    let wet = weather(0.);
    for (name, id, tie) in [("slow", 1, false), ("rain", 4, false), ("fast", 16, false), ("ties", 4, true)] {
        wet.save(out, name, 45875, id, tie);
    }
}
