# Prism · deciding when to resolve more

**RB Labs · 24 December 2026 · research experiment**

The joint target was 99.5% exact action choice and sub-millisecond evaluation of 17 futures. We evaluated the same smoke-shutoff task on 120 newly simulated scenes. We also transferred the decision algorithm to an independent damped surface-wave solver.

| System | Earlier or unverified predictor | Adaptive decision | p95 query | All repeat timings below 1 ms |
|---|---:|---:|---:|---:|
| Smoke, Blender Mantaflow 32³ | 311/480 (64.79%) | 364/480 (75.83%) | 0.194 ms | 7,680/7,680 |
| Water, integer wave solver 64² | 673/1,024 (65.72%) | 1,024/1,024 (100%) | 0.00854 ms first run | 8,192/8,192 |

Water meets the joint target on the specified equation, with mathematically bounded uncertainty. Smoke meets the latency target and improves decision accuracy, but misses the exact action target. These tests use distinct physical systems, predictors, inputs and observables.

[Protocol](protocol.md) · [Smoke analysis and reproduction](smoke/README.md) · [Water analysis and reproduction](water/README.md) · [Lean proof](../../proof/RefinedDecision.lean)

![A water height query whose initial learned decision is corrected through a certified bound](water/probe.png)

## Certified decisions

Given a known local state evolution, propagate its dependence on unresolved inputs to a queried observable, enclose those inputs by intervals and stop when every allowed value gives the same optimal action. The water equation is linear. It admits a shared adjoint for the no-inlet height and each of the 17 inlet effects. This means all alternatives have the form $B+S_d$, with shared unknown baseline $B$ and known signed offsets $S_d$.

In [RefinedDecision.lean](../../proof/RefinedDecision.lean), Lean 4.35 checks the following:

- A signed contribution with an unread low-bit suffix in $[0,M]$ has interval $[c a+\min(0,cM),c a+\max(0,cM)]$.
- The sum of such intervals encloses the full sum, including when input values are correlated.
- The pairwise difference in absolute target loss is monotone in the shared baseline or residual. If the same candidate beats every rival at both endpoints, with strict preference against later competitors, it wins throughout. Ties follow the specified rule.

The [axiom audit](lean.txt) uses only standard Lean axioms and contains no admitted proof. The proof concerns the mathematical interval and nearest-action comparison. The actual solver correspondence and integer bounds are established in the water derivation and checked against the independent dense simulation and stress tests.

The water implementation consults 82% of the logical input bits of the exact local weighted sum on average. It needs both the locality rule and exact fallback. Fixed full-precision local evaluation was faster on this grid. The potential storage and bandwidth gains from selective precision warrant testing at larger scales.

For smoke, the saved learned model only sees the template and two density frames. It lacks a certified enclosure of the complete simulator state, including velocity and pressure. An empirical small-margin gate can prioritize the expensive field network but does not validate its physical prediction. The exact low-bit choice check in smoke applies only to already computed predicted scores. We do not count its logical precision savings as physical simulation or memory savings.

**Evidence boundary.** Both query timings cover all 17 action scores (or certified height intervals) and the final choice, including necessary refinement. They exclude initial observation construction, file access and rendering. The smoke path includes compressed checkpoint restoration. Neither experiment gives an integrated game frame rate.

## Validation

All 2,040 new smoke histories were hashed and validated by the independent [group E audit](bakes/README.md). Rebuilt smoke native code reproduced the frozen executable, regenerated training parameters byte for byte and reproduced all fresh predictions. Water replay reproduced every held-out decision and bound. All 47 pre-existing Rust tests passed. The new Lean proof was checked with warnings treated as errors.

The 2,040 large simulation files and configurations are preserved locally under the ignored `target/prism-replay/prism-group-e.tar.zst` archive. All 4,081 archived files were compared with their originals. Code, weights, per-request records, manifests and the linked proof are tracked in the research repository.
