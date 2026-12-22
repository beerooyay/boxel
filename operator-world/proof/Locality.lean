import Init
import Lean

/- The formal model uses natural numbers. Native code stores samples in u16,
   coefficients in u16, and the weighted sum in u32. The row-width bound below
   establishes that the native accumulator cannot overflow. -/
abbrev Input := Nat × Nat × Nat

def mass (xs : List Input) : Nat := (xs.map (fun p => p.1)).sum

def leftSum (xs : List Input) : Nat := (xs.map (fun p => p.1 * p.2.1)).sum

def rightSum (xs : List Input) : Nat := (xs.map (fun p => p.1 * p.2.2)).sum

def Close (e : Nat) (xs : List Input) : Prop :=
  ∀ p ∈ xs, p.2.1 ≤ p.2.2 + e ∧ p.2.2 ≤ p.2.1 + e

theorem weighted_bound (xs : List Input) (e : Nat) (h : Close e xs) :
    leftSum xs ≤ rightSum xs + mass xs * e ∧
    rightSum xs ≤ leftSum xs + mass xs * e := by
  induction xs with
  | nil => simp [leftSum, rightSum, mass]
  | cons p ps ih =>
    have hp := h p (by simp)
    have ht : Close e ps := fun q hq => h q (by simp [hq])
    have recursive := ih ht
    have hl := Nat.mul_le_mul_left p.1 hp.1
    have hr := Nat.mul_le_mul_left p.1 hp.2
    simp only [Nat.mul_add] at hl hr
    simp only [leftSum, rightSum, mass, List.map_cons, List.sum_cons, Nat.add_mul] at *
    constructor <;> omega

/-- The Q8 floor does not introduce any additional uncertainty beyond the
    ceiling of the propagated input error. -/
theorem q8_bound (a b e g : Nat) (hab : a ≤ b + g * e) :
    a / 256 ≤ b / 256 + (g * e + 255) / 256 := by omega

theorem row_bound (xs : List Input) (e gain : Nat) (h : Close e xs)
    (hg : mass xs ≤ gain) :
    leftSum xs / 256 ≤ rightSum xs / 256 + (gain * e + 255) / 256 ∧
    rightSum xs / 256 ≤ leftSum xs / 256 + (gain * e + 255) / 256 := by
  have w := weighted_bound xs e h
  have hm := Nat.mul_le_mul_right e hg
  exact ⟨q8_bound _ _ _ _ (by omega), q8_bound _ _ _ _ (by omega)⟩

/-- Accumulator bound for the same row with normalized u16 inputs. -/
theorem accumulator_bound (xs : List Input)
    (h : ∀ p ∈ xs, p.2.1 ≤ 65535) (hm : mass xs ≤ 256) :
    leftSum xs ≤ 16776960 := by
  have aux : leftSum xs ≤ mass xs * 65535 := by
    clear hm
    induction xs with
    | nil => simp [leftSum, mass]
    | cons p ps ih =>
      have hp := Nat.mul_le_mul_left p.1 (h p (by simp))
      have ht : ∀ q ∈ ps, q.2.1 ≤ 65535 := fun q hq => h q (by simp [hq])
      have recursive := ih ht
      simp only [leftSum, mass, List.map_cons, List.sum_cons, Nat.add_mul] at *
      omega
  omega

/-- Discarded bitplanes are the remainder on division by their place value.
    This is the natural-number specification of clear-low-bits for a power of two. -/
theorem shave_tail (x quantum : Nat) (h : 0 < quantum) :
    x - (x / quantum) * quantum = x % quantum ∧ x % quantum < quantum := by
  have hx := Nat.mod_add_div x quantum
  rw [Nat.mul_comm quantum (x / quantum)] at hx
  have hm := Nat.mod_lt x h
  constructor <;> omega

/-- Replacement by a shaved sample or by zero adds at most the reserved tail. -/
theorem compose_bound (truth computed stored inherited discarded : Nat)
    (h₁ : truth ≤ computed + inherited) (h₂ : computed ≤ truth + inherited)
    (h₃ : computed ≤ stored + discarded) (h₄ : stored ≤ computed) :
    truth ≤ stored + (inherited + discarded) ∧ stored ≤ truth + (inherited + discarded) := by
  constructor <;> omega

