# What detail can a world afford to leave unread?

**RB Labs · private research history · 23 December 2026**

There is a specific thread from Iota to Prism. When a computation can see only part of a state, which unresolved details could still change its answer? A speaker needs the next tile of samples. A classifier needs enough evidence to identify a winner. A persistent world has a harder obligation. An invisible change today can influence a different camera or a future interaction.

## The trail

**January and February · separate significance, storage and scheduling.** In `~/dev/iota`, commit `981ac9f` (31 January, `rust/src/iota.rs`) projects a 16-bit word onto the high byte and the first *k* lower bits. The retained prefix is $S_k(x)=2^{8-k}\lfloor x/2^{8-k}\rfloor$ for unsigned word pattern $x$ and $0\leq k\leq8$. Iota's `SPEC.md` §2 credits the Rouyea Shave to Blaize Rouyea and Corey Bourgeois. The change in *word pattern* is bounded by $2^{8-k}-1$. Numerical error in a floating-point quantity depends on its representation.

The February history answers the Zstd question directly. At commit `da39693` (7 February), `src/rust/lib.rs::toppack` **used Zstd per lane**. Alongside it, `liquid.rs` tried skip, runs, delta and raw coding. `breathe.rs` implemented a different decision. Exhale demoted layers under memory pressure, and inhale fetched source data to restore detail. In the later checkout, `core/src/lib.rs::packtop` calls `core/src/liquid.rs::encode_lane`. It can skip zero lanes, choose raw or local coding, and bit-pack the lower planes. `IOTA_WIRE=1` tries an optional DEFLATE wrapper. The old Breather is archived. These were separable experiments in what to keep, how to encode it and when to fetch it.

**May · the audio file survived.** The local archive dated 13 May contains `~/dev/iota/archive/audio/{miller.c,lofi.wav,lofi.miller}`. The date is the local file timestamp. The format indexes 22,050-frame tiles. Stereo channels are separated, differenced in 16 bits, split into high and low bytes, then the high bytes are run-length coded before Zstd level 3. Both bytes survive. This is an example of reversible layout and selective access. The playback cache holds a tile, the directory grows with duration and the archived encoder loads the full source.

We independently decoded all 335 tiles on 23 December. **Every one of the 7,378,107 stereo frames matched the WAV's PCM bytes.** We then changed one part of the layout at a time on that recording, keeping the same tile boundaries and charging every compressed variant the same 2,700-byte header and directory.

| Representation, one recording | Bytes |
|---|---:|
| Original stereo PCM at 44.1 kHz | 29,512,428 |
| Tiled Zstd-3 on interleaved PCM | 28,288,033 |
| Separate channels, then Zstd-3 | 28,263,510 |
| Separate channels, first differences, then Zstd-3 | 22,904,202 |
| Same differences split into byte lanes, then Zstd-3 | **20,342,617** |
| Archived Miller v2 including high-byte runs and internal headers | 20,786,411 |

Miller saved 26.5% relative to tiled Zstd alone. The simpler difference-and-lanes layout saved a further 2.1% relative to Miller. On this file, prediction and arrangement did most of the work. The result says nothing about other music, lossy audio or playback speed. It motivated testing transformed Zstd controls on spatial fields.

**August · Corey's proposed experiment.** Corey Bourgeois's *Light Prism Voxel*, August 2026, §§1–6 (`~/Desktop/rblabs/papers/Boxel.pdf`), proposes that material state sets the local optical response and absorbed radiation can change the next response. The revised §5 gives an unusually concrete test. Illuminate an absorbing pigment, update its concentration by absorbed energy, and compare the advancing bleaching front to a frozen-operator control. Measure penetration, convergence and the complete energy balance. A future Prism experiment can use two light directions and test whether the same stored material change predicts both subsequent views.

The paper cites N. Max's sparse voxel octree work. The annotated August draft (`~/Desktop/rblabs/Boxel w: Notes.pdf`, pp. 1–4) contains technical comments, including a question about when a material change actually changes the optical operator. The copy carries no signed attribution for the comments or statement endorsing novelty. Keep the review recollection separate from attribution in a paper. The original proposal itself treats the feedback loop as a hypothesis.

**May to September · a failed guarantee sharpened the question.** Iota's 26 May keep sweep found that a per-weight bound underestimated changes in final logits by roughly 30–50× across intermediate precision levels. On 7 September the experiment instead fixed the hidden state and bounded the final output layer. Leader-first refinement reported 6/6 matching top choices at 11.1% of row-lane evidence with individual row access, growing to 94.4% of evidence with tensor-wide fetches. This was a small historical test of evidence counts. It shows why the unit of access matters. See `~/dev/iota/results/{2026-05-26-keep-sweep,2026-09-07-lane-collapse}/notes.md` and the 28 November synthesis `~/Documents/Codex/Iota/Iota-Research-History.md`.

**October and November · pricing the effect of a skipped region.** The 23 October `~/Desktop/rblabs/boxels/boxel_macc_research_note.md` explicitly maps Iota's decision bounds, Liquid and breathing onto regions, wake events and neighbor contracts. Rouyea and Bourgeois's *Certified Locality in Diffusive Simulation* (`~/Desktop/rblabs/papers/Certified Locality.pdf`, October 2026) derives finite tolerance footprints for specified diffusion laws. The 24 October `boxels/rawah_live_bench.md` records a useful failure. Four overlapping storms produced 247,757 expiry violations when their windows were treated independently. A summed-mass control recorded zero, at roughly 6.25× as many updates. Those counters were specific to that prototype. The [November lattice implementation](../../../docs/certificate.md) documents the discrete assumptions and rounding budget.

