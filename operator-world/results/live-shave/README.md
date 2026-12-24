# Live Shave decision bounds

This experiment extends the [prepared class-bound test](../decision-transport/README.md).
The 17 actions, 16 ticks, three probes and seeded moderate and wide workloads
are held fixed. It adds a live split-word snapshot with separate prefix and
suffix storage. A query may read its upper byte and mantissa prefix without
loading the original unsigned low word.

Four paths are timed against prepared shared exact execution on the same
resident snapshot: the previous static caps, direct seven-bit interval replay,
three-then-seven-bit direct replay and the seven-bit ray bound. All paths are
verified against the same exact decision. The three-bit path reads the same
high word as the seven-bit path. It changes arithmetic precision and can
cause a second pass, rather than changing the storage fetch size.

The ray path reads the starting intervals of the six incoming directions
per probe and tick, plus the initial probe heat intervals. It bounds prior
attenuation by the heat caps and advances only local probe heating. The
two-source one-direction assumption keeps each photon path to at most two
pulses. Endpoints account for the original float rounding with an explicit
path-roundoff allowance. If bounds overlap, the selected shared exact plan
reads both words only at the initial cells it requires. State fields for
eliminated actions are unavailable from the decision API state buffer.

See summary.txt for prepared wall times, and timings.csv for raw rows.
Plane reads are conservative logical cell-record accesses, not memory-bar
counters. They may include repeats. The ray pass itself does not update any
DAG interval nodes, so interval_updates is 0 for ray7. Its probe interval
calculation is charged in query_us. ray7 stages=1 records that initial bound
pass. pack_us includes procedural sample generation and storing both planes
for the entire exact ancestor set. It is separately timed and does not
measure a disk load. The four groups intentionally pair sweeps with
near-ties and do not give a real-world blend of the two.

## Run from the artifact root

    cargo test --release -p prism-query --all-targets
    cargo run --release -p prism-query --example certified_transport -- --live-shave > fresh.csv
    python3 operator-world/results/live-shave/audit.py
    lean -DwarningAsError=true operator-world/proof/ObserverQuery.lean
    lean -DwarningAsError=true operator-world/proof/CounterfactualBounds.lean
    lean -DwarningAsError=true operator-world/proof/ShaveDecision.lean

The laser audit log describes a separate conduction-only experiment. Its
supplied source contains no Shave stage. The read-only scan of the Light
Prism Voxel notes does not document a historical link between the annotation
at equation 19 and the origin of sleeping cells.
