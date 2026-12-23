//! Exact storage controls on the same sparse atlas as spatial_precision.
//! Build with zfp_run.sh. Use the production encoder without exposing internals.
use std::{ffi::c_void, fs, path::Path};

#[path = "../../src/compact.rs"]
mod compact;
use compact::CompactBrick;
mod zfp_timing;

const BRICK_CELLS: usize = 512;
const CHANNELS: usize = 4;
const BRICK_VALUES: usize = CHANNELS * BRICK_CELLS;
const RAW: usize = 2 * BRICK_VALUES;
type Brick = [u16; BRICK_VALUES];

unsafe extern "C" {
    fn prism_start() -> *mut c_void;
    fn prism_stop(w: *mut c_void);
    fn prism_encode(w: *mut c_void, input: *const u16, zero: i32, dst: *mut u8, limit: usize) -> usize;
    fn prism_decode(w: *mut c_void, src: *const u8, len: usize, zero: i32, dst: *mut u16);
    fn ZSTD_compressBound(len: usize) -> usize;
    fn ZSTD_compress(dst: *mut u8, cap: usize, src: *const u8, len: usize, level: i32) -> usize;
    fn ZSTD_decompress(dst: *mut u8, cap: usize, src: *const u8, len: usize) -> usize;
    fn ZSTD_isError(code: usize) -> u32;
    fn ZSTD_versionNumber() -> u32;
}

fn zstd(input: &[u8], level: i32) -> usize {
    // Only valid, freshly produced frames reach the decoder. Errors are fatal.
    unsafe {
        let mut out = vec![0; ZSTD_compressBound(input.len())];
        let n = ZSTD_compress(out.as_mut_ptr(), out.len(), input.as_ptr(), input.len(), level);
        assert_eq!(ZSTD_isError(n), 0);
        let mut check = vec![0; input.len()];
        assert_eq!(ZSTD_decompress(check.as_mut_ptr(), check.len(), out.as_ptr(), n), input.len());
        assert_eq!(check, input);
        n
    }
}

fn zfp(w: *mut c_void, input: &Brick, zero: i32) -> usize {
    let mut tmp = [0u8; 16384];
    let mut check = [0u16; BRICK_VALUES];
    unsafe {
        let n = prism_encode(w, input.as_ptr(), zero, tmp.as_mut_ptr(), tmp.len());
        prism_decode(w, tmp.as_ptr(), n, zero, check.as_mut_ptr());
        assert_eq!(input, &check);
        n
    }
}

fn prism(input: &Brick, raw: &[u8], slot: u32) -> Vec<u8> {
    let packed = CompactBrick::encode(input);
    let mut record = Vec::new();
    record.extend_from_slice(&u32::from(packed.is_some()).to_le_bytes());
    record.extend_from_slice(&slot.to_le_bytes());
    if let Some(packed) = packed {
        assert_eq!(input, packed.decode().as_ref());
        for (i, v) in input.iter().enumerate() {
            assert_eq!(packed.read(i), *v);
        }
        packed.append(&mut record);
        assert_eq!(record.len(), 8 + packed.bytes());
    } else {
        record.extend_from_slice(raw);
    }
    record.resize(record.len().next_multiple_of(8), 0);
    record
}

// Each lane traverses x, y, z within the brick, resetting previous at its start.
// Modular differences are bijective across the full u16 range, even at wrap.
fn shuffle(v: &Brick, buf: &mut [u8], delta: bool) {
    for c in 0..4 {
        let mut prev = 0;
        for i in 0..512 {
            let k = 1024 * c + i;
            let sample = v[4 * i + c];
            let value = if delta {
                let d = sample.wrapping_sub(prev);
                prev = sample;
                (d << 1) ^ ((d as i16 >> 15) as u16)
            } else {
                sample
            };
            [buf[k], buf[k + 512]] = value.to_be_bytes();
        }
    }
}

fn restore(buf: &[u8], out: &mut Brick, delta: bool) {
    for c in 0..4 {
        let mut prev = 0u16;
        for i in 0..512 {
            let k = 1024 * c + i;
            let v = u16::from_be_bytes([buf[k], buf[k + 512]]);
            out[4 * i + c] = if delta {
                prev = prev.wrapping_add((v >> 1) ^ (v & 1).wrapping_neg());
                prev
            } else {
                v
            };
        }
    }
}

fn lanes(input: &Brick, planar: &mut [u8], split: &mut [u8], miller: &mut [u8]) {
    for c in 0..4 {
        for i in 0..512 {
            let j = 512 * c + i;
            planar[2 * j..2 * j + 2].copy_from_slice(&input[4 * i + c].to_le_bytes());
            assert_eq!(u16::from_le_bytes([planar[2 * j], planar[2 * j + 1]]), input[4 * i + c]);
        }
    }
    for (buf, delta) in [(split, false), (miller, true)] {
        shuffle(input, buf, delta);
        let mut check = [0; BRICK_VALUES];
        restore(buf, &mut check, delta);
        assert_eq!(input, &check);
    }
}

