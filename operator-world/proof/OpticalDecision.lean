import Init

/-!
Exact scalar threshold queries for integer front-to-back volume segments.
A segment has a fixed source and a fixed transmittance, independent of the
unread radiance behind it. All floor operations are those of the forward
model. The result concerns a threshold decision, not reconstruction of RGB.
-/

namespace OpticalDecision

abbrev Q : Nat := 65536
abbrev top : Nat := 65535

structure Segment where
  t : Nat
  s : Nat
  ht : t ≤ Q
  hs : s ≤ top

def blend (a : Segment) (x : Nat) : Nat :=
  ((Q - a.t) * a.s + a.t * x) / Q

theorem blend_bounded (a : Segment) {x : Nat} (hx : x ≤ top) :
    blend a x ≤ top := by
  have h := Nat.add_le_add (Nat.mul_le_mul_left (Q-a.t) a.hs) (Nat.mul_le_mul_left a.t hx)
  rw [← Nat.add_mul, Nat.sub_add_cancel a.ht] at h
  unfold blend
  unfold Q top at *
  omega

/-- Pull a cutoff through one segment. Zero means guaranteed positive,
    Q means guaranteed negative. The last branch computes a ceiling
    using floor division, with a strictly positive denominator there. -/
def pre (a : Segment) (k : Nat) : Nat :=
  let rhs := Q*k
  let c := (Q-a.t)*a.s
  if rhs ≤ c then 0
  else if rhs > c + a.t * top then Q
  else 1 + (rhs-c-1) / a.t

/-- Valid also for the two sentinel cutoffs. The first two cases cover
    fully opaque segments, including equality at the threshold. -/
theorem pre_exact (a : Segment) (k : Nat) {x : Nat} (hx : x ≤ top) :
    k ≤ blend a x ↔ pre a k ≤ x := by
  unfold blend
  rw [Nat.le_div_iff_mul_le (show 0 < Q by decide), Nat.mul_comm k Q]
  unfold pre
  dsimp only
  split
  · omega
  · split
    · have mono := Nat.mul_le_mul_left a.t hx
      unfold Q top at *
      omega
    · have pos : 0 < a.t := by
        by_cases hz : a.t = 0
        · simp [hz] at *
          omega
        · omega
      have bridge : (Q*k - (Q-a.t)*a.s - 1) / a.t < x ↔
          Q*k - (Q-a.t)*a.s - 1 < a.t*x := by
        rw [Nat.div_lt_iff_lt_mul pos, Nat.mul_comm x a.t]
      omega

#print axioms blend_bounded
#print axioms pre_exact

theorem pre_bounded (a : Segment) (k : Nat) : pre a k ≤ Q := by
  by_cases h : k ≤ blend a top
  · have hit := (pre_exact a k (Nat.le_refl top)).mp h
    exact Nat.le_trans hit (by decide)
  · have strict : (Q-a.t)*a.s + a.t*top < Q*k := by
      unfold blend at h
      rw [Nat.le_div_iff_mul_le (show 0 < Q by decide), Nat.mul_comm k Q] at h
      omega
    simp [pre, strict]
    split <;> omega

/-- The forward reference takes the frontmost segment first in the list
    but composites from the background toward the camera. -/
def ray (segments : List Segment) (background : Nat) : Nat :=
  segments.foldr blend background

theorem ray_bounded (segments : List Segment) {background : Nat}
    (hb : background ≤ top) : ray segments background ≤ top := by
  induction segments with
  | nil => exact hb
  | cons a rest ih => exact blend_bounded a ih

/-- Process in camera order, carrying a single cutoff. -/
def sweep (segments : List Segment) (k background : Nat) : Bool :=
  match segments with
  | [] => decide (k ≤ background)
  | a :: rest =>
    if k = 0 then true
    else if top < k then false
    else sweep rest (pre a k) background

theorem sweep_exact (segments : List Segment) (k : Nat) {background : Nat}
    (hb : background ≤ top) :
    sweep segments k background = true ↔ k ≤ ray segments background := by
  induction segments generalizing k with
  | nil => simp [sweep, ray]
  | cons a rest ih =>
    rw [sweep]
    split
    · simp_all
    · split
      · have safe := ray_bounded (a :: rest) hb
        simp
        omega
      · rw [ih]
        exact (pre_exact a k (ray_bounded rest hb)).symm

/-- The residual cutoff after an arbitrary front prefix. -/
def pull (front : List Segment) (k : Nat) : Nat :=
  front.foldl (fun cutoff a => pre a cutoff) k

theorem pull_exact (front : List Segment) (k : Nat) {x : Nat} (hx : x ≤ top) :
    k ≤ ray front x ↔ pull front k ≤ x := by
  induction front generalizing k with
  | nil => exact Iff.rfl
  | cons a rest ih =>
    exact (pre_exact a k (ray_bounded rest hx)).trans (ih (pre a k))

/-- When the unknown suffix can supply any value in the declared range,
    the test is sharp. Every unresolved cutoff admits both outcomes.
    A more restrictive suffix model might allow earlier decisions. -/
theorem unresolved_witnesses (front : List Segment) (k : Nat)
    (low : 0 < pull front k) (high : pull front k ≤ top) :
    ray front 0 < k ∧ k ≤ ray front top := by
  have no := pull_exact front k (show 0 ≤ top by decide)
  have yes := pull_exact front k (Nat.le_refl top)
  omega

#print axioms pre_bounded
#print axioms sweep_exact
#print axioms pull_exact
#print axioms unresolved_witnesses

/-- A sentinel after a prefix decides the threshold for *every* valid
    tail and background, even when two tails have different lengths. -/
theorem stop_exact (front tail : List Segment) (k : Nat) {background : Nat}
    (hb : background ≤ top)
    (stop : pull front k = 0 ∨ pull front k > top) :
    k ≤ ray (front ++ tail) background ↔ pull front k = 0 := by
  have safe := ray_bounded tail hb
  have eq : ray (front ++ tail) background = ray front (ray tail background) := by
    simp [ray, List.foldr_append]
  rw [eq, pull_exact front k safe]
  omega

/-- The guarded arithmetic fits unsigned 32-bit intermediates. Test
    sentinels before computing Q*k. At k = Q that product is 2^32. -/
theorem guarded_u32 (a : Segment) {k : Nat} (hk : k ≤ top) :
    Q*k < 2^32 ∧ (Q-a.t)*a.s + a.t*top < 2^32 := by
  have left := Nat.mul_le_mul_left Q hk
  have right := Nat.add_le_add (Nat.mul_le_mul_left (Q-a.t) a.hs) (Nat.le_refl (a.t*top))
  rw [← Nat.add_mul, Nat.sub_add_cancel a.ht] at right
  have cap : Q*top < 2^32 := by decide
  exact ⟨Nat.lt_of_le_of_lt left cap, Nat.lt_of_le_of_lt right cap⟩

#print axioms stop_exact
#print axioms guarded_u32

end OpticalDecision
