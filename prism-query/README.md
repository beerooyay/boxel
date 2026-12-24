# Prism Query

A dependency-free Rust crate for asking what an explicit local simulation
will do near an observer under several possible actions. The host supplies
its current snapshot, update rule and the action schedule. The crate plans
the required work and returns the requested states for every scenario.

```rust
use prism_query::Plan;

let plan = Plan::compile(
    &[[0, 0, 0]], 3, 2,
    [[0, 0, 0], [-1, 0, 0]],
    128,
    |scenario, tick, cell| u32::from(scenario == 1 && tick == 0 && cell == [0, 0, 0]),
)?;
let mut scratch = vec![0_i64; plan.scratch_len()];
let mut output = vec![0; plan.output_len()];
plan.evaluate_at(
    [500, 0, 0], &mut scratch, &mut output,
    |_| 1,
    |_, _, token, [center, upstream]| center + upstream + i64::from(token),
)?;
assert_eq!(output, [8, 9]);
# Ok::<(), prism_query::Error>(())
```

Use `prism-query = { path = "path/to/prism-query" }` in your Cargo manifest.
Compile once for a fixed horizon, probe layout, stencil and relative action
schedule. Supply a fresh consistent snapshot each call. Keep a separate
scratch buffer for each worker. The hot path allocates no memory inside
Prism. A translated plan moves both probes and actions. Use it where the
same stencil remains valid, or handle boundaries through consistent
ghost cells. There is no engine or graphics dependency.

The callback must be deterministic. Every evolving value it reads must
arrive through a declared dependency or the local action token. Immutable
coefficients may be read from the host. A global pressure solve, adaptive
global time step, or cross-cell in-place update needs a corresponding
dependency model. Keep design-time plan preparation off the frame thread.
Memory and time scale with the local query and the number of distinct action
histories. The crate is an initial integration candidate with a Rust API.
Platform qualification and engine integration measurements are open.

From the repository root, run `cargo test --release -p prism-query` and
`cargo run --release -p prism-query --example measure`. The second command
writes per-request data to stdout and a summary to stderr. The artifact
includes the proof, the timing data and the earlier specialist fluid study.

For decision-only applications, `Plan::prepare_selection()` prepares an
index for up to 64 scenarios. It runs just the dependencies of the supplied
scenario mask and leaves unselected outputs unchanged. A caller can use
this after excluding scenarios with externally established loss bounds.
The [nonlinear transport example](examples/certified_transport.rs) shows
the full certificate and exact fallback. A scenario mask alone carries
no correctness guarantee about the decision.
