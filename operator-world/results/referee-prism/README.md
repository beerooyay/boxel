# Referee report on the live Shave preprint

**Recommendation.** Revise before posting as a systems preprint. Preserve the narrow engineering result. The draft does not yet establish an optimal information requirement, a new general stopping theorem, or savings for arbitrary physics or learned world models. The existing manuscript and archive are unchanged.

## Findings that change the result

1. **The sweep mixes distinct kinds of decisions.** Of the 1,024 targets in the moderate sweep, 497 lie outside the exact achievable score range. All 497 were settled without replay. Of the 527 in range, 505 were settled. For the wide sweep, 852 targets lie outside the range and all 852 were settled. Only 46 of the 172 in range were settled. Outside-range targets are legitimate when a controller asks for an impossible target, but their fraction is a property of this generator. Report the breakdown next to the abstract numbers.
2. **Reading fewer bits is not the main runtime mechanism here.** The same ray calculation using exact values at the same starting cells certifies more cases, with nearly the same initial pass cost on this resident dataset. The split-word layout saves logical payload and enables a prefix-first policy. The scope of the measured time benefit is mostly spatial and operator-specific.
3. **An attainable-target test sharpens the claim.** On the same sweep snapshots, use the same deterministic quantile inside each snapshot's exact outcome range. This is a controlled stress test on the existing snapshots. The exact range is used solely for target generation outside timing. Compare every strategy against exact shared replay on that target.

| Attainable set | Prefix alone, certified before exact replay | Full-word ray alone, certified before exact replay | Exact replay median / p95 | Prefix then full words, median / p95 |
|---|---:|---:|---:|---:|
| Moderate | 982 / 1,024 | 996 / 1,024 | 103.4 / 108.4 µs | 4.8 / 5.8 µs |
| Wide | 299 / 1,024 | 646 / 1,024 | 103.4 / 107.7 µs | 5.8 / 103.0 µs |

The wide full-word mode measured 4.9 µs median and 101.8 µs p95. Wide prefix-only measured 96.9 µs median and 103.5 µs p95. All timed attainable-target choices matched the exact reference. The uncertified midpoint guess agreed in 1,020 moderate and 987 wide attainable cases, but only 362 and 419 deliberately near-tie cases. Static cap-only ray bounds certified no query outright.

## Scope before posting

* Cite [Sui and Tang](https://arxiv.org/abs/2610.14996) for exact interval-based selection, hindsight certificates and prediction-guided reads, and [Zhang and Wang](https://arxiv.org/abs/2612.36767) for certified candidate re-screening with learned world models. Distinguish the measured optical construction and shared fallback from the prior decision rule.
* Lean checks the structural prefix and decision proofs. It does not check the optical kernel's complete IEEE-754 implementation. Give an explicit budget for binary32 transport and binary64 coefficient evaluation if advertising a machine-level certificate. State the preconditions on finite caps, straight rays, source count, and rounding. The laser comparison does not validate hardware safety or machine-level outward rounding.
* The results come from one host and resident data. Setup and snapshot preparation are separate. Logical payload is not measured bandwidth or energy. A closed-loop run with changing snapshots, an independent scene set and a second host bear more directly on the cost a hobbyist would see. Keep the laser and Mantaflow material outside the headline.

## What is the least you need to read?

Fix the simulator, admissible completions, horizon, objective, tie rule and read costs. A certificate forces the same action across every admissible completion, in the established [decision-tree sense](https://homepages.cwi.nl/~rdewolf/publ/other/tcs.pdf). The smallest certificate for the actual world is a hindsight quantity. The work to discover one online is a separate quantity. The number of futures alone provides no nontrivial bound. Even two actions can choose on whether any of arbitrarily many bits is on. At an all-off snapshot, a completion can flip each still-unread bit and change the answer. Arbitrarily many actions can also require zero reads when one always wins.

The new [Lean file](../../proof/DecisionRead.lean) checks that lower-bound example and an exact test for affine pairwise margins on independent boxes. Subtract competing scores symbolically first. For each input, select the endpoint that hurts the incumbent most. That corner is feasible, so the test is sufficient when it passes and gives a counterexample completion when it fails. Common uncertain contributions cancel. This is a baseline mathematical result and a starting point for the nonlinear question. It does not establish priority or an optimal adaptive reading policy.

The research target is a certified enclosure directly on the nonlinear difference between two action losses. Compare its observed read cost against both ray controls, and derive a bound that depends on influence and margin, with a matching example for a meaningful class. A learned policy can propose the next read. Certification establishes when to commit.

## Reproduce

    cargo run --release -p prism-query --example certified_transport -- --referee > fresh.csv
    python3 operator-world/results/referee-prism/audit.py
    lean -DwarningAsError=true operator-world/proof/DecisionRead.lean

Original sweep and near-tie diagnostic rows time just the ray comparison. Attainable rows time the complete decision with fallback. The reference implementation and snapshot generator remain the same. The paper was neither changed nor posted in this audit.
