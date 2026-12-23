import Std

/-!
Threshold decisions from partial information.

All bounds refer to the same stored integer observable as the full run.
An estimate needs an actual error envelope. The separate replay theorem
gives another source of intervals for order-preserving updates. The final
work bound is conditional on survivor counts, not a distributional claim.
-/

namespace MarginDecision

/-- A tie with the threshold is positive. If the endpoints do not agree
    on the decision, ask for more evidence. -/
def classify (lo hi threshold : Int) : Option Bool :=
  if threshold ≤ lo then some true
  else if hi < threshold then some false
  else none

theorem classify_sound {lo hi x : Int} (h₁ : lo ≤ x) (h₂ : x ≤ hi)
    (threshold : Int) {b : Bool} (h : classify lo hi threshold = some b) :
    b = decide (threshold ≤ x) := by
  unfold classify at h
  split at h
  · have ht : threshold ≤ x := by omega
    simpa [ht] using (Option.some.inj h).symm
  · split at h
    · have ht : ¬ threshold ≤ x := by omega
      simpa [ht] using (Option.some.inj h).symm
    · contradiction

/-- The expensive scalar is demanded only when the interval straddles
    the decision boundary. -/
def answer (lo hi threshold : Int) (fallback : Unit → Int) : Bool :=
  match classify lo hi threshold with
  | some b => b
  | none => decide (threshold ≤ fallback ())

theorem answer_exact {lo hi : Int} (threshold : Int) (fallback : Unit → Int)
    (h₁ : lo ≤ fallback ()) (h₂ : fallback () ≤ hi) :
    answer lo hi threshold fallback = decide (threshold ≤ fallback ()) := by
  unfold answer
  cases h : classify lo hi threshold with
  | some b => exact classify_sound h₁ h₂ threshold h
  | none => rfl

theorem unresolved_iff (lo hi threshold : Int) :
    classify lo hi threshold = none ↔ lo < threshold ∧ threshold ≤ hi := by
  unfold classify
  split
  · simp; omega
  · split
    · simp; omega
    · simp; omega

/-- An unresolved interval can occur only within its width of the true
    threshold. This also handles asymmetric intervals and exact ties. -/
theorem within_width {lo hi x threshold : Int} (h₁ : lo ≤ x) (h₂ : x ≤ hi)
    (h : classify lo hi threshold = none) :
    (x - threshold).natAbs ≤ (hi - lo).toNat := by
  have edges := (unresolved_iff ..).mp h
  omega

theorem estimate_exact {estimate : Int} {B : Nat} (threshold : Int)
    (fallback : Unit → Int) (error : (estimate - fallback ()).natAbs ≤ B) :
    answer (estimate - B) (estimate + B) threshold fallback =
    decide (threshold ≤ fallback ()) :=
  answer_exact threshold fallback (by omega) (by omega)

/-- The true margin is at most twice the certified estimate error. -/
theorem unresolved_margin {estimate x threshold : Int} {B : Nat}
    (error : (estimate - x).natAbs ≤ B)
    (h : classify (estimate - B) (estimate + B) threshold = none) :
    (x - threshold).natAbs ≤ 2 * B := by
  have near := within_width (x := x) (by omega) (by omega) h
  omega

/-! Brackets from a common suffix of forced updates. -/

abbrev World (I : Type) := I → Int

/-- Every update is nondecreasing in the world values on its read set,
    for a fixed time and forcing. The forcing can combine arbitrarily many
    overlapping events. Its effect is included in the same step for all
    three trajectories. Spatially varying caps are allowed. -/
structure Dynamics (I A : Type) where
  cap : World I
  reads : I → List I
  step : Nat → A → World I → World I
  ordered : ∀ t a x y p, (∀ q ∈ reads p, x q ≤ y q) → step t a x p ≤ step t a y p
  bounded : ∀ t a x, (∀ p, 0 ≤ x p ∧ x p ≤ cap p) →
    ∀ p, 0 ≤ step t a x p ∧ step t a x p ≤ cap p

namespace Dynamics

variable {I A : Type} (r : Dynamics I A) (u : Nat → A)

def run (start : Nat) (x : World I) : Nat → World I
  | 0 => x
  | k+1 => r.step (start+k) (u (start+k)) (run start x k)

theorem run_ordered (start : Nat) {x y : World I} (h : ∀ p, x p ≤ y p) (k : Nat) :
    ∀ p, r.run u start x k p ≤ r.run u start y k p := by
  induction k with
  | zero => exact h
  | succ k ih =>
    intro p
    rw [run, run]
    exact r.ordered _ _ _ _ p (fun q _ => ih q)

