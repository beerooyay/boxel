import Std

/-! Pairwise nearest-target decisions with exact integer enclosures.
The same baseline is shared by every action. Endpoints alone suffice
even if the signed action effects are not ordered by action index. -/
namespace RefinedDecision

def loss (r a : Int) : Int :=
  if r ≤ a then a-r else r-a

theorem loss_difference_monotone (a b r s : Int) (hab : a ≤ b)
    (hrs : r ≤ s) : loss r a - loss r b ≤ loss s a - loss s b := by
  by_cases h₁ : r ≤ a <;> by_cases h₂ : r ≤ b <;>
    by_cases h₃ : s ≤ a <;> by_cases h₄ : s ≤ b <;>
    simp [loss, h₁, h₂, h₃, h₄] <;> omega

def preferred (target candidate rival : Int) (i j : Nat) : Prop :=
  loss target candidate ≤ loss target rival ∧
  (i < j → loss target candidate < loss target rival)

/-- Both endpoints prefer the same candidate, using the later-index tie rule.
Then the candidate is preferred to that rival for any possible residual. -/
theorem endpoint_pair (lo hi r a b : Int) (i j : Nat)
    (hl : lo ≤ r) (hh : r ≤ hi)
    (first : preferred lo a b i j)
    (last : preferred hi a b i j) :
    preferred r a b i j := by
  unfold preferred at *
  by_cases hab : a ≤ b
  · have h := loss_difference_monotone a b r hi hab hh
    exact ⟨by omega, fun hij => by have := last.2 hij; omega⟩
  · have h := loss_difference_monotone b a lo r (by omega) hl
    exact ⟨by omega, fun hij => by have := first.2 hij; omega⟩

/-- All rivals may be checked independently, including when offsets coincide. -/
theorem endpoint_winner {n : Nat} (effect : Fin n → Int)
    (lo hi r : Int) (winner : Fin n)
    (hl : lo ≤ r) (hh : r ≤ hi)
    (first : ∀ j : Fin n, preferred lo (effect winner) (effect j) winner.val j.val)
    (last : ∀ j : Fin n, preferred hi (effect winner) (effect j) winner.val j.val) :
    ∀ j : Fin n, preferred r (effect winner) (effect j) winner.val j.val := by
  intro j
  exact endpoint_pair lo hi r (effect winner) (effect j) winner.val j.val hl hh
    (first j) (last j)

/-- Each high-bit prefix permits a signed weighted interval. -/
theorem signed_suffix (base coeff extra limit : Int) (hl : 0 ≤ extra)
    (hh : extra ≤ limit) :
    coeff*base + min 0 (coeff*limit) ≤ coeff*(base+extra) ∧
    coeff*(base+extra) ≤ coeff*base + max 0 (coeff*limit) := by
  rw [Int.mul_add]
  by_cases hc : 0 ≤ coeff
  · have lo := Int.mul_nonneg hc hl
    have hi := Int.mul_le_mul_of_nonneg_left hh hc
    have prod := Int.mul_nonneg hc (by omega : 0 ≤ limit)
    rw [Int.min_eq_left prod, Int.max_eq_right prod]
    omega
  · have lo := Int.mul_le_mul_of_nonpos_left (by omega : coeff ≤ 0) hh
    have hi := Int.mul_nonpos_of_nonpos_of_nonneg (by omega : coeff ≤ 0) hl
    have prod := Int.mul_nonpos_of_nonpos_of_nonneg (by omega : coeff ≤ 0)
      (by omega : 0 ≤ limit)
    rw [Int.min_eq_right prod, Int.max_eq_left prod]
    omega

structure Term where
  coeff : Int
  base : Int
  suffix : Int

def lower (limit : Int) (t : Term) := t.coeff*t.base + min 0 (t.coeff*limit)
def upper (limit : Int) (t : Term) := t.coeff*t.base + max 0 (t.coeff*limit)
def exactValue (t : Term) := t.coeff*(t.base+t.suffix)

/-- Sums of signed contributions need no assumption of independence. -/
theorem sum_enclosure (limit : Int) (terms : List Term)
    (valid : ∀ t ∈ terms, 0 ≤ t.suffix ∧ t.suffix ≤ limit) :
    (terms.map (lower limit)).sum ≤ (terms.map exactValue).sum ∧
    (terms.map exactValue).sum ≤ (terms.map (upper limit)).sum := by
  induction terms with
  | nil => simp
  | cons t ts ih =>
    have hv := valid t (by simp)
    have hb := signed_suffix t.base t.coeff t.suffix limit hv.1 hv.2
    have hv' := ih (fun u hu => valid u (by simp [hu]))
    simp only [List.map_cons, List.sum_cons, lower, upper, exactValue] at *
    omega

#print axioms signed_suffix
#print axioms sum_enclosure
#print axioms loss_difference_monotone
#print axioms endpoint_pair
#print axioms endpoint_winner
end RefinedDecision
