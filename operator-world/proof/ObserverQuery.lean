import Std

/-! A reusable schedule represents identical ordered histories by the
same index. Evaluation of the uncompressed history factors the dense run. -/
namespace ObserverQuery

def History (I A : Type) (arity : Nat) : Nat → Type
  | 0 => I
  | t + 1 => I × A × (Fin arity → History I A arity t)

def history {I A : Type} {arity : Nat}
    (neighbor : I → Fin arity → I) (action : Nat → I → A) :
    (tick : Nat) → I → History I A arity tick
  | 0, x => x
  | t + 1, x => (x, action t x, fun j => history neighbor action t (neighbor x j))

def run {I A V : Type} {arity : Nat}
    (neighbor : I → Fin arity → I) (action : Nat → I → A)
    (initial : I → V) (rule : Nat → I → A → (Fin arity → V) → V) :
    Nat → I → V
  | 0, x => initial x
  | t + 1, x => rule t x (action t x) (fun j => run neighbor action initial rule t (neighbor x j))

def evaluate {I A V : Type} {arity : Nat}
    (initial : I → V) (rule : Nat → I → A → (Fin arity → V) → V) :
    (t : Nat) → History I A arity t → V
  | 0, leaf => initial leaf
  | t + 1, node => rule t node.1 node.2.1 (fun j => evaluate initial rule t (node.2.2 j))

theorem evaluate_history {I A V : Type} {arity : Nat}
    (neighbor : I → Fin arity → I) (action : Nat → I → A)
    (initial : I → V) (rule : Nat → I → A → (Fin arity → V) → V) :
    ∀ t x, evaluate initial rule t (history neighbor action t x) =
      run neighbor action initial rule t x := by
  intro t
  induction t with
  | zero => intro x; rfl
  | succ t ih => intro x; simp [evaluate, history, run, ih]

theorem shared_history {I A V : Type} {arity : Nat}
    (neighbor : I → Fin arity → I) (a b : Nat → I → A)
    (initial : I → V) (rule : Nat → I → A → (Fin arity → V) → V) (t : Nat) (x : I)
    (same : history neighbor a t x = history neighbor b t x) :
    run neighbor a initial rule t x = run neighbor b initial rule t x := by
  rw [← evaluate_history, ← evaluate_history, same]

#print axioms evaluate_history
#print axioms shared_history
end ObserverQuery
