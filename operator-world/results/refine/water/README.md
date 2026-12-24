# Water waves · choosing an inflow shutoff time

A gauge sits in a pool with reflecting walls and incident waves. Choose one of 17 inlet schedules to bring the gauge closest to its requested height after 16 ticks. The water experiment transfers the decision rule to a **known, linear, damped surface-wave model**. It has a new fitted predictor. Smoke weights, 3D liquid transport, spray particles, free-surface breaking and game rendering are outside this test.

**The hybrid reproduced the full simulator's preferred action in 1,024 of 1,024 fresh scenes.** The unverified predictor chose it 673 times. The certificate corrected all 351 errors. Every one of the 4,096 timed hybrid requests completed within 1 ms on one M4 Max CPU thread, including all refinements. The simplest exact local method was faster. The main reason for the low latency is that this equation admits one shared backward computation for all 17 actions.

![A gauge target of 229.8. The first incorrect estimate chooses 9, while bounds after one refinement certify 7.](probe.png)

[Protocol](protocol.md) · [Lock](lock.sha256) · [Solver](water.cpp) · [Training](fit.py) · [Measurements](report.txt) · [Digital decision trace](decisions.csv) · [Timings](trials.csv) · [Independent score audit](audit.py)

## Test and controls

We generated 2,048 training scenes, used separate development and stress seeds, then froze the code, 339 fitted coefficients and test protocol before evaluating IDs 5000–6023. Each held-out ID generates **one** scene and target. The four timings per scene repeat that decision. The test contains 17,408 distinct within-scene outcomes, with all 17 preferred delays represented in the sample. All 161 requests outside their scene's attainable range stayed in the score. No measured scene had an exact tie. Separate [stress tests](stress.txt) exercise 192 pairwise midpoints plus offsets by a single integer numeral on either side, including all-identical options, fully blocked propagation and extreme signed inputs.

| Method | Exact choices | Median ms | p95 ms | Maximum ms |
|---|---:|---:|---:|---:|
| Full reference, one forward solve per action | reference | 1.574625 | 1.883931 | 5.289500 |
| Fixed full-precision local computation | 1,024 | 0.005750 | 0.006791 | 0.680959 |
| Ridge background estimate and exact inlet effects | 673 | 0.004875 | 0.005625 | 0.080792 |
| Shave and local certificate alone | 1,024 | 0.006958 | 0.008219 | 0.143416 |
| Ridge proposal, certificate and refinement | 1,024 | 0.007250 | 0.008542 | 0.099542 |

Each local method constructs its own adjoint and 17 inlet offsets inside the timer. It includes reading the state, prediction or enclosure, final choice and any retries. The reference times the 17 separate dense solves and choice once per scene. The local methods use one warmup each and four trials in balanced order after that reference. This compares resident-state requests. Scene and target generation, the initial two-plane encoding, off-line fitting, output logging and equivalence checks are outside timing. The reference is intentionally independent and makes no attempt to share common prefixes. The fixed exact local method is a much stronger latency comparator.

### When does it think harder?

| Last precision read by the hybrid | Scenes |
|---|---:|
| High bits alone certified the learned choice | 134 |
| Read the remaining bits within radius 9 | 463 |
| Extend to radius 11 | 331 |
| Complete the exact radius-16 dependency region | 96 |

The last three rows include both correct and incorrect initial proposals. The test is whether any permitted completion of the unread state can change the choice. Uncertainty forces refinement even when the initial guess happens to be right. The hybrid stopped before full refinement in 928 scenes and consulted 405,327 of 881,326 low nibbles with nonzero weight. This is 82.0% of the logical input bits of the exact weighted sum counting the initial high bytes. This calculation excludes the separate predictor patch and setup, does not model bytes fetched from cache, and yields no latency win over fixed precision here.

The [illustration](figure.py) selects the first raw mistake in ascending test ID. For scene 5001 the regression proposes tick 9. Reading 289 of 712 relevant low nibbles narrows the height for shutoff at tick 7 to 220.6–237.3. Any remaining uncertainty in the initial waves shifts every candidate by the same amount. Across the entire interval 7 wins. The independently simulated final height is 229.4.

## Exactness argument for this model

Let h₀ and h₋₁ be signed free-surface displacements on a 64 × 64 grid. Each lies in [−2048, 2047] in arbitrary fixed height units. Six incident plane waves create these two frames. Four random reflecting barriers remove undirected connections from the four-neighbor grid. A removed connection carries no flux. Let L be the signed neighbor difference operator, so (Lh)ᵢ sums hⱼ − hᵢ over open neighbors. In grid units the update is

    hₜ = hₜ₋₁ + (3/4)(hₜ₋₁ − hₜ₋₂) + (1/4)Lhₜ₋₁ + [t ≤ d] uₜ.

The velocity increment retains 3/4 of the previous velocity. The propagation coefficient is 1/4. The forcing is a height kick at a source near the gauge with a weak 5 × 5 skirt. The skirt reaches the gauge, so a final-tick input can still change the height. We choose the target from the nominal inlet intensity without consulting final trajectories. Water depth, overflow, nonlinear waves and physical units are not inferred.

