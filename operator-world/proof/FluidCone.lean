import Std

/-! Exact causal restrictions for an arbitrary one-hop explicit update.
No linearity, monotonicity, or approximation of the state is required.
Actions are local; a global pressure solve is outside this contract. -/
namespace FluidCone
abbrev Field (I V : Type) := I → V

structure Rule (I V : Type) (distance : I → I → Nat) where
  eval : Field I V → I → Bool → V
  local_eq : ∀ (a b : Field I V) (x : I) (u : Bool),
    (∀ y : I, distance y x ≤ 1 → a y = b y) →
    eval a x u = eval b x u

def run {I V : Type} {distance : I → I → Nat}
    (r : Rule I V distance) (init : Field I V)
    (action : Nat → I → Bool) : Nat → Field I V
  | 0 => init
  | t+1 => fun x => r.eval (run r init action t) x (action t x)

/-- A delayed single-site intervention can only change the forward cone.
At tick t, even the exact reference branch may be reused everywhere
where distance from the source plus the cutoff is at least t. -/
theorem forward_eq {I V : Type} {dist : I → I → Nat}
    (symm : ∀ x y, dist x y = dist y x)
    (triangle : ∀ x y z, dist x z ≤ dist x y + dist y z)
    (self : ∀ x, dist x x = 0)
    (r : Rule I V dist) (init : Field I V)
    (a b : Nat → I → Bool) (source : I) (cutoff : Nat)
    (cause : ∀ t x, t < cutoff ∨ x ≠ source → a t x = b t x)
    (t : Nat) :
    ∀ x, t ≤ dist x source + cutoff → run r init a t x = run r init b t x := by
  induction t with
  | zero => intro x hx; rfl
  | succ t ih =>
    intro x hx
    have action_eq : a t x = b t x := by
      apply cause
      by_cases same : x = source
      · left
        rw [same, self] at hx
        omega
      · exact Or.inr same
    simp only [run, action_eq]
    apply r.local_eq
    intro y near
    apply ih
    have tr := triangle x y source
    rw [symm x y] at tr
    omega

/-- A prescribed observer set has a backward cone. "radius" measures
distance to that set, and one stencil hop may increase it by at most one.
All initial values outside this cone may be arbitrary. -/
theorem backward_eq {I V : Type} {dist : I → I → Nat}
    (r : Rule I V dist) (radius : I → Nat)
    (hop : ∀ x y, dist y x ≤ 1 → radius y ≤ radius x + 1)
    (a b : Field I V) (act : Nat → I → Bool)
    (horizon : Nat) (init_eq : ∀ x, radius x ≤ horizon → a x = b x)
    (t : Nat) : ∀ x, radius x + t ≤ horizon →
      run r a act t x = run r b act t x := by
  induction t with
  | zero =>
    intro x hx
    exact init_eq x (by omega)
  | succ t ih =>
    intro x hx
    simp only [run]
    apply r.local_eq
    intro y near
    apply ih
    have bound := hop x y near
    omega

/-- For a cube sensor, subtracting its radius from distance along each
axis and clamping at zero preserves the one-hop bound. -/
def axisDistance (q : Int) (radius : Nat) : Nat :=
  q.natAbs - radius

theorem axis_hop (a b : Int) (r : Nat) (h : (a-b).natAbs ≤ 1) :
    axisDistance a r ≤ axisDistance b r + 1 := by
  unfold axisDistance
  omega

theorem cube_x_hop (a b y z : Int) (r : Nat) (h : (a-b).natAbs ≤ 1) :
    axisDistance a r + axisDistance y r + axisDistance z r ≤
    axisDistance b r + axisDistance y r + axisDistance z r + 1 := by
  have h' := axis_hop a b r h
  omega

#print axioms forward_eq
#print axioms backward_eq
#print axioms cube_x_hop
end FluidCone
