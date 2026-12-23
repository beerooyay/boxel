# Prism, reversible ZFP and Zstandard

**RB Labs · CPU experiment · 23 December 2026 · Apple M4 Max**

**Prism decoded every snapshot faster than all five timed alternatives here.** The trade-off was a larger stored representation than the strongest compressed streams. The useful distinction is between frequent simulation reads, where direct access and decoding matter, and storage or network transfer, where waiting for a full brick may be fine.

![Prism, ZFP and Zstandard codec comparison](zfp.png)

## Results

These are medians across snapshots. Times are microseconds per 8³ brick, including conversion between interleaved unsigned 16-bit state and each codec's input/output layout. The 25 original synthetic snapshots use seeds 11–15 at 16 steps. The four external frames come from a single Blender Mantaflow bake after the [declared conversion](../spatial-precision/README.md#4-independent-solver-and-generic-compression-controls). The additional 25 synthetic snapshots use seeds 31–35 and 32 steps, generated after choosing the transforms. They test transfer within the same five families. No fit or tuning is performed on that split.

| Timed mode | 16 steps, encode / decode | Mantaflow, encode / decode | 32 steps, encode / decode |
|---|---:|---:|---:|
| Prism | 4.27 / 0.91 | 3.27 / 0.75 | 4.24 / 0.97 |
| ZFP, zero-preserving promotion | 5.94 / 6.09 | 4.71 / 4.65 | 6.13 / 6.02 |
| Zstd 1, interleaved | 7.13 / 3.57 | 12.48 / 4.62 | 7.42 / 3.80 |
| Zstd 1, byte lanes | 5.64 / 3.13 | 6.08 / 2.19 | 5.57 / 3.03 |
| Zstd 1, delta + byte lanes | 5.83 / 3.88 | 6.33 / 3.86 | 5.84 / 3.96 |
| Zstd 9, delta + byte lanes | 30.40 / 3.63 | 20.53 / 3.79 | 30.01 / 3.82 |

Dividing each alternative's median decode time by Prism's **within each snapshot**, then taking the group median, gives **6.36×, 6.25× and 6.04×** for ZFP and **3.28×, 2.67× and 2.96×** for Zstd 1 with byte lanes. These are serial full-brick codec measurements. Application frame latency, GPU performance and the cost of isolated reads are separate experiments. Rearranging the layout, using different scratch allocation, or a different CPU can change the timing.

| Stored bytes divided by Prism bytes, lower is better | 16 steps | Mantaflow | 32 steps |
|---|---:|---:|---:|
| Prism | 1.000 | 1.000 | 1.000 |
| ZFP, official unsigned promotion | 0.965 | 0.855 | 0.992 |
| ZFP, zero-preserving promotion | 0.934 | 0.836 | 0.960 |
| ZFP, smaller of either promotion | 0.934 | 0.835 | 0.960 |
| Zstd 1, smaller of interleaved and channel-planar | 0.934 | 1.003 | 0.961 |
| Zstd 1, byte lanes | 0.825 | 0.889 | 0.829 |
| Zstd 1, delta + byte lanes | 0.821 | 0.825 | 0.799 |
| Zstd 1, best of four layouts per brick | 0.771 | 0.805 | 0.773 |
| Zstd 1 on padded Prism records | 0.906 | 0.981 | 0.920 |
| Zstd 9, best of four layouts per brick | 0.738 | 0.754 | 0.739 |
| Zstd 9, best layout for one whole snapshot | 0.698 | 0.705 | 0.689 |

Prism took fewer bytes than the smaller of the two ZFP adapters on all 20 distributed and filament cases. ZFP took fewer bytes on the other 34. It would be misleading to present a single storage winner for these two formats.

### What transferred from .miller

The audio experiment suggests differencing adjacent samples in a channel, separating high and low bytes, then using a general compressor. In each brick, for each channel, start at zero and traverse x fastest, then y, then z. The delta is the signed reinterpretation of the subtraction modulo 65,536. Zigzag the signed 16-bit result, then write 512 high bytes followed by 512 low bytes per channel. Undoing zigzag and taking the modular prefix sum recovers the input. This adapts the predictor and byte layout to a 3D integer signal. It uses no separate run-length stage.

At Zstd level 1 that fixed transform beat our previous per-brick best of interleaved and channel-planar layouts on **54 of 54** snapshots. The median reduction versus that earlier control was **10.41%** on the original synthetic set, **17.82%** on Mantaflow and **15.74%** on the transfer set. Byte splitting alone also won 54 of 54 and actually saved more on the original synthetic median. Selecting the best of all four layouts saved 15.52%, 19.82% and 18.89% respectively, at the cost of trial encodes. Applying Zstd directly to the existing Prism layout achieved less. The evidence favors comparing a low-latency resident format with a separate archive format. No new general-purpose compression algorithm is claimed.

## What was measured