theorem run_bounded {x : World I} (h : ∀ p, 0 ≤ x p ∧ x p ≤ r.cap p) (k : Nat) :
    ∀ p, 0 ≤ r.run u 0 x k p ∧ r.run u 0 x k p ≤ r.cap p := by
  induction k with
  | zero => exact h
  | succ k ih =>
    rw [run]
    exact r.bounded _ _ _ ih

theorem suffix (start k : Nat) (x : World I) :
    r.run u 0 x (start+k) = r.run u start (r.run u 0 x start) k := by
  induction k with
  | zero => rfl
  | succ k ih =>
    rw [Nat.add_succ, run, run, Nat.zero_add, ih]

/-- The entire prefix can be forgotten. Replaying only k steps from the
    extreme admissible states encloses the true trajectory at start + k. -/
theorem bracket {x : World I} (h : ∀ p, 0 ≤ x p ∧ x p ≤ r.cap p)
    (start k : Nat) (p : I) :
    r.run u start (fun _ => 0) k p ≤ r.run u 0 x (start+k) p ∧
    r.run u 0 x (start+k) p ≤ r.run u start r.cap k p := by
  have prior := r.run_bounded u h start
  rw [r.suffix u start k x]
  exact ⟨r.run_ordered u start (x := fun _ => 0) (fun q => (prior q).1) k p,
         r.run_ordered u start (y := r.cap) (fun q => (prior q).2) k p⟩

theorem decision_exact {x : World I} (h : ∀ p, 0 ≤ x p ∧ x p ≤ r.cap p)
    (start k : Nat) (p : I) (threshold : Int) :
    answer (r.run u start (fun _ => 0) k p) (r.run u start r.cap k p)
      threshold (fun _ => r.run u 0 x (start+k) p) =
    decide (threshold ≤ r.run u 0 x (start+k) p) := by
  have bounds := r.bracket u h start k p
  exact answer_exact threshold _ bounds.1 bounds.2

theorem prepend (start k : Nat) (x : World I) :
    r.run u start x (k+1) =
    r.run u (start+1) (r.step start (u start) x) k := by
  induction k with
  | zero => rfl
  | succ k ih =>
    rw [run, ih, show start+(k+1) = start+1+k by omega]
    rfl

/-- Longer suffixes cannot make the bounds wider at a fixed target time.
    The endpoints need not converge to one another. -/
theorem nested (valid : ∀ p, 0 ≤ r.cap p) (start k : Nat) (p : I) :
    r.run u (start+1) (fun _ => 0) k p ≤ r.run u start (fun _ => 0) (k+1) p ∧
    r.run u start r.cap (k+1) p ≤ r.run u (start+1) r.cap k p := by
  have low := r.bounded start (u start) (fun _ => 0)
    (fun q => ⟨Int.le_refl 0, valid q⟩)
  have high := r.bounded start (u start) r.cap
    (fun q => ⟨valid q, Int.le_refl _⟩)
  rw [r.prepend u start k _, r.prepend u start k r.cap]
  exact ⟨r.run_ordered u _ (x := fun _ => 0) (fun q => (low q).1) k p,
         r.run_ordered u _ (y := r.cap) (fun q => (high q).2) k p⟩

/-- A site outside the local calculation can inject any admissible value
    at each step. No temporal or spatial independence is required. -/
def partialRun (keep : Nat → I → Bool) (outside : World I) (start : Nat)
    (x : World I) : Nat → World I
  | 0 => x
  | k+1 => fun p => if keep (start+k) p then
      r.step (start+k) (u (start+k)) (partialRun keep outside start x k) p
    else outside p

theorem masked_bracket (keep : Nat → I → Bool) {x : World I}
    (h : ∀ p, 0 ≤ x p ∧ x p ≤ r.cap p) (start : Nat) {lo hi : World I}
    (initial : ∀ p, lo p ≤ r.run u 0 x start p ∧ r.run u 0 x start p ≤ hi p)
    (k : Nat) (p : I) :
    r.partialRun u keep (fun _ => 0) start lo k p ≤ r.run u 0 x (start+k) p ∧
    r.run u 0 x (start+k) p ≤ r.partialRun u keep r.cap start hi k p := by
  induction k generalizing p with
  | zero => exact initial p
  | succ k ih =>
    rw [partialRun, partialRun]
    by_cases active : keep (start+k) p = true
    · simp only [active, ↓reduceIte]
      rw [Nat.add_succ, run, Nat.zero_add]
      exact ⟨r.ordered _ _ _ _ p (fun q _ => (ih q).1),
             r.ordered _ _ _ _ p (fun q _ => (ih q).2)⟩
    · simp only [active]
      exact r.run_bounded u h _ p


