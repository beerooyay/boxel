// Produce the exact same compressed seed and view as examples/sightlines.rs.
// Keep the independent CPU prediction outside the Metal timings.
use boxel_operator_world::{
    flux::ConservativeField,
    learned::{SmokeRule, Strategy, Volume, archive, restore},
};
use std::{
    ffi::{CStr, c_char},
    fs::File,
    io::Read,
    path::Path,
    slice,
};

#[unsafe(no_mangle)]
pub unsafe extern "C" fn load_seed(
    root: *const c_char,
    sid: usize,
    weights: *const f32,
    origin: *mut u32,
    reference: *mut u16,
) -> *mut ConservativeField {
    let root = Path::new(unsafe { CStr::from_ptr(root) }.to_str().unwrap());
    let mut data = vec![0; 16 * 32768 * 2];
    File::open(root.join(format!("{sid}-keep/density.u16"))).unwrap().read_exact(&mut data).unwrap();
    let values: Vec<_> = data.chunks_exact(2).map(|q| u16::from_le_bytes(q.try_into().unwrap())).collect();
    let frame = |t: usize| &values[(t - 1) * 32768..t * 32768];
    let mut background = frame(1).to_vec();
    let mut sum = 0u64;
    let mut xyz = [0u64; 3];
    for (i, v) in background.iter_mut().enumerate() {
        if sid < 200 || (i % 32 < 16 && i / 32 % 32 < 16) {
            for (axis, a) in xyz.iter_mut().enumerate() {
                *a += u64::from(*v) * ((i >> (axis * 5)) % 32) as u64;
            }
            sum += u64::from(*v);
            *v = 0;
        }
    }
    assert!(sum > 0);
    let [x, y, z] = xyz.map(|a| (a as f64 / sum as f64).round_ties_even() as usize);
    assert!((4..=27).contains(&x) && (6..=25).contains(&y) && z + 5 < 32);
    let mut points = Vec::new();
    for k in z + 3..=z + 5 {
        for i in x - 4..=x + 4 {
            for j in y - 6..=y + 6 {
                points.push([i, j, k]);
            }
        }
    }
    let input =
        archive([&Volume::new(frame(15)), &Volume::new(frame(16)), &Volume::new(frame(1)), &Volume::new(&background)]);
    let net = SmokeRule::from_weights(unsafe { slice::from_raw_parts(weights, 1312) });
    let (futures, _) = net.shutdown_samples(restore(&input), 16, &points, Strategy::Full, false);
    unsafe {
        slice::from_raw_parts_mut(origin, 3).copy_from_slice(&points[0].map(|v| v as u32));
        for (d, vals) in futures.iter().enumerate() {
            slice::from_raw_parts_mut(reference.add(351 * d), 351).copy_from_slice(vals);
        }
    }
    Box::into_raw(Box::new(input))
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn write_seed(seed: &ConservativeField, target: *mut u16) {
    let out = unsafe { slice::from_raw_parts_mut(target, 4 * 32768) };
    for (v, samples) in restore(seed).iter().zip(out.chunks_exact_mut(32768)) {
        for (a, b) in samples.iter_mut().zip(v.samples()) {
            *a = b;
        }
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn drop_seed(p: *mut ConservativeField) {
    drop(unsafe { Box::from_raw(p) });
}

// Restore one compressed Prism checkpoint straight into Metal's input planes.
// Skip padded CPU volumes, CPU support masks and the second full volume copy.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn direct_seed(seed: &ConservativeField, target: *mut u16) {
    use boxel_operator_world::{BRICK_VALUES, RenderAtlas};
    let out = unsafe { slice::from_raw_parts_mut(target, 4 * 32768) };
    out.fill(0);
    let mut a = RenderAtlas::default();
    seed.render_atlas([0; 3], 32, &mut a);
    for (page, &slot) in a.pages.iter().enumerate() {
        if slot == u32::MAX {
            continue;
        }
        let base = (page / 16 * 1024 + page / 4 % 4 * 32 + page % 4) * 8;
        let first = slot as usize * BRICK_VALUES;
        for (r, row) in a.values[first..first + BRICK_VALUES].chunks_exact(32).enumerate() {
            let offset = base + (r / 8 * 1024 + r % 8 * 32);
            for c in 0..4 {
                let dst = offset + c * 32768;
                let batch = &mut out[dst..dst + 8];
                for i in 0..8 {
                    batch[i] = row[4 * i + c];
                }
            }
        }
    }
}
