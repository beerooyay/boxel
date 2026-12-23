# From diffusive footprints to exact threshold queries

The three continuum numbers check out. The proposed complexity claims require **a cost model, a joint law for the field and thresholds, and an aggregate residual certificate**. An area ratio between two physical laws gives no speedup for solving either one at fixed physics.

## Independent numerical check

Run `python3.11 -B check.py` with NumPy here. [Output](numbers.txt) covers Tables 1–2 of Rouyea & Bourgeois, *Certified Locality in Diffusive Simulation*, October 2026 local PDF, p. 14. The numbering differs from [the implementation notes](../../../../docs/certificate.md) in places. For instance, 6.7 is an example in this PDF. Use the headings and formulas to identify the claims.

In two dimensions a point impulse gives
`u(r,t) = A exp(−r²/(4Dt) − kt)/(4πDt)`. At the edge of the ever-above-ε disk, the maximizing time satisfies
`r² = 4Dt(1+kt)` and `log((A/ε)/(4πDt)) = 1+2kt`.
The latter has exactly one positive root by monotonicity. The script bisects it and substitutes back into the kernel. For k=0 the area is exactly A/(eε).

| A/ε | Undamped area | Damped area at √(D/k)=5 | Damped radius |
|---:|---:|---:|---:|
| 9×255 | 844.2833 | — | — |
| 10¹⁰ | 3,678,794,411.7 | 18,326.70 | 76.3778 |

The ratio 200,734 compares areas **after introducing dissipation**. The exact damped envelope matters at finite scale. The leading log-squared asymptote alone does not reproduce the table.

Remark 3.3 replaces a saturated 3×3 patch by a point carrying its mass. At unit steps, D=.2, k=0 and ε=1/255, our separate five-point lattice run gives 845 visited sites for both initializations, with lifetimes 913 and 912 respectively. The point starts at 9 without clipping. Its 524,108 active cell-steps after initialization agree with Table 1. Including step zero gives 524,109. The actual patch gives 524,208 including step zero. These are observed strict comparisons. The implementation's conservative undamped cone keeps 889 cells. Neither rounding 844.28 nor the mass alone certifies an arbitrary source shape.

**Numerical guard.** The first quadrant is mirrored across both axes and paths are killed when a coordinate reaches ±241. By step 1000 the omitted mass is bounded by `9·4 exp(−240²/(2·1000))` since each signed coordinate starts at most 1 and has centered increments bounded by 1. Apply the exponential maximal inequality to each signed walk and union bound. The binary64 five-term average is sup-norm nonexpansive in exact arithmetic. With magnitudes below 10, six unit roundoffs times 10 per step cover the four additions and division, including negligible underflow. The total guard in the output is smaller than every observed threshold gap. After the first all-below step the exact maximum cannot grow.

## What a logarithmic average means

Take the *proxy* `W=min(N,c/M)`, c=A/e, for an undamped footprint capped at N sites with random positive tolerance or margin M. For uniform M on (0,1) and N≥c, integrate on either side of c/N to get
`E W = c(1+log(N/c))`. Rounding up to whole cells adds less than one. More generally integrate `P(W>t)=P(M<c/t)` for 0<t<N. If the near-zero CDF is proportional to m^α with α>0, the order is N^(1−α) for α<1, log N for α=1 and constant for α>1. An atom at zero costs linear work in this proxy. A deterministic positive gap costs constant work.

An equivalent spatial calculation for a single point uses one uniform tolerance per site. The expected count ever touched is the sum of the clipped peak heights, by linearity even for correlated tolerances. In a centered 2D disk of N sites the 1/r² continuum peaks give a harmonic shell sum. Damped peaks are exponentially summable. This computes footprint, **not** the work of advancing each site through time. Even the undamped continuum space-time volume is `(A/ε)²/(16πD)`, which quadruples on halving ε while area doubles. At a fixed finite lattice horizon strict stencil locality can instead cap the cost independently of N.