/-- Reserving only the unused part of the tolerance preserves the invariant. -/
theorem budget_invariant (previous gain tolerance discarded : Nat)
    (hp : previous ≤ tolerance) (hg : gain ≤ 256)
    (hd : discarded ≤ tolerance - (gain * previous + 255) / 256) :
    (gain * previous + 255) / 256 + discarded ≤ tolerance := by
  have hg' := Nat.mul_le_mul_right previous hg
  omega

#print axioms weighted_bound
#print axioms row_bound
#print axioms accumulator_bound
#print axioms shave_tail
#print axioms compose_bound
#print axioms budget_invariant

/-- The state-dependent absorbed/evaporated amount is a 1-Lipschitz min;
    the remainder is a 2-Lipschitz truncated difference. -/
theorem reaction_min (a b c d e : Nat)
    (ha : a ≤ c+e) (hc : c ≤ a+e) (hb : b ≤ d+e) (hd : d ≤ b+e) :
    min a b ≤ min c d + e ∧ min c d ≤ min a b + e := by
  simp only [Nat.min_def]
  split <;> split <;> omega

theorem reaction_remaining (a b c d e : Nat)
    (ha : a ≤ c+e) (hc : c ≤ a+e) (hb : b ≤ d+e) (hd : d ≤ b+e) :
    a-b ≤ c-d+2*e ∧ c-d ≤ a-b+2*e := by
  constructor <;> omega

abbrev ReactionInput := Nat × Nat × Nat × Nat
-- Each input consists of weight, Lipschitz factor, and the two samples.
def effectiveMass (xs : List ReactionInput) : Nat := (xs.map (fun p => p.1*p.2.1)).sum

def weightedLeft (xs : List ReactionInput) : Nat := (xs.map (fun p => p.1*p.2.2.1)).sum

def weightedRight (xs : List ReactionInput) : Nat := (xs.map (fun p => p.1*p.2.2.2)).sum

def ScaledClose (e : Nat) (xs : List ReactionInput) : Prop :=
    ∀ p ∈ xs, p.2.2.1 ≤ p.2.2.2 + p.2.1*e ∧ p.2.2.2 ≤ p.2.2.1+p.2.1*e

theorem scaled_weighted_bound (xs : List ReactionInput) (e : Nat) (h : ScaledClose e xs) :
    weightedLeft xs ≤ weightedRight xs + effectiveMass xs * e ∧
    weightedRight xs ≤ weightedLeft xs + effectiveMass xs * e := by
  induction xs with
  | nil => simp [weightedLeft, weightedRight, effectiveMass]
  | cons p ps ih =>
    have hp := h p (by simp)
    have ht : ScaledClose e ps := fun q hq => h q (by simp [hq])
    have recursive := ih ht
    have hl := Nat.mul_le_mul_left p.1 hp.1
    have hr := Nat.mul_le_mul_left p.1 hp.2
    simp only [Nat.mul_add, ← Nat.mul_assoc] at hl hr
    simp only [weightedLeft, weightedRight, effectiveMass, List.map_cons, List.sum_cons, Nat.add_mul] at *
    constructor <;> omega

theorem scaled_row_bound (xs : List ReactionInput) (e gain : Nat) (h : ScaledClose e xs)
    (hg : effectiveMass xs ≤ gain) :
    weightedLeft xs / 256 ≤ weightedRight xs / 256 + (gain * e + 255) / 256 ∧
    weightedRight xs / 256 ≤ weightedLeft xs / 256 + (gain * e + 255) / 256 := by
  have w := scaled_weighted_bound xs e h
  have hm := Nat.mul_le_mul_right e hg
  exact ⟨q8_bound _ _ _ _ (by omega), q8_bound _ _ _ _ (by omega)⟩

#print axioms reaction_min
#print axioms reaction_remaining
#print axioms scaled_row_bound
