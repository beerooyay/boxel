import Std

namespace ShaveDecision

/-- A stored unsigned prefix defines an inclusive block of codes. The
floating-point application uses nonnegative finite binary32, for which
value order is the same as unsigned bit-pattern order. -/
theorem prefix_encloses (code width : Nat) (positive : 0 < width) :
    (code / width) * width ≤ code ∧
    code ≤ (code / width) * width + (width - 1) := by
  have split := Nat.mod_add_div code width
  rw [Nat.mul_comm width] at split
  have remLess := Nat.mod_lt code positive
  omega

theorem refinement_enclosed (parent child width : Nat)
    (nest : parent * (2 * width) ≤ child * width)
    (next : (child + 1) * width ≤ (parent + 1) * (2 * width))
    (x : Nat) (lo : child * width ≤ x) (hi : x < (child + 1) * width) :
    parent * (2 * width) ≤ x ∧ x < (parent + 1) * (2 * width) := by
  exact ⟨Nat.le_trans nest lo, Nat.lt_of_lt_of_le hi next⟩

/-- Interior case of the two-extremes test for a fixed order-preserving
scalar model. Boundary cases use one inequality, since a rival is absent. -/
theorem two_extremes {W : Type} (le : W → W → Prop)
    (refl : ∀ w, le w w) (G : Nat → W → Int)
    (ordered : ∀ j a b, le a b → G j a ≤ G j b)
    (cold hot : W) (range : le cold hot) (limit : Int) (j : Nat) :
    (∀ world, le cold world → le world hot →
      G j world ≤ limit ∧ limit < G (j+1) world) ↔
      G j hot ≤ limit ∧ limit < G (j+1) cold := by
  constructor
  · intro agrees
    exact ⟨(agrees hot range (refl hot)).1, (agrees cold (refl cold) range).2⟩
  · intro h world left right
    exact ⟨Int.le_trans (ordered j world hot right) h.1,
      Int.lt_of_lt_of_le h.2 (ordered (j+1) cold world left)⟩

#print axioms prefix_encloses
#print axioms two_extremes
end ShaveDecision