## Sufficient theorem for overlapping events

Consider one query `X>θ` on the **final aggregate**. Let `M=|X−θ|`. At level j≥0 obtain a valid enclosing interval [Lⱼ,Uⱼ]. Return true when Lⱼ>θ, false when Uⱼ≤θ, and refine otherwise. Assume, uniformly over system size,

1. The aggregate interval width is at most `B exp(−aj)` with a,B>0.
2. `P(M≤t) ≤ C t^α` for some α>0 and small t>0. Increase C to cover larger t. A bounded conditional density of θ given X suffices with α=1.
3. The mean cost of level j **conditional on reaching it** is at most `K(j+1)^p`, p≥0, including event discovery and replay.

Then this returns the correct bit almost surely with bounded expected work. Indeed, if T is the first decided level, `T>j` forces `M≤Uⱼ−Lⱼ`. The reach probabilities tend to zero. Sum the nonnegative cost of each reached level to get

```
E work ≤ K + K Σ_{j≥1} (1+j)^p min(1, C B^α exp(−aα(j−1))) < ∞.
```

No independence between sources, levels or queries is needed. Even a random B with a uniformly bounded q-th moment, q>0, suffices. Split the event at `M≤exp(−ajq/(q+α))` and apply Markov to `B≥exp(ajα/(q+α))` on the complement. Both tails decay exponentially. With deterministic B, an exact O(N^b) fallback after `ceil(b log N/(aα))` levels adds bounded expected work. N queries can still cost O(N) in expectation. Worst-case frame time needs separate evidence.

**Constructive overlap case.** For the exact stencil of [§1](../../../../docs/certificate.md), take 0<f<1 and 4a+f≤1, with state in [0,1]. Bracket the state j steps back by all zeros and all ones on the radius-j Manhattan ball. Replay identical local forcing on the two states, shrinking the ball by one per step. All dependencies of the center are present. The sup gap after each diffusion step is at most (1−f) times the old gap. Prescribed clipped additions and drains are monotone and 1-Lipschitz however many overlap. Thus width ≤(1−f)^j. At a known initial time replay exactly. With constant-cost indexed forcing per site-step this costs O((1+j)³) in 2D. Unbounded event scans, unbounded sheet values or forcing controlled by unresolved states require their own bounds.

An alternative for additive pulses uses the lattice diamond of Theorem 6.4. If all past omitted positive mass per site totals at most m, the contribution from beyond radius j in 2D is at most
`4m z^(j+1)((j+1)/(1−z)+z/(1−z)²)`, where z=exp(−acosh(1+k/(4D))) at unit spacing. Sum 4s sites in shell s using the envelope z^s. This is bounded by a constant times z^(j/2) for k>0. Per-event decay alone fails with unrestricted multiplicities. Two inputs of 0.6θ already defeat separate tests at θ. In the undamped case, placing unit pulses at each shell's peak time can accumulate a divergent harmonic sum in the unbounded additive model.

**Failure cases.** Absence of ties alone is insufficient. Let M=exp(−Y), with P(Y≥y)=1/(1+y) for y≥0, X=θ+M and intervals X±exp(−j). Reach probabilities are harmonic even with exponentially shrinking width. Clipping and quantization can put positive probability exactly on θ. Intervals straddling a tie may never decide. Provide a finite exact fallback or a certified discrete comparison.

## What halving actually guarantees

Suppose full recomputation at interval **width** ε costs exactly c/ε. For 0<M≤ε₀ take εⱼ=ε₀/2ʲ until the first εⱼ<M. The last width is at least M/2. Summing restarts costs `(2−2^(−j))c/εⱼ < 4c/M`. This is an upper bound relative to the ideal margin scale. Actual cost depends on when a decision becomes certain. Integer ceilings add less than j+1. If ε is a two-sided error radius the sufficient width is 2ε and the analogous bound is 8c/M. For damped log-squared area, full restart costs grow like j² and their sum like j³. There is no universal fourfold guarantee.