For A = 7I + L and Hₜ = 4ᵗhₜ, the first update is H₁ = A h₀ − 3 h₋₁ + 4 [d ≥ 1] u₁. From t = 2 onward it is Hₜ = A Hₜ₋₁ − 12 Hₜ₋₂ + 4ᵗ [t ≤ d] uₜ. The dense implementation evaluates edge fluxes directly. No intermediate rounding is required.

**Locality.** Let g₀ be a unit impulse at the gauge and g₋₁ = 0. Advance gᵣ = Aᵀgᵣ₋₁ − 12gᵣ₋₂. Every multiplication can propagate at most one cardinal edge, which inductively gives Manhattan support ≤ r. A is symmetric here. The backward pass updates 3,280 sites over the 16 expanding diamonds. Initial observations outside radius 16 for h₀ or radius 15 for h₋₁ have exactly zero influence. Expanding the recurrence gives the gauge numerator

    B = g₁₆ · h₀ − 3 g₁₅ · h₋₁
    S₀ = 0
    S_d = S_{d−1} + 4ᵈ g_{16−d} · u_d
    H₁₆(gauge, d) = B + S_d.

The signed wave response can be computed once per scene. Switching the inlet changes S_d while B is the same for all options. This decomposition relies on linearity, common forcing while open and time-independent geometry. A newly moving wall or nonlinear flow needs a different bound.

**Learning.** The ridge predictor estimates B / 4¹⁶ from high bits of the two observed frames in a 13 × 13 patch. Features are 169 recent heights, 169 temporal differences and an intercept, with penalty 0.1 on all coefficients. The raw option scores still use the analytical S_d. The certificate tolerates arbitrarily bad proposals. It assumes no bound on neural or regression error.

**Shave.** Store x + 2048 as a separate high byte and packed four-bit suffix. The byte gives an integer interval [a, a+15] for x. For each nonzero signed coefficient c in B add c a + min(0, 15c) to the lower bound and c a + max(0, 15c) to the upper. This encloses every compatible B. Upon reading a suffix, replace that term's interval by its exact contribution. Signed responses and overlapping influences need no independence assumption.

**Decision.** For target numerator K choose the latest minimizing delay of |B + S_d − K|. For any two options, the difference of squared losses is affine in B. If the same delay wins at both endpoints, it wins throughout. Strict preference is required against a later competitor at both endpoints. The hybrid checks its proposal against each rival at the worst endpoint, equivalent by the monotonicity of the difference of the two absolute distances. On failure it reads low nibbles within radius 9, then 11, then 16 as needed, checking both endpoint winners each time. Full refinement forces the interval to a singleton. Every measured local switch offset was checked against the difference of independently simulated heights. The Python audit recomputes preferred actions and both endpoint winners from the retained trace using arbitrary-precision integers.

**Arithmetic.** A has nonnegative entries with row and column sums 7. Injection at a site is at most 900. A conservative bound on absolute sums for the scaled recurrence is b₀ = 2048, b₁ = 10 × 2048 + 4 × 900, bₜ = 7bₜ₋₁ + 12bₜ₋₂ + 900 × 4ᵗ. This dominates absolute contributions before cancellation, including interval endpoints and all partial inlet offsets. At t = 16, b₁₆ = 1,977,031,351,831,344,944. The unsimplified dense flux expression is bounded by 15b₁₅ + 12b₁₄ + 900 × 4¹⁶ < 3.86 × 10¹⁸. Target construction stays under 4.21 × 10¹⁸. Signed 64-bit arithmetic suffices on this horizon. The same bounds must be reconsidered for larger grids with longer horizons or stronger inputs. Prediction uses floating point only to propose a delay. Address and undefined-behavior sanitizer replays reproduced all 1,024 decision rows apart from timing.

## Reproduction

Run in this directory on Apple Silicon with Clang, Python 3.11 and NumPy. Figure generation additionally uses Matplotlib. Input waves use platform trigonometric functions, and ridge training can vary across libraries. Replay with the stored weights to check the main result.

```sh
set -eu
shasum -a 256 -c lock.sha256
python3.11 -B audit.py | cmp - report.txt
out=$(mktemp -d)
clang++ -O3 -Wall -Wextra -std=c++20 -ffp-contract=off water.cpp -o "$out/water"
"$out/water" model.f64 check
"$out/water" model.f64 5000 1024 4 "$out"
python3.11 -B audit.py "$out"
cut -d, -f1-3,5- decisions.csv > "$out/saved"
cut -d, -f1-3,5- "$out/decisions.csv" | cmp - "$out/saved"
python3.11 -B fit.py "$out/water" "$out/fitted.f64"
python3.11 -B figure.py "$out/probe.png"
```

The [Lean replay proof](../../../proof/RefinedDecision.lean) checks signed low-bit intervals, sums of intervals and endpoint-optimality with the specified tie rule. A second complete [native replay](replay/report.txt) reproduced every decision and bound, with hybrid p95 0.007542 ms and all 4,096 repeat calls below a millisecond.
