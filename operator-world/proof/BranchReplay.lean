import Init

/-!
Counterfactual replay of a deterministic, local second-order model.

A field can be a stored state or a spatial action. The rule includes all
postprocessing, including rounding and any fixed shave. It must be the same
function for the base and the edited run. Its finite read list must include
every dependency. Fixed padding need not appear in the list.

The mathematical masks below model the row bitsets in src/learned.rs. The
proof assumes the masks implement these predicates and the kernel meets its
read contract. It does not verify Rust indexing or floating-point code.
-/

namespace BranchReplay

abbrev Field (I V : Type) := I → V
abbrev Mask (I : Type) := I → Bool

structure Rule (I V : Type) where
  reads : I → List I
  eval : Field I V → Field I V → Field I V → Field I V
  local_eval : ∀ a b u a' b' u' p,
    (∀ q ∈ reads p, a q = a' q ∧ b q = b' q ∧ u q = u' q) →
    eval a b u p = eval a' b' u' p

/-- One frame (or action) of a reference trajectory and a branch.
    The mask can overestimate their difference. -/
structure Entry (I V : Type) where
  base : Field I V
  edit : Field I V
  mask : Mask I

variable {I V : Type}

def Covered (e : Entry I V) : Prop :=
  ∀ p, e.mask p = false → e.edit p = e.base p

/-- At a fork the two shared prefix frames have empty masks. -/
def shared (x : Field I V) : Entry I V := ⟨x, x, fun _ => false⟩

theorem shared_covered (x : Field I V) : Covered (shared x) :=
  fun _ _ => rfl

/-- Dilation of the union of both lag masks and the action mask. -/
def influence (r : Rule I V) (a b u : Entry I V) : Mask I :=
  fun p => (r.reads p).any (fun q => a.mask q || b.mask q || u.mask q)

/-- A site outside the dilation has exactly the same output. -/
theorem reuse (r : Rule I V) {a b u : Entry I V}
    (ha : Covered a) (hb : Covered b) (hu : Covered u)
    (p : I) (off : influence r a b u p = false) :
    r.eval a.edit b.edit u.edit p = r.eval a.base b.base u.base p := by
  apply r.local_eval
  intro q hq
  have clean : (a.mask q || b.mask q || u.mask q) = false := by
    apply Bool.eq_false_iff.mpr
    intro h
    have hit : influence r a b u p = true := List.any_eq_true.mpr ⟨q, hq, h⟩
    rw [off] at hit
    contradiction
  simp only [Bool.or_eq_false_iff] at clean
  exact ⟨ha q clean.1.1, hb q clean.1.2, hu q clean.2⟩

/-- The output is copied outside the influence and recomputed inside. -/
def patch (m : Mask I) (base edit : Field I V) : Field I V :=
  fun p => if m p then edit p else base p

theorem patch_exact (r : Rule I V) {a b u : Entry I V}
    (ha : Covered a) (hb : Covered b) (hu : Covered u) :
    patch (influence r a b u) (r.eval a.base b.base u.base)
      (r.eval a.edit b.edit u.edit) = r.eval a.edit b.edit u.edit := by
  funext p
  cases h : influence r a b u p with
  | true => simp [patch, h]
  | false => simpa [patch, h] using (reuse r ha hb hu p h).symm

variable [DecidableEq V] [Zero V]

/-- The optimized test visits only affected sites where at least one
    output is nonzero. Compare the final stored values, including rounding. -/
def recheck (m : Mask I) (base edit : Field I V) : Mask I :=
  fun p => m p && decide (edit p ≠ 0 ∨ base p ≠ 0) && decide (edit p ≠ base p)

theorem recheck_iff {e : Entry I V} (h : Covered e) (p : I) :
    recheck e.mask e.base e.edit p = true ↔ e.edit p ≠ e.base p := by
  simp only [recheck, Bool.and_eq_true, decide_eq_true_eq]
  refine ⟨fun t => t.2, fun ne => ⟨⟨?_, ?_⟩, ne⟩⟩
  · cases hm : e.mask p with
    | true => rfl
    | false => exact False.elim (ne (h p hm))
  · by_cases hz : e.edit p = 0
    · exact Or.inr fun hb => ne (hz.trans hb.symm)
    · exact Or.inl hz

/-- With 'tight = false', propagate the geometric cone. With 'tight = true',
    remove sites whose stored outputs agree again. -/
def advance (r : Rule I V) (tight : Bool) (a b u : Entry I V) : Entry I V :=
  let m := influence r a b u
  let base := r.eval a.base b.base u.base
  let out := patch m base (r.eval a.edit b.edit u.edit)
  ⟨base, out, if tight then recheck m base out else m⟩

theorem advance_covered (r : Rule I V) (tight : Bool) (a b u : Entry I V) :
    Covered (advance r tight a b u) := by
  let e := advance r false a b u
  have cov : Covered e := by
    intro p hp
    change influence r a b u p = false at hp
    simp [e, advance, patch, hp]
  cases tight with
  | false => exact cov
  | true =>
    intro p hp
    change recheck e.mask e.base e.edit p = false at hp
    change e.edit p = e.base p
    by_cases h : e.edit p = e.base p
    · exact h
    · have hit := (recheck_iff cov p).mpr h
      rw [hp] at hit
      contradiction

theorem advance_exact_mask (r : Rule I V) (a b u : Entry I V) (p : I) :
    (advance r true a b u).mask p = true ↔
      (advance r true a b u).edit p ≠ (advance r true a b u).base p :=
  recheck_iff (advance_covered r false a b u) p

/-- The full reference recurrence, with an arbitrary spatial action per tick. -/
def full (r : Rule I V) (a b : Field I V) (u : Nat → Field I V) : Nat → Field I V
  | 0 => a
  | 1 => b
  | n + 2 => r.eval (full r a b u n) (full r a b u (n + 1)) (u n)

/-- The paired recurrence. The base field can be read from a previously
    computed trajectory, as established by the first equality below. -/
def replay (r : Rule I V) (tight : Bool) (a b : Entry I V)
    (u : Nat → Entry I V) : Nat → Entry I V
  | 0 => a
  | 1 => b
  | n + 2 => advance r tight (replay r tight a b u n)
      (replay r tight a b u (n + 1)) (u n)

private theorem twoStep {motive : Nat → Prop}
    (zero : motive 0) (one : motive 1)
    (more : ∀ n, motive n → motive (n+1) → motive (n+2)) (n : Nat) : motive n := by
  suffices pair : motive n ∧ motive (n+1) from pair.1
  induction n with
  | zero => exact ⟨zero, one⟩
  | succ k ih => exact ⟨ih.2, more k ih.1 ih.2⟩

/-- Every frame, including every intermediate frame, agrees exactly with
    the corresponding independent full run. Both strategies preserve the
    mask invariant for the next two steps. No small-error assumption. -/
theorem replay_exact (r : Rule I V) (tight : Bool) (a b : Entry I V)
    (u : Nat → Entry I V) (ha : Covered a) (hb : Covered b)
    (hu : ∀ n, Covered (u n)) (n : Nat) :
    (replay r tight a b u n).base = full r a.base b.base (fun t => (u t).base) n ∧
    (replay r tight a b u n).edit = full r a.edit b.edit (fun t => (u t).edit) n ∧
    Covered (replay r tight a b u n) := by
  induction n using twoStep with
  | zero => exact ⟨rfl, rfl, ha⟩
  | one => exact ⟨rfl, rfl, hb⟩
  | more n h₀ h₁ =>
    rw [replay, full, full]
    refine ⟨?_, ?_, advance_covered r tight _ _ _⟩
    · simp only [advance, h₀.1, h₁.1]
    · simp only [advance, patch_exact r h₀.2.2 h₁.2.2 (hu n)]
      rw [h₀.2.1, h₁.2.1]

/-- Zero skipping needs a separate premise. If the model preserves zero
    on an empty stencil then an inactive site can be cleared even if the
    cached reference value there was nonzero. -/
def active (r : Rule I V) (a b u : Field I V) : Mask I :=
  fun p => (r.reads p).any (fun q => decide (a q ≠ 0 ∨ b q ≠ 0 ∨ u q ≠ 0))

def zeros : Field I V := fun _ => 0

theorem skip_zero (r : Rule I V) (hz : r.eval zeros zeros zeros = zeros)
    (a b u : Field I V) (p : I) (off : active r a b u p = false) :
    r.eval a b u p = 0 := by
  have same : r.eval a b u p = r.eval zeros zeros zeros p := by
    apply r.local_eval
    intro q hq
    have h : ¬(a q ≠ 0 ∨ b q ≠ 0 ∨ u q ≠ 0) := by
      intro ne
      have hit : active r a b u p = true :=
        List.any_eq_true.mpr ⟨q, hq, decide_eq_true ne⟩
      rw [off] at hit
      contradiction
    simpa [zeros] using h
  rw [same, hz]
  rfl

theorem active_patch (r : Rule I V) (hz : r.eval zeros zeros zeros = zeros)
    (m : Mask I) (base a b u : Field I V) :
    (fun p => if m p then
                if active r a b u p then r.eval a b u p else 0
              else base p) =
    patch m base (r.eval a b u) := by
  funext p
  cases h : active r a b u p with
  | true => simp [patch]
  | false => simp [patch, skip_zero r hz a b u p h]

/-- Rechecked masks are exactly the disagreement with full recomputation,
    including sites that rejoin the reference after any number of edits. -/
theorem exact_disagreements (r : Rule I V) (a b : Entry I V)
    (u : Nat → Entry I V) (ha : Covered a) (hb : Covered b)
    (hu : ∀ n, Covered (u n)) (n : Nat) (p : I) :
    (replay r true a b u (n+2)).mask p = true ↔
      full r a.edit b.edit (fun t => (u t).edit) (n+2) p ≠
      full r a.base b.base (fun t => (u t).base) (n+2) p := by
  obtain ⟨base, edit, _⟩ := replay_exact r true a b u ha hb hu (n+2)
  rw [← base, ← edit, replay]
  exact advance_exact_mask r _ _ _ p

/-- The two-action specialization. The precomputed difference between the
    template and background is needed only when the decisions differ. -/
def action (on off : Field I V) (base edit : Bool) : Entry I V :=
  ⟨if base then on else off, if edit then on else off,
   fun p => (base != edit) && decide (on p ≠ off p)⟩

omit [Zero V] in
theorem action_covered (on off : Field I V) (base edit : Bool) :
    Covered (action on off base edit) := by
  intro p h
  cases base <;> cases edit <;> simp [action] at h ⊢
  · exact h
  · exact h.symm

/-- Start at the last two shared frames. Any subsequent sequence of toggles
    yields the independent edited rollout, with either replay strategy. -/
theorem fork_exact (r : Rule I V) (tight : Bool) (a b on off : Field I V)
    (base edit : Nat → Bool) (n : Nat) :
    (replay r tight (shared a) (shared b)
      (fun t => action on off (base t) (edit t)) n).edit =
    full r a b (fun t => if edit t then on else off) n :=
  (replay_exact r tight (shared a) (shared b)
    (fun t => action on off (base t) (edit t))
    (shared_covered a) (shared_covered b)
    (fun t => action_covered on off (base t) (edit t)) n).2.1

#print axioms replay_exact
#print axioms fork_exact
#print axioms exact_disagreements
#print axioms advance_exact_mask
#print axioms active_patch

/-- A backwards schedule contains both earlier read sets of every needed
    output. A finite horizon is represented by empty masks after its end.
    Source fields are available everywhere at every tick. -/
def ReadClosed (r : Rule I V) (need : Nat → Mask I) : Prop :=
  ∀ n p, need (n+2) p = true → ∀ q ∈ r.reads p,
    need n q = true ∧ need (n+1) q = true

/-- Fields outside the query's backward cone are disposable. Both are
    zeroed there, so it is sound to forget those disagreements too. -/
def restrict (m : Mask I) (e : Entry I V) : Entry I V :=
  ⟨fun p => if m p then e.base p else 0,
   fun p => if m p then e.edit p else 0,
   fun p => m p && e.mask p⟩

omit [DecidableEq V] in
theorem restrict_covered (m : Mask I) {e : Entry I V} (h : Covered e) :
    Covered (restrict m e) := by
  intro p hp
  cases hm : m p with
  | false => simp [restrict, hm]
  | true =>
    simp [restrict, hm] at hp ⊢
    exact h p hp

/-- The edited kernel need only run on the intersection. The other two
    branches read a cached base output or return zero without evaluating it. -/
theorem intersection (r : Rule I V) (tight : Bool) (a b u : Entry I V)
    (m : Mask I) (p : I) :
    (restrict m (advance r tight a b u)).edit p =
    if m p && influence r a b u p then r.eval a.edit b.edit u.edit p
    else if m p then r.eval a.base b.base u.base p else 0 := by
  cases hm : m p <;> simp [restrict, advance, patch, hm]

/-- Seed frames are kept in full. Thereafter a frame exists only on the
    scheduled sites. The action and its disagreement mask remain uncut. -/
def projected (r : Rule I V) (tight : Bool) (need : Nat → Mask I)
    (a b : Entry I V) (u : Nat → Entry I V) : Nat → Entry I V
  | 0 => a
  | 1 => b
  | n+2 => restrict (need (n+2)) (advance r tight
      (projected r tight need a b u n) (projected r tight need a b u (n+1)) (u n))

/-- The backward mask and the forward edit mask can be intersected at
    every step. Agreement is with the unrestricted independent trajectories.
    Coverage refers to disagreements between the *stored* fields. -/
theorem projected_exact (r : Rule I V) (tight : Bool) (need : Nat → Mask I)
    (closed : ReadClosed r need) (a b : Entry I V) (u : Nat → Entry I V)
    (ha : Covered a) (hb : Covered b) (hu : ∀ n, Covered (u n)) (n : Nat) :
    Covered (projected r tight need a b u n) ∧
    ∀ p, need n p = true →
      (projected r tight need a b u n).base p =
        full r a.base b.base (fun t => (u t).base) n p ∧
      (projected r tight need a b u n).edit p =
        full r a.edit b.edit (fun t => (u t).edit) n p := by
  induction n using twoStep with
  | zero => exact ⟨ha, fun _ _ => ⟨rfl, rfl⟩⟩
  | one => exact ⟨hb, fun _ _ => ⟨rfl, rfl⟩⟩
  | more n h₀ h₁ =>
    rw [projected]
    refine ⟨restrict_covered _ (advance_covered r tight _ _ _), ?_⟩
    intro p hp
    have reads := closed n p hp
    simp only [restrict, hp, ite_true, advance, full,
               patch_exact r h₀.1 h₁.1 (hu n)]
    constructor
    · apply r.local_eval
      intro q hq
      obtain ⟨l, k⟩ := reads q hq
      exact ⟨(h₀.2 q l).1, (h₁.2 q k).1, rfl⟩
    · apply r.local_eval
      intro q hq
      obtain ⟨l, k⟩ := reads q hq
      exact ⟨(h₀.2 q l).2, (h₁.2 q k).2, rfl⟩

/-- On retained sites the rechecked mask agrees with the disagreement
    between full trajectories. Outside the retention mask it is empty. -/
theorem projected_mask (r : Rule I V) (need : Nat → Mask I)
    (closed : ReadClosed r need) (a b : Entry I V) (u : Nat → Entry I V)
    (ha : Covered a) (hb : Covered b) (hu : ∀ n, Covered (u n)) (n : Nat) (p : I) :
    (projected r true need a b u (n+2)).mask p = true ↔
      need (n+2) p = true ∧
      full r a.edit b.edit (fun t => (u t).edit) (n+2) p ≠
      full r a.base b.base (fun t => (u t).base) (n+2) p := by
  cases hp : need (n+2) p with
  | false => simp [projected, restrict, hp]
  | true =>
    obtain ⟨base, edit⟩ :=
      (projected_exact r true need closed a b u ha hb hu (n+2)).2 p hp
    rw [← base, ← edit, projected]
    simp only [restrict, hp, Bool.true_and, ite_true, true_and]
    exact advance_exact_mask r _ _ _ p

#print axioms projected_mask
#print axioms intersection
#print axioms projected_exact

/-- One conservative schedule for a finite final query. Each backward
    layer contains its successor as well as all of that successor's reads.
    This construction specifies mask membership, not a list implementation
    for production. It also works for asymmetric stencils. -/
def layers (r : Rule I V) (query : List I) : Nat → List I
  | 0 => query
  | k+1 => layers r query k ++ (layers r query k).flatMap r.reads

variable [DecidableEq I]

def backward (r : Rule I V) (query : List I) (last : Nat) : Nat → Mask I :=
  fun t p => decide (t ≤ last ∧ p ∈ layers r query (last-t))

omit [DecidableEq V] [Zero V] in
theorem backward_closed (r : Rule I V) (query : List I) (last : Nat) :
    ReadClosed r (backward r query last) := by
  intro n p hp q hq
  simp only [backward, decide_eq_true_eq] at hp ⊢
  obtain ⟨ht, h⟩ := hp
  have first : q ∈ layers r query (last-(n+1)) := by
    rw [show last-(n+1) = last-(n+2)+1 by omega, layers]
    exact List.mem_append_right _ (List.mem_flatMap.mpr ⟨p, h, hq⟩)
  have second : q ∈ layers r query (last-n) := by
    rw [show last-n = last-(n+1)+1 by omega, layers]
    exact List.mem_append_left _ first
  exact ⟨⟨by omega, second⟩, ⟨by omega, first⟩⟩

/-- No schedule assumption is needed for this concrete backward dilation.
    For either mask strategy, all requested final predictions are exact. -/
theorem query_exact (r : Rule I V) (tight : Bool) (query : List I) (last : Nat)
    (a b : Field I V) (u : Nat → Entry I V) (hu : ∀ n, Covered (u n))
    (p : I) (hp : p ∈ query) :
    (projected r tight (backward r query last) (shared a) (shared b) u last).edit p =
      full r a b (fun t => (u t).edit) last p := by
  have given : backward r query last last p = true := by
    simp [backward, layers, hp]
  exact ((projected_exact r tight _ (backward_closed r query last) _ _ u
    (shared_covered a) (shared_covered b) hu last).2 p given).2

#print axioms backward_closed
#print axioms query_exact

end BranchReplay