end Dynamics

/-! A concrete class of forced integer stencils. Weights can vary with
    time, destination, and externally supplied action. A source is any
    signed integer in the numerator's units. A single self-read gives a
    scalar forced reservoir. -/

section Stencil
variable {I A : Type}

def weighted (w : I → Nat) (x : World I) : List I → Int
  | [] => 0
  | p :: ps => (w p : Int) * x p + weighted w x ps

theorem weighted_le (w : I → Nat) (x y : World I) (reads : List I)
    (h : ∀ q ∈ reads, x q ≤ y q) : weighted w x reads ≤ weighted w y reads := by
  induction reads with
  | nil => exact Int.le_refl 0
  | cons p ps ih =>
    apply Int.add_le_add
    · exact Int.mul_le_mul_of_nonneg_left (h p (by simp)) (Int.natCast_nonneg _)
    · exact ih (fun q hq => h q (by simp [hq]))

def stencil (reads : I → List I) (cap : World I) (valid : ∀ p, 0 ≤ cap p)
    (weight : Nat → A → I → I → Nat) (source : Nat → A → I → Int)
    (denom : Int) (positive : 0 < denom) : Dynamics I A where
  cap := cap
  reads := reads
  step t a x p := max 0 (min (cap p)
      ((weighted (weight t a p) x (reads p) + source t a p) / denom))
  ordered := by
    intro t a x y p h
    have le := weighted_le (weight t a p) x y (reads p) h
    have div := Int.ediv_le_ediv positive (Int.add_le_add_right le (source t a p))
    omega
  bounded := by
    intro t a x _ p
    have hi := valid p
    omega

end Stencil

/-! Finite population accounting. Each level contributes at most
    survivors(i) times cost(i). All quantities are counts or integer upper
    bounds. No independence assumption and no infinite series. -/

def work (survivors cost : Nat → Nat) : Nat → Nat
  | 0 => 0
  | k+1 => work survivors cost k + survivors k * cost k

/-- A potential paying for each refinement level suffices. The premise on
    survivors is a separate empirical or analytic burden. It is needed
    only up to the chosen horizon. -/
theorem work_bound (survivors cost potential : Nat → Nat) (budget levels : Nat)
    (tail : ∀ i, i < levels → 2 ^ i * survivors i ≤ budget)
    (pay : ∀ i, 2 * cost i + potential (i+1) ≤ 2 * potential i) :
    work survivors cost levels ≤ budget * potential 0 := by
  have ledger : 2 ^ levels * work survivors cost levels + budget * potential levels
        ≤ 2 ^ levels * (budget * potential 0) := by
    induction levels with
    | zero => simp [work]
    | succ n ih =>
      have prior := ih (fun i hi => tail i (by omega))
      have charged := Nat.mul_le_mul_right (2 * cost n) (tail n (by omega))
      have reserve := Nat.mul_le_mul_left budget (pay n)
      rw [work, Nat.pow_succ]
      calc
        _ = 2 * (2 ^ n * work survivors cost n) +
            2 ^ n * survivors n * (2 * cost n) + budget * potential (n+1) := by
              grind
        _ ≤ 2 * (2 ^ n * work survivors cost n) +
            budget * (2 * cost n) + budget * potential (n+1) := by omega
        _ = 2 * (2 ^ n * work survivors cost n) +
            budget * (2 * cost n + potential (n+1)) := by grind
        _ ≤ 2 * (2 ^ n * work survivors cost n) + budget * (2 * potential n) := by omega
        _ = 2 * (2 ^ n * work survivors cost n + budget * potential n) := by grind
        _ ≤ 2 * (2 ^ n * (budget * potential 0)) := Nat.mul_le_mul_left 2 prior
        _ = _ := by grind
  have factor : 0 < 2 ^ levels := Nat.pow_pos (by decide)
  exact Nat.le_of_mul_le_mul_left (Nat.le_trans (Nat.le_add_right ..) ledger) factor

/-- In 3D a level with a cubic number of new sites admits a constant
    population-averaged work bound under a geometric survivor tail. -/
