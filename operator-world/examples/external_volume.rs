//! Validate exact storage on externally generated, quantized 3D snapshots.
use boxel_operator_world::{
    BRICK_VALUES, BrickKey, CHANNELS, RenderAtlas,
    flux::{CompactRenderAtlas, ConservativeField},
};
use std::{
    io::{BufWriter, Write},
    path::Path,
    time::Instant,
};

fn main() {
    let mut args = std::env::args().skip(1);
    let input = args.next().expect("input directory");
    let output = args.next().expect("snapshot output directory");
    let side: usize = args.next().expect("side").parse().unwrap();
    assert!(side > 0 && side % 8 == 0);
    std::fs::create_dir_all(&output).unwrap();
    println!(
        "frame,side,bricks,native_state_bytes,compact_state_bytes,native_atlas_bytes,compact_atlas_bytes,native_import_ms,compact_import_ms,differing_samples"
    );
    for frame in [8, 16, 24, 32] {
        let bytes = std::fs::read(Path::new(&input).join(format!("frame-{frame}.u16"))).unwrap();
        assert_eq!(bytes.len(), side.pow(3) * CHANNELS * 2);
        let values: Vec<u16> = bytes.chunks_exact(2).map(|v| u16::from_le_bytes([v[0], v[1]])).collect();
        let mut bricks = Vec::new();
        for z in (0..side).step_by(8) {
            for y in (0..side).step_by(8) {
                for x in (0..side).step_by(8) {
                    let samples: [u16; BRICK_VALUES] = std::array::from_fn(|i| {
                        let cell = i / CHANNELS;
                        let q = [x + cell % 8, y + cell / 8 % 8, z + cell / 64];
                        values[((q[2] * side + q[1]) * side + q[0]) * CHANNELS + i % CHANNELS]
                    });
                    if samples.iter().any(|&v| v != 0) {
                        bricks.push((BrickKey([x, y, z].map(|v| (v / 8) as i64)), Box::new(samples)));
                    }
                }
            }
        }
        let other = bricks.clone();
        let start = Instant::now();
        let native = ConservativeField::from_exact_bricks(bricks, false);
        let native_ms = start.elapsed().as_secs_f64() * 1000.;
        let start = Instant::now();
        let compact = ConservativeField::from_exact_bricks(other, true);
        let compact_ms = start.elapsed().as_secs_f64() * 1000.;
        assert_eq!(native.totals(), compact.totals());
        for (i, &expected) in values.iter().enumerate() {
            let cell = i / CHANNELS;
            let p = [cell % side, cell / side % side, cell / (side * side)].map(|v| v as i64);
            assert_eq!(native.sample(p, i % CHANNELS), expected);
            assert_eq!(compact.sample(p, i % CHANNELS), expected);
        }
        let mut raw = RenderAtlas::default();
        let mut packed = CompactRenderAtlas::default();
        native.render_atlas([0; 3], side, &mut raw);
        compact.compact_render_atlas([0; 3], side, &mut packed);
        let stem = Path::new(&output).join(format!("mantaflow-{frame}"));
        let mut file = BufWriter::new(std::fs::File::create(stem.with_extension("bin")).unwrap());
        for value in &raw.values {
            file.write_all(&value.to_le_bytes()).unwrap();
        }
        std::fs::write(stem.with_extension("meta"), format!("{},{}", raw.pages.len() * 4, packed.bytes())).unwrap();
        println!(
            "{frame},{side},{},{},{},{},{},{native_ms:.5},{compact_ms:.5},0",
            native.resident(),
            native.payload_bytes(),
            compact.payload_bytes(),
            raw.bytes(),
            packed.bytes()
        );
    }
}
