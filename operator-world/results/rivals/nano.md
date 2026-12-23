# What does a single voxel cost?

**23 December 2026 · Apple M4 Max · Apple Clang 21.0.0 · OpenVDB 14.0.0 · Zstd 1.5.7**

The tradeoff is clearest when we give NanoVDB a shared tree and spread its fixed cost across the 25 synthetic windows. On this tiled grid, Prism occupies **3.15 MB**, NanoVDB **6.50 MB**, a flat mask **5.98 MB**, interleaved Zstd 1 **2.91 MB**, and the raw atlas **14.03 MB**. When we randomly read only occupied voxels, NanoVDB and the flat mask both beat Prism in this run. Zstd saves some more bytes but has to unpack a brick on a cache miss. This suggests a use for selective precision in the cold part of a world with a decoded working set near the viewer.

## Controls

[The original benchmark](../spatial-precision/README.md) retained brick values and the page-table size. Its files omit the spatial page entries, so inferring coordinates from file order would break the comparison. [The exporter](nano_export.py) replays those same Rust fixtures in a temporary directory with one extra output hook. It saves page entries, compact offsets and actual GPU records, and rejects mismatches against the 29 saved raw files and their original size metadata. The synthetic windows are the 16-step seeds 11–15, rebased to [0,64)³. The four Mantaflow frames use the declared 48³ integer conversion. For each group we also pack the distinct windows side by side in XY. This amortizes fixed tree costs across a 320 × 320 × 64 or 96 × 96 × 48 array with no inter-tile gap. The layouts are synthetic stress tests that reuse the same data.

