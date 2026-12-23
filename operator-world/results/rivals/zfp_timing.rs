//! Serial full-brick measurements. Include conversion to and from interleaved
//! u16 plus codec-owned allocations. Reuse compressor contexts across snapshots.
use super::*;
use std::{hint::black_box, time::Instant};

unsafe extern "C" {
    fn ZSTD_createCCtx() -> *mut c_void;
    fn ZSTD_createDCtx() -> *mut c_void;
    fn ZSTD_freeCCtx(w: *mut c_void) -> usize;
    fn ZSTD_freeDCtx(w: *mut c_void) -> usize;
    fn ZSTD_compressCCtx(w: *mut c_void, dst: *mut u8, cap: usize, src: *const u8, len: usize, level: i32) -> usize;
    fn ZSTD_decompressDCtx(w: *mut c_void, dst: *mut u8, cap: usize, src: *const u8, len: usize) -> usize;
}

struct Codec {
    zfp: *mut c_void,
    encoder: *mut c_void,
    decoder: *mut c_void,
}

enum Record {
    Prism(CompactBrick),
    Raw(Box<Brick>),
    Stream(Box<[u8]>),
}

#[derive(Clone, Copy, Debug)]
enum Mode {
    Prism,
    ZfpZero,
    Zstd1,
    Split1,
    Delta1,
    Delta9,
}

impl Codec {
    fn encode(&mut self, mode: Mode, v: &Brick, scratch: &mut [u8]) -> Record {
        let n = match mode {
            Mode::Prism => {
                return CompactBrick::encode(v).map(Record::Prism).unwrap_or_else(|| Record::Raw(Box::new(*v)));
            }
            Mode::ZfpZero => unsafe { prism_encode(self.zfp, v.as_ptr(), 1, scratch.as_mut_ptr(), scratch.len()) },
            _ => {
                let mut buf = [0u8; RAW];
                let src = match mode {
                    Mode::Zstd1 => v.as_ptr().cast(),
                    _ => {
                        shuffle(v, &mut buf, !matches!(mode, Mode::Split1));
                        buf.as_ptr()
                    }
                };
                let level = if matches!(mode, Mode::Delta9) { 9 } else { 1 };
                unsafe {
                    let n = ZSTD_compressCCtx(self.encoder, scratch.as_mut_ptr(), scratch.len(), src, RAW, level);
                    assert_eq!(ZSTD_isError(n), 0);
                    n
                }
            }
        };
        if n >= RAW { Record::Raw(Box::new(*v)) } else { Record::Stream(scratch[..n].into()) }
    }

    fn decode(&mut self, mode: Mode, record: &Record) -> Box<Brick> {
        match record {
            Record::Prism(c) => c.decode(),
            Record::Raw(v) => v.clone(),
            Record::Stream(frame) => {
                let mut out = Box::new([0; BRICK_VALUES]);
                if matches!(mode, Mode::ZfpZero) {
                    unsafe { prism_decode(self.zfp, frame.as_ptr(), frame.len(), 1, out.as_mut_ptr()) };
                } else {
                    let mut tmp = [0u8; RAW];
                    let dst = if matches!(mode, Mode::Zstd1) { out.as_mut_ptr().cast() } else { tmp.as_mut_ptr() };
                    let n = unsafe { ZSTD_decompressDCtx(self.decoder, dst, RAW, frame.as_ptr(), frame.len()) };
                    assert_eq!(n, RAW);
                    if !matches!(mode, Mode::Zstd1) {
                        restore(&tmp, &mut out, !matches!(mode, Mode::Split1));
                    }
                }
                out
            }
        }
    }
}

pub fn measure(files: &[std::path::PathBuf], zfp: *mut c_void) {
    assert!(cfg!(target_endian = "little"));
    let mut codec = Codec { zfp, encoder: unsafe { ZSTD_createCCtx() }, decoder: unsafe { ZSTD_createDCtx() } };
    assert!(!codec.encoder.is_null() && !codec.decoder.is_null());
    let mut scratch = [0u8; 16384];
    let mut order = [Mode::Prism, Mode::ZfpZero, Mode::Zstd1, Mode::Split1, Mode::Delta1, Mode::Delta9];
    println!("scene,seed,bricks,mode,round,encode_us,decode_us,atlas_bytes");
    for path in files {
        let data = fs::read(path).unwrap();
        assert_eq!(data.len() % RAW, 0);
        let bricks: Vec<Brick> = data
            .chunks_exact(RAW)
            .map(|raw| std::array::from_fn(|i| u16::from_le_bytes([raw[2 * i], raw[2 * i + 1]])))
            .collect();
        let meta = fs::read_to_string(path.with_extension("meta")).unwrap();
        let pages: usize = meta.split_once(',').unwrap().0.parse().unwrap();
        let (scene, seed) = path.file_stem().unwrap().to_str().unwrap().rsplit_once('-').unwrap();
        for round in 0..=6 {
            for mode in order {
                let mut enc = Vec::with_capacity(bricks.len());
                let mut dec = Vec::with_capacity(bricks.len());
                let start = Instant::now();
                for v in &bricks {
                    enc.push(codec.encode(mode, black_box(v), &mut scratch));
                }
                let encode = start.elapsed().as_secs_f64() * 1e6;
                let start = Instant::now();
                for r in &enc {
                    dec.push(codec.decode(mode, black_box(r)));
                }
                let decode = start.elapsed().as_secs_f64() * 1e6;
                for (v, expected) in dec.iter().zip(&bricks) {
                    assert_eq!(v.as_ref(), expected);
                }
                if round > 0 {
                    let bytes = pages
                        + enc
                            .iter()
                            .map(|r| match r {
                                Record::Prism(c) => 4 + (8 + c.bytes()).next_multiple_of(8),
                                Record::Stream(s) => 5 + s.len(),
                                Record::Raw(_) if matches!(mode, Mode::Prism) => 4 + 8 + RAW,
                                Record::Raw(_) => 5 + RAW,
                            })
                            .sum::<usize>();
                    println!("{scene},{seed},{},{mode:?},{round},{encode:.3},{decode:.3},{bytes}", bricks.len());
                }
            }
            if round > 0 {
                order.rotate_left(1);
            }
        }
    }
    unsafe {
        ZSTD_freeCCtx(codec.encoder);
        ZSTD_freeDCtx(codec.decoder);
    }
}
