import Std

/-! Exact read certificates for signed affine margins over independent
boxes. These results describe mathematical integer arithmetic.
They do not assert affine dependence of the optical transport benchmark. -/
namespace DecisionRead

structure Term where
  coeff : Int
  lo : Int
  hi : Int

def corner (t : Term) : Int := if 0 ≤ t.coeff then t.lo else t.hi

def Lower (terms : List Term) : Int :=
  terms.foldr (fun t rest => t.coeff * corner t + rest) 0

def Allowed : List Term → List Int → Prop
  | [], [] => True
  | t :: ts, x :: xs => (t.lo ≤ x ∧ x ≤ t.hi) ∧ Allowed ts xs
  | _, _ => False

def Eval : List Term → List Int → Int
  | t :: ts, x :: xs => t.coeff * x + Eval ts xs
  | _, _ => 0

theorem lower_sound (terms : List Term) (values : List Int)
    (valid : Allowed terms values) : Lower terms ≤ Eval terms values := by
  induction terms generalizing values with
  | nil => cases values <;> simp [Lower, Eval, Allowed] at *
  | cons t ts ih =>
    cases values with
    | nil => simp [Allowed] at valid
    | cons x xs =>
      have h := ih xs valid.2
      have part : t.coeff * corner t ≤ t.coeff * x := by
        by_cases hc : 0 ≤ t.coeff
        · simpa [corner, hc] using Int.mul_le_mul_of_nonneg_left valid.1.1 hc
        · simpa [corner, hc] using Int.mul_le_mul_of_nonpos_left (by omega : t.coeff ≤ 0) valid.1.2
      simpa [Lower, Eval] using Int.add_le_add part h

theorem corner_attains (terms : List Term)
    (nonempty : ∀ t ∈ terms, t.lo ≤ t.hi) :
    Allowed terms (terms.map corner) ∧ Eval terms (terms.map corner) = Lower terms := by
  induction terms with
  | nil => simp [Allowed, Eval, Lower]
  | cons t ts ih =>
    have ht := nonempty t (by simp)
    have h := ih (fun a ha => nonempty a (by simp [ha]))
    have inside : t.lo ≤ corner t ∧ corner t ≤ t.hi := by
      unfold corner
      split <;> omega
    exact ⟨⟨inside, h.1⟩, by simp [Eval, Lower, h.2]⟩

/-- Exact certificate, with 0 for a winning tie or 1 for a strict win.
Subtract competing affine scores before invoking it. -/
theorem necessary_and_sufficient (terms : List Term)
    (nonempty : ∀ t ∈ terms, t.lo ≤ t.hi) (bias threshold : Int) :
    (∀ values, Allowed terms values → threshold ≤ bias + Eval terms values) ↔
      threshold ≤ bias + Lower terms := by
  constructor
  · intro h
    have corner := corner_attains terms nonempty
    simpa [corner.2] using h (terms.map DecisionRead.corner) corner.1
  · intro h values allowed
    have bound := lower_sound terms values allowed
    omega

/-- Two outcomes already permit arbitrarily large read requirements.
For a world with all bits off, every site must be inspected to prove
that there is no on bit. A single on bit certifies the other answer. -/
theorem all_sites_needed (n : Nat) (read : Fin n → Prop) [DecidablePred read] :
    (∀ x : Fin n → Bool, (∀ i, read i → x i = false) → ∀ i, x i = false) ↔
      ∀ i, read i := by
  constructor
  · intro sound i
    by_cases hread : read i
    · exact hread
    · have h := sound (fun q => decide (q = i)) (by
        intro q hq
        have different : q ≠ i := by
          intro eq
          subst q
          exact hread hq
        simp [different]) i
      simp at h
  · intro all x no i
    exact no i (all i)

#print axioms necessary_and_sufficient
#print axioms all_sites_needed
end DecisionRead