- **8,734 occupied bricks, 17,887,232 scalar positions across 54 snapshots.** Every codec roundtrip checked against its input. Every byte transform was inverted and checked, and Prism's production decoder and its per-value reads were checked on compact records. Zero mismatches. Positions count per-snapshot inputs once each, including zeros within occupied bricks. Identical values across time may recur. Fixed-point quantization of the source simulator is outside this guarantee.
- **ZFP.** Serial [LLNL ZFP 1.0.1](https://github.com/LLNL/zfp/releases/tag/1.0.1), [reversible mode](https://zfp.readthedocs.io/en/release1.0.1/modes.html#reversible-mode), one headerless stream per brick. The dimensions and mode are fixed by the schema. Stack four channel-planar 8³ fields into an 8 × 8 × 32 array. Each 4³ transform stays inside one channel. The [official integer conversion](https://zfp.readthedocs.io/en/release1.0.1/faq.html#q-integer) centers unsigned values before shifting. The second variant reinterprets the same bits as signed 16-bit and multiplies by 32,768 so that empty voxels stay zero. Both decode exactly. We use the second for CPU timing. These comparisons concern reversible integer streams with a brick directory. Other ZFP modes and its separately indexed random-access arrays can have different trade-offs.
- **[Zstandard 1.5.7](https://github.com/facebook/zstd/releases/tag/v1.5.7).** Each brick is an independent frame for indexed rows. The four layouts are interleaved little-endian, channel-planar little-endian, byte lanes and delta + byte lanes. The last two use separate high and low bytes for each channel. The prior two-layout control reproduces all earlier atlas byte counts. The hybrid column in the CSV also permits a padded Prism record with or without Zstd. Whole-snapshot rows concatenate occupied bricks in atlas order and give up independent brick access. Those rows charge one layout byte plus the same page table. Whole-snapshot Prism includes the record offset table inside the frame.
- **Storage.** Every indexed stream uses the same page-table byte count from the snapshot, plus a four-byte offset and one mode byte per stored brick, with raw fallback. Prism uses the actual padded GPU record format, including its eight-byte header, 64-byte slice directory where encoded, alignment padding and a four-byte offset per record. The harness verifies totals against the original atlas metadata. This is payload accounting for a fixed schema. It excludes temporary buffers, general file headers, allocator overhead and process RSS. The flattened input exports do not include page coordinates, so the page table is charged by its recorded size. The indexed Zstd and ZFP adapters decompress a whole brick to answer a lookup. Prism also supports a single digit read.
- **Timing.** One untimed warm-up then six serial timed passes with rotating method order on the same snapshots. Each pass measures bulk encoding all occupied bricks then bulk decoding to fresh interleaved output bricks. Allocation of each record and output brick is included. ZFP reuses its bitstream and field, with copying to and from its aligned workspace. Zstd reuses its contexts. Input loading, context setup, outer vector reservations, page tables, GPU record serialization, validation and output destruction are excluded. Each timed pass verified all decoded values and its corresponding atlas size. Medians are taken over six passes per case and then across cases. The layout searches are size controls only. Realistic stream caching, multithreading, hardware-specific optimization and end-to-end simulation require their own measurements.

## Replay

Use [the original snapshot instructions](../spatial-precision/README.md#7-replay) to regenerate the 16-step synthetic set and the four external snapshots. The following additional commands run from the repository root. The script downloads the pinned ZFP source archive, checks its SHA-256 digest, builds in a temporary directory, then links the installed Zstd library. Set `ZSTD_LIBDIR` to change its default from `/opt/homebrew/lib`. The run used Apple Clang 21, Rust 1.99.1 and Zstandard 1.5.7.

```sh
d=operator-world/results/rivals
cargo run -p boxel-operator-world --release --offline --example spatial_precision -- 31 5 32 /tmp/prism-zfp-transfer > /tmp/prism-solver.csv
sh "$d/zfp_run.sh" /tmp/prism-heldout-snapshots /tmp/prism-manta-snapshots > /tmp/zfp.csv
sh "$d/zfp_run.sh" /tmp/prism-zfp-transfer > /tmp/zfp_transfer.csv
PRISM_CODEC_TIME=1 sh "$d/zfp_run.sh" /tmp/prism-heldout-snapshots /tmp/prism-manta-snapshots /tmp/prism-zfp-transfer > /tmp/zfp_timing.csv
python3 "$d/zfp_summary.py" /tmp
```

The last command audits and summarizes the generated traces. Omit the directory argument to audit the checked-in traces. To regenerate the chart, run `python3 -B "$d/zfp_plot.py"` with Matplotlib installed. [Original sizes](zfp.csv) · [Transfer sizes](zfp_transfer.csv) · [Raw timing](zfp_timing.csv) · [Storage control](zfp.rs) · [C bridge](zfp_bridge.c) · [Timing control](zfp_timing.rs)
