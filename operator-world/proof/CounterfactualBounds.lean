import Std

/-! Interval evaluation over a finite-stencil query and tie-aware elimination.
The interval operator's soundness is a hypothesis. The transport benchmark
instantiates it with monotone IEEE-754 operations in the same evaluation order. -/
namespace CounterfactualBounds

structure Box where
  lo : Int
  hi : Int

def Contains (b : Box) (x : Int) := b.lo ≤ x ∧ x ≤ b.hi

abbrev Field (I V : Type) := I → V

def run {I V U : Type} {n : Nat} (neighbor : I → Fin n → I)
    (step : Nat → I → U → (Fin n → V) → V)
    (action : Nat → I → U) (initial : Field I V) : Nat → Field I V
  | 0 => initial
  | t+1 => fun x => step t x (action t x) (fun j => run neighbor step action initial t (neighbor x j))

theorem run_enclosed {I U : Type} {n : Nat} (neighbor : I → Fin n → I)
    (exact : Nat → I → U → (Fin n → Int) → Int)
    (bound : Nat → I → U → (Fin n → Box) → Box)
    (sound : ∀ t x a b v, (∀ j, Contains (b j) (v j)) →
      Contains (bound t x a b) (exact t x a v))
    (action : Nat → I → U) (b : Field I Box) (v : Field I Int)
    (initialSound : ∀ x, Contains (b x) (v x)) :
    ∀ t x, Contains (run neighbor bound action b t x) (run neighbor exact action v t x) := by
  intro t
  induction t with
  | zero => exact initialSound
  | succ t ih =>
    intro x
    exact sound _ _ _ _ _ (fun j => ih (neighbor x j))

def Before (ei ej : Int) (i j : Nat) := ei < ej ∨ (ei = ej ∧ i ≤ j)

def Keep (rival incumbent : Box) (i j : Nat) :=
  rival.lo < incumbent.hi ∨ (rival.lo = incumbent.hi ∧ i ≤ j)

theorem incumbent_kept {b : Box} {value : Int} (h : Contains b value) (i : Nat) :
    Keep b b i i := by
  unfold Contains at h
  unfold Keep
  omega

theorem eliminated_loses {rival incumbent : Box} {ei ej : Int} {i j : Nat}
    (ri : Contains rival ei) (rj : Contains incumbent ej)
    (remove : ¬ Keep rival incumbent i j) :
    Before ej ei j i := by
  unfold Contains at ri rj
  unfold Keep at remove
  unfold Before
  omega

theorem preferred_trans {a b c : Int} {i j k : Nat}
    (ab : Before a b i j) (bc : Before b c j k) : Before a c i k := by
  unfold Before at *
  omega

theorem restricted_winner {n : Nat} (b : Fin n → Box) (values : Fin n → Int)
    (sound : ∀ i, Contains (b i) (values i)) (base win : Fin n)
    (best : ∀ i, Keep (b i) (b base) i.val base.val →
      Before (values win) (values i) win.val i.val) :
    ∀ i, Before (values win) (values i) win.val i.val := by
  intro i
  by_cases kept : Keep (b i) (b base) i.val base.val
  · exact best i kept
  · have first := best base (incumbent_kept (sound base) base.val)
    exact preferred_trans first (eliminated_loses (sound i) (sound base) kept)

#print axioms run_enclosed
#print axioms restricted_winner
end CounterfactualBounds