fn run(path: &Path, w: *mut c_void) {
    let data = fs::read(path).unwrap();
    assert_eq!(data.len() % RAW, 0);
    let count = data.len() / RAW;
    let meta = fs::read_to_string(path.with_extension("meta")).unwrap();
    let (pages, prism_original) = meta.trim().split_once(',').unwrap();
    let pages: usize = pages.parse().unwrap();
    let mut enc = Vec::new();
    let mut offset_table = Vec::new();
    let mut planar = vec![0; data.len()];
    let mut split = vec![0; data.len()];
    let mut miller = vec![0; data.len()];
    // Indexed forms charge an offset and a one-byte mode per brick. The page
    // table and total payload length suffice to locate the end of each record.
    let overhead = pages + 5 * count;
    let mut zfp_bytes = [overhead; 3];
    let mut zstd_bytes = [[overhead; 7]; 2];
    for (b, raw) in data.chunks_exact(RAW).enumerate() {
        let input: Brick = std::array::from_fn(|i| u16::from_le_bytes([raw[2 * i], raw[2 * i + 1]]));
        let current = prism(&input, raw, b as u32);
        offset_table.extend_from_slice(&(enc.len() as u32).to_le_bytes());
        enc.extend_from_slice(&current);
        let start = b * RAW;
        let p = &mut planar[start..start + RAW];
        let s = &mut split[start..start + RAW];
        let d = &mut miller[start..start + RAW];
        lanes(&input, p, s, d);
        let promoted = zfp(w, &input, 0);
        let zero = zfp(w, &input, 1);
        zfp_bytes[0] += promoted.min(RAW);
        zfp_bytes[1] += zero.min(RAW);
        zfp_bytes[2] += promoted.min(zero).min(RAW);
        for (totals, lvl) in zstd_bytes.iter_mut().zip([1, 9]) {
            let base = zstd(raw, lvl);
            let soa = zstd(p, lvl);
            let shuffle = zstd(s, lvl);
            let delta = zstd(d, lvl);
            let compact = zstd(&current, lvl);
            // Keep the two old layout choices separate from the new controls.
            let original = base.min(soa);
            let best = original.min(shuffle).min(delta);
            for (v, size) in totals.iter_mut().zip([
                base,
                original,
                shuffle,
                delta,
                best,
                compact.min(current.len()),
                best.min(compact).min(current.len()),
            ]) {
                *v += size.min(RAW);
            }
        }
    }
    let prism_total = pages + offset_table.len() + enc.len();
    assert_eq!(prism_total, prism_original.parse::<usize>().unwrap());
    let stem = path.file_stem().unwrap().to_str().unwrap();
    let (scene, seed) = stem.rsplit_once('-').unwrap();
    print!("{scene},{seed},{count},{pages},{},{prism_total}", pages + data.len());
    for n in zfp_bytes.into_iter().chain(zstd_bytes.into_iter().flatten()) {
        print!(",{n}");
    }
    // A single frame per snapshot loses independent brick access. The Prism
    // variant retains both its offsets and padded records inside that frame.
    offset_table.extend_from_slice(&enc);
    for lvl in [1, 9] {
        let best = [&data, &planar, &split, &miller].map(|v| zstd(v, lvl)).into_iter().min().unwrap();
        print!(",{},{}", pages + 1 + best, pages + 1 + zstd(&offset_table, lvl));
    }
    println!(",{},0", data.len() / 2);
}

fn main() {
    let mut files = Vec::new();
    for dir in std::env::args_os().skip(1) {
        files.extend(
            fs::read_dir(dir).unwrap().map(|f| f.unwrap().path()).filter(|p| p.extension().is_some_and(|e| e == "bin")),
        );
    }
    assert!(!files.is_empty());
    files.sort();
    let w = unsafe { prism_start() };
    eprintln!("ZSTD version {}", unsafe { ZSTD_versionNumber() });
    if std::env::var_os("PRISM_CODEC_TIME").is_some() {
        zfp_timing::measure(&files, w);
        unsafe { prism_stop(w) };
        return;
    }
    print!("scene,seed,bricks,page_bytes,native,prism,zfp_promoted,zfp_zero,zfp_best");
    for lvl in [1, 9] {
        for layout in ["interleaved", "old_best", "split", "delta", "best", "on_prism", "hybrid"] {
            print!(",zstd{lvl}_{layout}");
        }
    }
    println!(",whole1_best,whole1_prism,whole9_best,whole9_prism,unique_positions,mismatches");
    for path in files {
        run(&path, w);
    }
    unsafe { prism_stop(w) };
}