* **NanoVDB** uses the official [ValueOnIndex representation](https://www.openvdb.org/documentation/doxygen/NanoVDB_8h.html) via [createNanoGrid](https://github.com/AcademySoftwareFoundation/openvdb/blob/v14.0.0/nanovdb/nanovdb/tools/CreateNanoGrid.h). An active voxel has any nonzero field. One shared topology indexes a packed array of four u16 channels per active voxel, plus a zero background entry. The temporary float grid contains only occupancy. No values are converted to float. No statistics indices, tile-value indices or duplicated channels are requested. The tested size includes the complete handle buffer and external numerical array. Timed reads use the cached NanoVDB accessor.
* **Flat mask** indexes identical active tuples via one 64-bit mask and 32-bit offset for each of the eight slices per resident brick, plus the raw page table. This isolates the benefit of simply specializing the spatial directory to a dense, bounded window.
* **Prism** uses the Rust encoder's compact atlas with all metadata as recorded. The [C++ reader](nano_compare.cpp) decodes four values directly from the selected slices. For tiled lookups only the page offsets need relocation. The original per-window slot labels and offset directory are charged at the original size. The reader needs a four-byte trailing guard beyond the recorded atlas for unaligned reads. Native uses the raw sparse page table and interleaved u16 values. Both atlas representations assume a bounded window.
* **Zstd** uses level 1, one independent interleaved 4,096-byte brick per frame, raw fallback, a four-byte offset directory with end sentinel, and the native page table. The benchmark uses a reusable decompression context and either one decoded brick or a fully associative 64-brick LRU. Resident payload excludes the decoder context (95,984 B) and explicitly tabulated cache (4,152 B or 262–277 kB). The separate storage study tries other input layouts. This timing comparison covers the interleaved reader only.

Each reader matched **27,983,872 u16 values** from the 29 windows, including empty pages and individual zero channels, then the same values in the two tiled layouts. Every timed trace also matched a native checksum. Sizes measure representation bytes and exclude allocator capacity, builder state, query inputs, process RSS and shared code.

## Measurements

Storage ratios are medians of individual paired baseline bytes divided by Prism bytes. The sidecar alone omits the entire tree and illustrates the cost of active tuples before any topology. The 25 small synthetic windows particularly penalize NanoVDB's general addressing range. The tiled rows provide the more conservative comparison.

| Window group | Native | NanoVDB | Sidecar alone | Flat mask | Zstd 1 |
|---|---:|---:|---:|---:|---:|
| Synthetic, 25 | 4.60× | 4.48× | 1.68× | 1.81× | 0.95× |
| Mantaflow, 4 | 4.68× | 6.38× | 4.66× | 4.77× | 1.06× |
| Tiled synthetic | 4.46× | 2.07× | 1.78× | 1.90× | 0.92× |
| Tiled Mantaflow | 4.69× | 5.18× | 4.66× | 4.78× | 1.07× |

Point-read cost in **nanoseconds per four-channel voxel**. The uniform trace samples any coordinate. Active samples only nonzero tuples. Rows use consecutive x positions with randomly selected y and z. Timings include coordinate lookup and summation on a single CPU thread. The same 16,384 pregenerated coordinates are reused for one warmup and 12 measured repetitions, rotating the six readers through every position twice. Each result is the median batch cost per point and then the median across windows in a group. The last column measures the median fraction of resident-brick requests that miss the 64-brick cache. Empty page lookups bypass decompression.

| Group | Trace | Native | Prism | NanoVDB | Flat mask | Zstd 1 brick | Zstd 64 bricks | LRU misses |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Synthetic | Uniform | 2.91 | 4.98 | 4.95 | 3.14 | 526 | 163 | 28% |
| Synthetic | Active | 1.74 | 19.63 | 5.57 | 1.75 | 4,139 | 122 | 6% |
| Synthetic | Rows | 1.02 | 1.82 | 1.99 | 1.03 | 65 | 21 | 4% |
| Mantaflow | Uniform | 2.78 | 9.30 | 7.46 | 3.70 | 4,376 | 3,123 | 70% |
| Mantaflow | Active | 2.87 | 8.95 | 7.55 | 3.69 | 4,349 | 3,069 | 70% |
| Mantaflow | Rows | 2.66 | 5.88 | 5.06 | 3.40 | 550 | 409 | 9% |
| Tiled synthetic | Uniform | 4.40 | 13.18 | 13.39 | 5.98 | 899 | 899 | 98% |
| Tiled synthetic | Active | 4.73 | 37.74 | 22.90 | 7.51 | 4,926 | 4,748 | 97% |
| Tiled synthetic | Rows | 1.63 | 4.83 | 3.89 | 2.63 | 118 | 114 | 12% |
| Tiled Mantaflow | Uniform | 4.68 | 12.77 | 14.14 | 6.77 | 4,448 | 4,165 | 93% |
| Tiled Mantaflow | Active | 4.52 | 13.45 | 13.59 | 6.73 | 4,476 | 4,140 | 93% |
| Tiled Mantaflow | Rows | 3.06 | 9.25 | 8.83 | 4.99 | 563 | 524 | 12% |

A [second run from the replay script](nano_replay.csv) matched all 93 size and checksum rows. In that run, tiled synthetic active reads cost 39.58 ns for Prism, 22.36 ns for NanoVDB and 4,740 ns for the 64-brick Zstd reader. The order of Prism and NanoVDB reversed for uniform reads on that same layout.

These are warm batched reads on one machine under normal system load. Small timing differences are uncertain. The largest ratios against Zstd arise when the trace defeats the cache, and disappear if the field is fully decoded before reading, as in the native column. The Mantaflow fixture is almost fully occupied because its four channels include velocity magnitude. Results cover the indicated layouts and access distributions. They do not establish a universal speedup, a GPU comparison, a frame-time gain, a faster solver or superiority on unbounded sparse worlds.

## Replay

Generate the 25 synthetic and four Mantaflow inputs with [the previous replay recipe](../spatial-precision/README.md#7-replay), then run from the repository root. Use absolute paths. The script fetches only the NanoVDB subtree of OpenVDB at commit `ecae2bda85744412b0cd47e1b8e1e4e76beb7b88` and compiles inside a fresh temporary directory. It expects git, rustc supporting edition 2024, Python 3, an optimizing C++20 compiler and the Zstd development library. Set `ZSTD_PREFIX` if the installation prefix differs from `/opt/homebrew`.

```sh
SYNTHETIC_SNAPSHOTS=/tmp/prism-heldout-snapshots \
MANTA_SNAPSHOTS=/tmp/prism-manta-snapshots \
MANTA_BAKE=/tmp/prism-manta \
sh operator-world/results/rivals/nano_replay.sh
```

[Point summaries](nano_queries.csv) · [Individual timing and cache traces](nano_rounds.csv) · [Data checks and ratio calculations](nano_summary.py) · [Reproduction script](nano_replay.sh)