**Machine checks.** The implementation gives [a live one-sided bound](../../../../docs/certificate.md) including rounding, tails, retired mass and far districts. Use [v,v+B] and intersect with the valid physical range where appropriate. The requested tolerance can be exceeded. A rounding floor invalidates indefinite exponential shrinkage. For example, nearest-integer rounding sends 0.9·1 back to 1. For exact stored codes X=i/Q use `ceil(QL)≤i≤floor(QU)` and compare `i>floor(Qθ)` with exact or certified outward endpoint calculations. For a continuous value rounded to a code, use the actual half-step boundaries and tie rule instead. An 8-bit tolerance by itself does not ensure identical rounded colors.

### Inclusive integer sensors

The [sensor protocol](../protocol.md) uses X≥θ, so reverse the boundary conventions above. Return true for L≥θ and false for U<θ. For code X=i/Q and a real threshold, compare i≥ceil(Qθ). If the integer threshold t is uniform in {1,…,Q} and independent of the entire sequence of unconditioned interval bounds [lⱼ,uⱼ] in code units, a **nested**, threshold-independent refinement has

`P(T>j | all bounds) = (uⱼ−lⱼ)/Q`.

Exactly the integers lⱼ<t≤uⱼ remain undecided, even with ties. A conditional point-mass bound C/Q yields the corresponding upper bound. Use the intersection of bounds across levels. A fixed threshold selected from the true output as a stress test does not have this law.

For one scalar monotone update `g(i)=clip_[0,Q](s+floor(m i/Q))` with integer s, 0≤m≤Q and target 1≤t≤Q, the inclusive preimage g(i)≥t is all inputs when s≥t, none when s<t and m=0, and otherwise

`i ≥ ceil((t−s)Q/m)`.

A cutoff above Q means none. This follows by undoing the outside clip at an interior or upper-end inclusive cutoff and using floor(x)≥n iff x≥n for integer n. Compute the numerator in a sufficiently wide integer and apply one inverse per step, preserving every floor. This rule is specific to the displayed recurrence.

There is no universal discrete contraction. Set s=1, m=Q−1 and Q≥2. Then g(0)=1 and **every positive code is fixed**. Starting with [0,Q] leaves [1,Q] forever, even though m/Q<1. A uniform integer threshold is unresolved with probability (Q−1)/Q at every positive depth. An exact fallback to the known starting state is necessary in that case. The script checks the inverse exhaustively for small Q and this counterexample at Q=65535.

## Closest published precedents

- [Elfverson, Hellman & Målqvist (2016), Algorithm 1 and Lemma 5.2](https://publications.lib.chalmers.se/records/fulltext/252170/local_252170.pdf#page=9) already stop refinement when an error bound cannot change a threshold decision and sum level costs weighted by reach probabilities under a Lipschitz CDF. This is the closest direct precedent. Their estimator permits a prescribed terminal accuracy.
- [Łatuszyński et al. (2011), §2](https://probability.ca/jeff/ftpdir/Latuszynski2.pdf#page=3) give the random-uniform-threshold version with progressively tighter probability bounds for exact simulation.
- [Perfect sampling from spatial mixing (2022), Theorem 1.1](https://onlinelibrary.wiley.com/doi/10.1002/rsa.21079) compares spatial decay against graph neighborhood growth in exact Gibbs sampling, a related but distinct task.
- [Chrobak et al. (2008), §2](https://www.cs.ucr.edu/~neal/Chrobak08Online.pdf#page=3) analyze the factor-four deterministic doubling strategy for online bidding. Here the bids correspond to the costs of full restarts. Geometrically increasing **work** rather than precision can be appropriate when area grows like log².

The defensible research question is whether an inexpensive **machine-valid aggregate bound** plus real workload margins saves end-to-end work at exact decisions under overlap. The generic stopping rule already has substantial prior art. The stencil argument does not certify learned rollouts or a different fluid solver.
