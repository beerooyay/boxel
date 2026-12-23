import Init
import Lean

/-- Signed shared face flux, a monotone integer map with slope at most one. -/
def Admissible (q : Int → Int) : Prop :=
  q 0 = 0 ∧ ∀ x y : Int, x ≤ y → 0 ≤ q y - q x ∧ q y - q x ≤ y - x

def exchange (q : Int → Int) (a b : Int) : Int × Int :=
  (a - q (a-b), b + q (a-b))

theorem pair_conserves (q : Int → Int) (a b : Int) :
    (exchange q a b).1 + (exchange q a b).2 = a + b := by
  simp [exchange]; omega

theorem pair_no_overshoot (q : Int → Int) (h : Admissible q) (a b : Int) (hab : b ≤ a) :
    b ≤ (exchange q a b).1 ∧ (exchange q a b).1 ≤ a ∧
    b ≤ (exchange q a b).2 ∧ (exchange q a b).2 ≤ a := by
  have bound := h.2 0 (a-b) (by omega)
  rw [h.1] at bound
  simp [exchange]; omega

theorem pair_monotone (q : Int → Int) (h : Admissible q) (a b c d : Int)
    (hac : a ≤ c) (hbd : b ≤ d) :
    (exchange q a b).1 ≤ (exchange q c d).1 ∧
    (exchange q a b).2 ≤ (exchange q c d).2 := by
  simp [exchange]
  by_cases hdiff : a-b ≤ c-d
  · have bounds := h.2 (a-b) (c-d) hdiff
    omega
  · have bounds := h.2 (c-d) (a-b) (by omega)
    omega

theorem pair_translate (q : Int → Int) (a b e : Int) :
    exchange q (a+e) (b+e) = ((exchange q a b).1+e, (exchange q a b).2+e) := by
  have h : a+e-(b+e) = a-b := by omega
  simp [exchange,h]
  constructor <;> omega

/-- Each parity matching is a collection of disjoint nonexpansive pair maps. -/
theorem pair_nonexpansive (q : Int → Int) (h : Admissible q) (a b c d e : Int)
    (h1 : a ≤ c+e) (h2 : b ≤ d+e) (h3 : c ≤ a+e) (h4 : d ≤ b+e) :
    (exchange q a b).1 ≤ (exchange q c d).1+e ∧
    (exchange q a b).2 ≤ (exchange q c d).2+e ∧
    (exchange q c d).1 ≤ (exchange q a b).1+e ∧
    (exchange q c d).2 ≤ (exchange q a b).2+e := by
  have fwd := pair_monotone q h a b (c+e) (d+e) h1 h2
  have rev := pair_monotone q h c d (a+e) (b+e) h3 h4
  rw [pair_translate] at fwd rev
  exact ⟨fwd.1, fwd.2, rev.1, rev.2⟩

/-- Integer slopes cannot make a single step jump by more than one count. -/
theorem slope_step (s x : Nat) (hs : s ≤ 128) :
    x*s/256 ≤ (x+1)*s/256 ∧ (x+1)*s/256 ≤ x*s/256+1 := by
  rw [Nat.add_mul, Nat.one_mul]
  omega

theorem segment_boundary (s : Nat) : 4096*s/256 = 16*s := by omega

/-- Prefix transfer grows by at most one half of the completed bin width. -/
theorem prefix_half (base k s : Nat) (hb : 2*base ≤ 4096*k)
    (hs : s ≤ 128) : 2*(base+16*s) ≤ 4096*(k+1) := by omega

theorem segment_half (base k s r : Nat) (hb : 2*base ≤ 4096*k)
    (hs : s ≤ 128) : 2*(base+r*s/256) ≤ 4096*k+r := by
  have hmul := Nat.mul_le_mul_left r hs
  omega

/-- The previous bin's final integer value and the next bin's first value
    meet with an increment of zero or one. -/
theorem segment_join (base s : Nat) (hs : s ≤ 128) :
    base+4095*s/256 ≤ base+16*s ∧ base+16*s ≤ base+4095*s/256+1 := by
  have h := slope_step s 4095 hs
  have heq : (4095+1)*s/256 = 16*s := segment_boundary s
  rw [heq] at h
  omega


/-- A packed brick's ledger partitions exactly into 512 base shares and
    the remainder of extra counts. Each share stays in the original tail range. -/
theorem ledger_total (r : Nat) : r/512*512 + r%512 = r := by omega

theorem ledger_tail_bound (r tail : Nat) (h : r ≤ 512*tail) :
    r/512 ≤ tail ∧ (r%512 > 0 → r/512+1 ≤ tail) := by omega

theorem restored_tail_error (original share tail : Nat) (ho : original ≤ tail) (hs : share ≤ tail) :
    original ≤ share+tail ∧ share ≤ original+tail := by omega

#print axioms pair_conserves
#print axioms pair_nonexpansive
#print axioms slope_step
#print axioms segment_boundary
#print axioms prefix_half
#print axioms segment_half
#print axioms segment_join
#print axioms ledger_total
#print axioms ledger_tail_bound
#print axioms restored_tail_error
