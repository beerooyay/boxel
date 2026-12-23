import Init
import Lean

/-- A minimum-relative code represents every integer in its interval
    exactly as long as the selected radix exceeds the range. -/
theorem exact_range (minimum value maximum radix : Nat)
    (hlo : minimum ≤ value) (hhi : value ≤ maximum)
    (hr : maximum-minimum < radix) :
    minimum+(value-minimum) = value ∧ value-minimum < radix := by omega

/-- Random access to an integer digit in the conceptual bitstream.
    Powers of two for stride/radix instantiate a bit offset and width. -/
theorem packed_digit (before value suffix stride radix : Nat)
    (hs : 0 < stride) (hp : before < stride) (hv : value < radix) :
    ((before + stride*(value+radix*suffix))/stride)%radix = value := by
  rw [Nat.add_mul_div_left _ _ hs, Nat.div_eq_of_lt hp, Nat.zero_add,
      Nat.add_mul_mod_self_left, Nat.mod_eq_of_lt hv]

/-- Nonzero tails are in [1,Q-1]. A quotient/remainder ledger redistributes
    only on their support, so no positive tail is erased or created. -/
theorem support_ledger (n R tail : Nat) (hn : 0 < n)
    (hl : n ≤ R) (hh : R ≤ n*tail) :
    1 ≤ R/n ∧ R/n ≤ tail ∧
    (R%n > 0 → R/n+1 ≤ tail) ∧ R/n*n+R%n = R := by
  have hdiv := Nat.div_add_mod R n
  have hmod := Nat.mod_lt R hn
  have hmin : 1 ≤ R/n := by
    exact (Nat.le_div_iff_mul_le hn).2 (by simpa)
  have hmax : R/n ≤ tail := Nat.div_le_of_le_mul (by simpa [Nat.mul_comm] using hh)
  refine ⟨hmin, hmax, ?_, ?_⟩
  · intro extra
    by_cases eq : R/n = tail
    · rw [eq] at hdiv
      omega
    · omega
  · rw [Nat.mul_comm]
    exact hdiv

theorem retained_tail_error (original share tail : Nat)
    (ho : original ≤ tail) (hs : share ≤ tail) :
    original ≤ share+tail ∧ share ≤ original+tail := by omega

/-- One coordinate of a dependency: a perturbation can reach a neighboring
    coordinate only by extending its previous interval by the step reach. -/
theorem cone_step (lo hi x y reach step : Int)
    (hlo : lo-reach ≤ x) (hhi : x ≤ hi+reach)
    (hylo : x-step ≤ y) (hyhi : y ≤ x+step) :
    lo-(reach+step) ≤ y ∧ y ≤ hi+(reach+step) := by omega

/-- Sum of layer-wise maxima bounds the maximum of sums over causal paths.
    This is the algebra used when each layer contributes its own possible
    maximum loss rather than globally charging every layer at every point. -/
theorem max_sum (a b c d : Nat) :
    max (a+b) (c+d) ≤ max a c + max b d := by
  apply Nat.max_le.mpr
  exact ⟨Nat.add_le_add (Nat.le_max_left ..) (Nat.le_max_left ..),
         Nat.add_le_add (Nat.le_max_right ..) (Nat.le_max_right ..)⟩

theorem local_charge_le_global (inherited localLoss global : Nat)
    (h : localLoss ≤ global) : inherited+localLoss ≤ inherited+global := by omega

#print axioms support_ledger
#print axioms exact_range
#print axioms packed_digit
#print axioms retained_tail_error
#print axioms cone_step
#print axioms max_sum
#print axioms local_charge_le_global
