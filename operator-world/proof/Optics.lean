import Init
import Lean

def Q : Nat := 65536
def transfer (w a : Nat) := w*a/Q

/-- Rounding each transfer downward preserves the incident budget. -/
theorem column_budget (weights : List Nat) (input : Nat) :
    (weights.map (fun w => transfer w input)).sum ≤ weights.sum*input/Q := by
  induction weights with
  | nil => simp [transfer, Q]
  | cons w ws ih =>
    simp only [List.map_cons, List.sum_cons, Nat.add_mul, transfer] at *
    unfold Q at *
    omega

theorem column_conserves (weights : List Nat) (input : Nat) (h : weights.sum ≤ Q) :
    let out := (weights.map (fun w => transfer w input)).sum
    out ≤ input ∧ out + (input-out) = input := by
  dsimp
  have budget := column_budget weights input
  have mul := Nat.mul_le_mul_right input h
  unfold Q at *
  omega

def numerator (t s r : Nat) := (Q-t)*s+t*r
def blend (t s r : Nat) := numerator t s r / Q

theorem blend_monotone (t s r s' r' : Nat) (hs : s ≤ s') (hr : r ≤ r') :
    blend t s r ≤ blend t s' r' := by
  apply Nat.div_le_div_right
  exact Nat.add_le_add (Nat.mul_le_mul_left _ hs) (Nat.mul_le_mul_left _ hr)

theorem numerator_up (t s d : Nat) (ht : t ≤ Q) :
    numerator t s (s+d) = Q*s+t*d := by
  unfold numerator
  rw [Nat.mul_add, ← Nat.add_assoc, ← Nat.add_mul, Nat.sub_add_cancel ht]

theorem numerator_down (t r d : Nat) (ht : t ≤ Q) :
    numerator t (r+d) r = Q*r+(Q-t)*d := by
  unfold numerator
  rw [Nat.mul_add]
  have h := Nat.sub_add_cancel ht
  calc
    (Q-t)*r+(Q-t)*d+t*r = ((Q-t)+t)*r+(Q-t)*d := by rw [Nat.add_mul]; omega
    _ = _ := by rw [h]

theorem blend_increasing (t u s r : Nat) (htu : t ≤ u) (hu : u ≤ Q) (hs : s ≤ r) :
    blend t s r ≤ blend u s r := by
  obtain ⟨d, rfl⟩ := Nat.exists_eq_add_of_le hs
  unfold blend
  rw [numerator_up t s d (by omega), numerator_up u s d hu]
  apply Nat.div_le_div_right
  exact Nat.add_le_add_left (Nat.mul_le_mul_right d htu) _

theorem blend_decreasing (t u s r : Nat) (htu : t ≤ u) (hu : u ≤ Q) (hr : r ≤ s) :
    blend u s r ≤ blend t s r := by
  obtain ⟨d, rfl⟩ := Nat.exists_eq_add_of_le hr
  unfold blend
  rw [numerator_down t r d (by omega), numerator_down u r d hu]
  apply Nat.div_le_div_right
  exact Nat.add_le_add_left (Nat.mul_le_mul_right d (by omega)) _

/-- One compositing step preserves the endpoint interval. Apply this
    repeatedly from the background toward the camera for a whole ray. -/
theorem blend_interval (tl t th sl s sh rl r rh : Nat)
    (htl : tl ≤ t) (hth : t ≤ th) (hq : th ≤ Q)
    (hsl : sl ≤ s) (hsh : s ≤ sh) (hrl : rl ≤ r) (hrh : r ≤ rh) :
    min (blend tl sl rl) (blend th sl rl) ≤ blend t s r ∧
    blend t s r ≤ max (blend tl sh rh) (blend th sh rh) := by
  constructor
  · apply Nat.le_trans _ (blend_monotone t sl rl s r hsl hrl)
    by_cases h : sl ≤ rl
    · exact Nat.le_trans (Nat.min_le_left ..) (blend_increasing tl t sl rl htl (by omega) h)
    · exact Nat.le_trans (Nat.min_le_right ..) (blend_decreasing t th sl rl hth hq (by omega))
  · apply Nat.le_trans (blend_monotone t s r sh rh hsh hrh)
    by_cases h : sh ≤ rh
    · exact Nat.le_trans (blend_increasing t th sh rh hth hq h) (Nat.le_max_right ..)
    · exact Nat.le_trans (blend_decreasing tl t sh rh htl (by omega) (by omega)) (Nat.le_max_left ..)

#print axioms column_conserves
#print axioms blend_interval