theorem cubic_bound (survivors : Nat → Nat) (population C levels : Nat)
    (tail : ∀ i, i < levels → 2 ^ i * survivors i ≤ C * population) :
    work survivors (fun i => (i+1)^3) levels ≤ C * population * 52 := by
  let P := fun n : Nat => 2*n^3 + 12*n^2 + 36*n + 52
  have pay : ∀ i, 2 * (i+1)^3 + P (i+1) ≤ 2 * P i := by
    intro i
    unfold P
    apply Nat.le_of_eq
    grind
  exact work_bound survivors (fun i => (i+1)^3) P (C * population) levels tail pay

/-- Replaying an entire growing 3D cone can cost a quartic number of
    site-steps per survivor. The same argument covers that schedule. -/
theorem quartic_bound (survivors : Nat → Nat) (population C levels : Nat)
    (tail : ∀ i, i < levels → 2 ^ i * survivors i ≤ C * population) :
    work survivors (fun i => (i+1)^4) levels ≤ C * population * 300 := by
  let P := fun n : Nat => 2*n^4 + 16*n^3 + 72*n^2 + 208*n + 300
  have pay : ∀ i, 2 * (i+1)^4 + P (i+1) ≤ 2 * P i := by
    intro i
    unfold P
    apply Nat.le_of_eq
    grind
  exact work_bound survivors (fun i => (i+1)^4) P (C * population) levels tail pay

/-! Link the finite work bound to an empirical true-margin hypothesis. -/

variable {I : Type}

/-- Count query instances, including repeated instances in the sample. -/
def count (test : I → Bool) : List I → Nat
  | [] => 0
  | p::ps => (if test p then 1 else 0) + count test ps

theorem count_le {a b : I → Bool} (sub : ∀ p, a p = true → b p = true)
    (xs : List I) : count a xs ≤ count b xs := by
  induction xs with
  | nil => exact Nat.le_refl 0
  | cons p ps ih =>
    rw [count, count]
    apply Nat.add_le_add _ ih
    cases h : a p with
    | false => simp
    | true => simp [sub p h]

def pending (estimate : I → Int) (B : Nat) (threshold : Int) (p : I) : Bool :=
  decide (classify (estimate p - B) (estimate p + B) threshold = none)

def near (truth : I → Int) (B : Nat) (threshold : Int) (p : I) : Bool :=
  decide ((truth p - threshold).natAbs ≤ 2 * B)

/-- The count of undecided queries can be bounded from the empirical
    marginals alone. Margin ties remain in the count. -/
theorem pending_count (xs : List I) (truth estimate : I → Int) (B : Nat)
    (threshold : Int) (err : ∀ p, (estimate p - truth p).natAbs ≤ B) :
    count (pending estimate B threshold) xs ≤ count (near truth B threshold) xs := by
  apply count_le
  intro p unresolved
  exact decide_eq_true (unresolved_margin (err p) (of_decide_eq_true unresolved))

/-- Count one quartic refinement charge at level i for every unresolved
    decision at that level. Early exits can only reduce this total. The
    condition on truth and B is an explicit anti-concentration hypothesis.
    This counts refinement alone, excluding the initial estimate and any
    terminal exact fallback beyond the charged levels. -/
theorem margin_work (xs : List I) (truth : I → Int) (estimate : Nat → I → Int)
    (B : Nat → Nat) (threshold : Int) (C levels : Nat)
    (err : ∀ i, i < levels → ∀ p, (estimate i p - truth p).natAbs ≤ B i)
    (thin : ∀ i, i < levels →
      2 ^ i * count (near truth (B i) threshold) xs ≤ C * xs.length) :
    work (fun i => count (pending (estimate i) (B i) threshold) xs)
      (fun i => (i+1)^4) levels ≤ C * xs.length * 300 := by
  apply quartic_bound
  intro i hi
  exact Nat.le_trans
    (Nat.mul_le_mul_left _ (pending_count xs truth _ _ _ (err i hi))) (thin i hi)

#print axioms pending_count
#print axioms margin_work
#print axioms classify_sound
#print axioms answer_exact
#print axioms estimate_exact
#print axioms unresolved_margin
#print axioms within_width
#print axioms Dynamics.bracket
#print axioms Dynamics.decision_exact
#print axioms Dynamics.nested
#print axioms Dynamics.masked_bracket
#print axioms stencil
#print axioms work_bound
#print axioms cubic_bound
#print axioms quartic_bound

end MarginDecision