**December · where the Shave entered the voxel.** Commit `50afdf3` (22 December) couples material-specific updates to [Crisp::choose](../../src/operator.rs). The [scheduler](../../src/volume.rs) first charges the previous error multiplied by the operator gain, rounded up. It can drop a whole output brick if even its peak fits the remaining allowance. Otherwise it ORs the sample words and finds the smallest retained prefix whose omitted bits fit. Unlike reloading an immutable model from disk, increasing precision next frame cannot recover a lost part of yesterday’s world. The inherited error travels with the simulation.

**Isolate the source of the win.** In the [original Prism trials](../m4max-rust.csv), the 128³, three-source Rust case took 17.7364 ms dense, 0.1541 ms exact sparse, 0.1075 ms native adaptive and 0.1583 ms packed adaptive at the median. The 165× dense-to-adaptive ratio decomposes into about 115× from sparse execution and 1.43× further from the adaptive policy. Packing reduced payload at additional runtime cost. The adaptive policy includes dropping entire bricks, so this comparison cannot isolate the effect of bit masking alone. The trial included deposits and simulation only. The [later compact codec](../../src/compact.rs) is lossless on its integer input. Its storage gains come from range, occupancy and variable-width coding. The [conservative residual ledger](../../src/flux.rs) is a separate approximate path for restoring totals after shaving detail.

## What the argument still owes

A high-entropy low bit can be expensive to predict and cheap to omit. A rare bit can decide whether an event fires. For a uniform choice among $N$ hidden states, entropy is $\log_2 N$ bits. For unequal probabilities it depends on their distribution. Ordering bit significance, estimating uncertainty and bounding the change to an observable are three different operations.

The [Lean proofs](../../proof/) cover specified discrete operators, precision arithmetic and optical bounds. When a controller sees an approximate state and changes the next coefficients, a fixed-operator guarantee needs an additional sensitivity argument. A useful test varies precision on the same trained model under identical interventions, compares with full precision, and charges every fallback, lookup and decode. Test revisits and downstream decisions as well as image similarity. **The strongest claim would be that a cheaper representation preserves the future behavior the application needs, under a stated contract.**

<details>
<summary>Replay the audio check on the local archive</summary>

Run with Python 3.11, NumPy and libzstd 1.5.7. The script reads the original files and writes no audio. The byte-lane control stores low bytes then high bytes per channel. All controls use one Zstd frame per tile. The Miller stream additionally stores four bytes of compressed length inside each indexed tile.

```python
import ctypes as c
import struct
import wave
from pathlib import Path

import numpy as np

root = Path.home() / "dev/iota/archive/audio"
blob = (root / "lofi.miller").read_bytes()
with wave.open(str(root / "lofi.wav")) as f:
    pcm = f.readframes(f.getnframes())
magic, channels, rate, frames, n = struct.unpack_from("<4sIIII", blob)
assert (magic, channels, rate, frames, n) == (b"mil2", 2, 44100, 7378107, 335)
off = struct.unpack_from(f"<{n}I", blob, 20)
sizes = struct.unpack_from(f"<{n}I", blob, 20 + 4*n)
assert len(blob) == sum(sizes) + 20 + 8*n

z = c.CDLL("/opt/homebrew/lib/libzstd.dylib")
assert z.ZSTD_versionNumber() == 10507
for fn in (z.ZSTD_compress, z.ZSTD_decompress):
    fn.restype = c.c_size_t
    fn.argtypes = [c.c_void_p, c.c_size_t, c.c_char_p, c.c_size_t]
z.ZSTD_compress.argtypes += [c.c_int]

def transcode(fn, data, *args):
    out = c.create_string_buffer(22050 * 16)
    size = fn(out, len(out), data, len(data), *args)
    assert size <= len(out)
    return out.raw[:size]

def channel(buf):
    count, runs = struct.unpack_from("<II", buf)
    hi, i = bytearray(), 8
    while i < 8 + runs:
        token = buf[i]
        i += 1
        if token < 128:
            hi.append(token)
        else:
            hi.extend([buf[i]] * (token & 127))
            i += 1
    assert len(hi) == count and len(buf) == i + count
    delta = np.frombuffer(hi, "u1").astype("<u2") * 256 + np.frombuffer(buf[i:], "u1")
    return np.cumsum(delta, dtype="<u2").view("<i2")

cost = np.full(5, 20 + 8*n, dtype=np.int64)
decoded = bytearray()
for start, size in zip(off, sizes):
    assert struct.unpack_from("<I", blob, start)[0] == size - 4
    raw = transcode(z.ZSTD_decompress, blob[start+4:start+size])
    parts, pos = [], 0
    for _ in range(2):
        length = struct.unpack_from("<I", raw, pos)[0]
        pos += 4
        parts.append(channel(raw[pos:pos+length]))
        pos += length
    assert pos == len(raw)
    x = np.array(parts)
    decoded.extend(x.T.tobytes())
    d = np.diff(x, axis=1, prepend=np.zeros((2, 1), "<i2"))
    lanes = d.view("u1").reshape(2, -1, 2).transpose(0, 2, 1).tobytes()
    variants = [x.T.tobytes(), x.tobytes(), d.tobytes(), lanes, raw]
    for j, buf in enumerate(variants):
        enc = transcode(z.ZSTD_compress, buf, 3)
        assert transcode(z.ZSTD_decompress, enc) == buf
        cost[j] += len(enc) + (4 if j == 4 else 0)
assert decoded == pcm and len(decoded) == frames * 4
assert cost[-1] == len(blob)
print(len(pcm), cost.tolist())
```
</details>
