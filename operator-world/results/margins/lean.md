# What the threshold proofs establish

**RB Labs · 23 December 2026 · Lean 4.35.0**

[MarginDecision.lean](../../proof/MarginDecision.lean) and [OpticalDecision.lean](../../proof/OpticalDecision.lean) use exact integer arithmetic. They concern a yes/no observable with ties included. Each theorem has a separate contract.

## 1. A decision from an interval

Given an exact value $x$ in $[l,h]$, accept if $l \ge T$, reject if $h<T$, and compute the exact value otherwise. An unresolved query satisfies $l<T\le h$. Consequently $|x-T|\le h-l$. For an estimate with guaranteed absolute error $B$, every unresolved query lies within $2B$ of the threshold. This implication runs in one direction. Ties can resolve early, including the singleton interval $[T,T]$.

## 2. Forgetting old forcing

`Dynamics.bracket` allows an unknown world state between zero and a pointwise cap. Replay the same last $k$ actions, at the original times, from each extreme. If every step preserves that range and is nondecreasing in the state on its read set, the two results enclose the original run. Overlapping events can be included in the shared forcing. `Dynamics.nested` proves that extending this history backward cannot widen either endpoint at the same target time. A strict contraction or eventual separation from the threshold requires an additional argument.

`Dynamics.masked_bracket` permits an arbitrary spatial mask at each step. At omitted sites the lower computation returns zero and the upper computation returns the cap. Induction through the tracked sites establishes enclosure even if the bounds at the omitted sites are independently reset every tick. The actual run may be fully correlated. This covers the mathematical open boundary used by the narrow replay. GPU tile arithmetic and address calculations are tested separately.

`stencil` instantiates the hypotheses for nonnegative integer weights, a signed source added before floor division by a positive denominator, and clamping to the site range. A single self-read yields a forced scalar reservoir. Negative learned weights or state-dependent coefficients require a separate monotonicity proof.

## 3. Finite work at a measured population size

For $N$ queries let $s_i$ count those still unresolved at level $i$. Assume $2^i s_i\le CN$ through the tested horizon for a fixed integer $C$. If the per-survivor charge is $c_i$ and a nonnegative integer potential satisfies $2c_i+P_{i+1}\le2P_i$, then

$$
\sum_{i=0}^{L-1}s_i c_i \le CN P_0.
$$

`work_bound` proves this by carrying the unspent potential $CN P_i/2^i$ and clearing denominators. The cubic charge $(i+1)^3$ gives $P_0=52$, and the quartic charge $(i+1)^4$ gives $P_0=300$. Charge multipliers such as the two endpoint trajectories must be applied separately. `margin_work` derives the quartic bound if the count of true margins at most $2B_i$ satisfies the geometric premise. This is a sufficient empirical condition. A concentration of exact ties can violate it. The proof counts refinement charges only. Initial estimates and terminal fallbacks outside those levels must also be priced. A timing claim requires measurements.

## 4. Pulling a cutoff through integer optical compositing

With $Q=65536$, $M=65535$, a segment maps the rear value $x$ to $\lfloor(c+tx)/Q\rfloor$, where $c=(Q-t)s$, $0\le t\le Q$ and $0\le s,x\le M$. The output reaches threshold $k$ exactly when $c+tx\ge Qk$. Return cutoff 0 if $Qk\le c$, cutoff $Q$ if $Qk>c+tM$, otherwise $1+\lfloor(Qk-c-1)/t\rfloor$. The two guards cover $t=0$.

`sweep_exact` proves a front-to-back threshold scan agrees with the full fold from background to camera, preserving every integer floor. `stop_exact` allows the unread tail to be entirely arbitrary once a sentinel cutoff occurs. `unresolved_witnesses` shows sharpness for unconstrained rear values. If the cutoff remains in $[1,M]$, backgrounds zero and $M$ yield opposite decisions. Additional knowledge of a restricted suffix can still justify earlier stopping.

Test sentinels **before** multiplying. The product $Q\cdot Q=2^{32}$ overflows a 32-bit unsigned integer. `guarded_u32` checks the two numerator bounds for $k\le M$. Source and transmission must be independent of the unknown rear value. The theorem is scalar. It neither reconstructs color nor proves the Metal implementation equivalent to the specification.

## Verification

From the repository root, run the following with Lean 4.35.0. The included axiom audits report only standard Lean foundations, with no admitted steps.

```sh
lean -DwarningAsError=true operator-world/proof/MarginDecision.lean
lean -DwarningAsError=true operator-world/proof/OpticalDecision.lean
```
