#![doc = include_str!("../README.md")]
use std::collections::{BTreeSet, HashMap};
use std::fmt;

/// Signed cell coordinates. The engine owns storage and boundary behavior.
pub type Cell = [i32; 3];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    EmptyQuery,
    CoordinateOverflow,
    NodeLimit,
    BufferSize,
    InvalidSelection,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{self:?}")
    }
}
impl std::error::Error for Error {}

#[derive(Clone, Copy, Hash, PartialEq, Eq)]
struct Key<const N: usize> {
    dependencies: [usize; N],
    action: u32,
}

struct Update<const N: usize> {
    cell: Cell,
    tick: u32,
    key: Key<N>,
}

/// Immutable, shareable schedule. Each concurrent call needs its own scratch.
pub struct Plan<const N: usize> {
    initial: Vec<Cell>,
    updates: Vec<Update<N>>,
    outputs: Vec<usize>,
    independent_updates: usize,
    bounds: [Cell; 2],
    probes_per_scenario: usize,
}

impl<const N: usize> Plan<N> {
    /// Resolve ordered dependency cells with checked coordinate arithmetic.
    fn neighbors(cell: Cell, stencil: &[[i32; 3]; N]) -> Result<[Cell; N], Error> {
        let mut result = [[0; 3]; N];
        for (neighbor, offset) in result.iter_mut().zip(stencil) {
            for axis in 0..3 {
                neighbor[axis] = cell[axis].checked_add(offset[axis]).ok_or(Error::CoordinateOverflow)?;
            }
        }
        Ok(result)
    }

    /// Prepare a query. `action` supplies a local token for each scenario,
    /// zero-based input tick, and cell. Equal tokens must produce the same
    /// operation for equal inputs at that place and tick.
    ///
    /// The node limit bounds stored state nodes and also caps the total number
    /// of distinct (time, cell) pairs explored. Outputs are scenario-major
    /// and follow the caller's probe order, including any duplicates.
    // The output is scenario-major, while the compiler stores versions by cell.
    #[allow(clippy::needless_range_loop)]
    pub fn compile(
        probes: &[Cell],
        steps: u32,
        scenarios: usize,
        stencil: [[i32; 3]; N],
        node_limit: usize,
        mut action: impl FnMut(usize, u32, Cell) -> u32,
    ) -> Result<Self, Error> {
        if probes.is_empty() || scenarios == 0 {
            return Err(Error::EmptyQuery);
        }
        let output_len = probes.len().checked_mul(scenarios).ok_or(Error::NodeLimit)?;
        if output_len > node_limit || steps as usize >= node_limit {
            return Err(Error::NodeLimit);
        }
        let mut layers = vec![probes.iter().copied().collect::<BTreeSet<_>>()];
        let mut points = layers[0].len();
        for _ in 0..steps {
            let mut layer = BTreeSet::new();
            for &cell in layers.last().unwrap() {
                for neighbor in Self::neighbors(cell, &stencil)? {
                    if layer.insert(neighbor) {
                        points += 1;
                        if points > node_limit {
                            return Err(Error::NodeLimit);
                        }
                    }
                }
            }
            layers.push(layer);
        }
        let initial: Vec<_> = layers.pop().unwrap().into_iter().collect();
        let mut previous: HashMap<_, _> =
            initial.iter().enumerate().map(|(index, &cell)| (cell, vec![index; scenarios])).collect();
        let mut updates = Vec::new();
        for (tick, layer) in layers.into_iter().rev().enumerate() {
            let mut next = HashMap::with_capacity(layer.len());
            for cell in layer {
                let neighbors = Self::neighbors(cell, &stencil)?;
                let mut versions = HashMap::new();
                let mut indices = Vec::with_capacity(scenarios);
                for scenario in 0..scenarios {
                    let key = Key {
                        dependencies: neighbors.map(|neighbor| previous[&neighbor][scenario]),
                        action: action(scenario, tick as u32, cell),
                    };
                    let index = match versions.get(&key) {
                        Some(&index) => index,
                        None => {
                            let index = initial.len() + updates.len();
                            if index == node_limit {
                                return Err(Error::NodeLimit);
                            }
                            updates.push(Update { cell, tick: tick as u32, key });
                            versions.insert(key, index);
                            index
                        }
                    };
                    indices.push(index);
                }
                next.insert(cell, indices);
            }
            previous = next;
        }
        let mut outputs = Vec::with_capacity(output_len);
        for scenario in 0..scenarios {
            outputs.extend(probes.iter().map(|p| previous[p][scenario]));
        }
        let mut bounds = [probes[0]; 2];
        for cell in initial.iter().copied().chain(updates.iter().map(|step| step.cell)) {
            for (axis, value) in cell.into_iter().enumerate() {
                bounds[0][axis] = bounds[0][axis].min(value);
                bounds[1][axis] = bounds[1][axis].max(value);
            }
        }
        Ok(Self {
            bounds,
            probes_per_scenario: probes.len(),
            independent_updates: (points - initial.len()).saturating_mul(scenarios),
            initial,
            updates,
            outputs,
        })
    }

    pub fn scratch_len(&self) -> usize {
        self.initial.len() + self.updates.len()
    }

    pub fn output_len(&self) -> usize {
        self.outputs.len()
    }

    pub fn update_count(&self) -> usize {
        self.updates.len()
    }

    /// Count structurally distinct updates at each input tick.
    pub fn updates_by_tick(&self) -> Vec<usize> {
        let mut counts = Vec::new();
        for step in &self.updates {
            let tick = step.tick as usize;
            if counts.len() <= tick {
                counts.resize(tick + 1, 0);
            }
            counts[tick] += 1;
        }
        counts
    }

    pub fn independent_update_count(&self) -> usize {
        self.independent_updates
    }

    pub fn required_initial_cells(&self) -> &[Cell] {
        &self.initial
    }

    /// Translate both probes and scheduled actions by an integer offset.
    /// Callbacks receive world coordinates. Reuse is valid where the
    /// declared stencil still applies, including at translated boundaries.
    pub fn evaluate_at<T: Copy>(
        &self,
        offset: Cell,
        scratch: &mut [T],
        output: &mut [T],
        mut initial: impl FnMut(Cell) -> T,
        mut update: impl FnMut(Cell, u32, u32, [T; N]) -> T,
    ) -> Result<(), Error> {
        for cell in self.bounds {
            for (coordinate, delta) in cell.into_iter().zip(offset) {
                coordinate.checked_add(delta).ok_or(Error::CoordinateOverflow)?;
            }
        }
        let translate = |[x, y, z]: Cell| [x + offset[0], y + offset[1], z + offset[2]];
        self.evaluate(
            scratch,
            output,
            |cell| initial(translate(cell)),
            |cell, t, a, inputs| update(translate(cell), t, a, inputs),
        )
    }

    /// Evaluate using caller-owned buffers, with zero allocations in Prism.
    /// Inputs are loaded once per required coordinate. A snapshot must remain
    /// consistent throughout the call. The callback defines all arithmetic.
    pub fn evaluate<T: Copy>(
        &self,
        scratch: &mut [T],
        output: &mut [T],
        mut initial: impl FnMut(Cell) -> T,
        mut update: impl FnMut(Cell, u32, u32, [T; N]) -> T,
    ) -> Result<(), Error> {
        if scratch.len() < self.scratch_len() || output.len() != self.output_len() {
            return Err(Error::BufferSize);
        }
        for (slot, &cell) in scratch.iter_mut().zip(&self.initial) {
            *slot = initial(cell);
        }
        for (slot, step) in (self.initial.len()..).zip(&self.updates) {
            let inputs = step.key.dependencies.map(|index| scratch[index]);
            scratch[slot] = update(step.cell, step.tick, step.key.action, inputs);
        }
        for (value, &index) in output.iter_mut().zip(&self.outputs) {
            *value = scratch[index];
        }
        Ok(())
    }
}

/// An optional index for evaluating only selected scenarios of a prepared plan.
pub struct Selection<'a, const N: usize> {
    plan: &'a Plan<N>,
    needed_by: Vec<u64>,
    all: u64,
}

impl<const N: usize> Plan<N> {
    /// Record which of at most 64 scenarios consumes each state.
    pub fn prepare_selection(&self) -> Result<Selection<'_, N>, Error> {
        let count = self.output_len() / self.probes_per_scenario;
        if count > 64 {
            return Err(Error::InvalidSelection);
        }
        let mut needed_by = vec![0; self.scratch_len()];
        for (i, &slot) in self.outputs.iter().enumerate() {
            needed_by[slot] |= 1_u64 << (i / self.probes_per_scenario);
        }
        for (i, step) in self.updates.iter().enumerate().rev() {
            let consumers = needed_by[self.initial.len() + i];
            for parent in step.key.dependencies {
                needed_by[parent] |= consumers;
            }
        }
        Ok(Selection { plan: self, needed_by, all: u64::MAX >> (64 - count) })
    }
}

impl<const N: usize> Selection<'_, N> {
    /// Evaluate the union of dependencies of the selected scenarios.
    /// Leave unselected outputs unchanged. Return the number of updates run.
    /// Scratch has the same layout and size as ordinary plan execution.
    pub fn evaluate<T: Copy>(
        &self,
        mask: u64,
        scratch: &mut [T],
        output: &mut [T],
        mut initial: impl FnMut(Cell) -> T,
        mut update: impl FnMut(Cell, u32, u32, [T; N]) -> T,
    ) -> Result<usize, Error> {
        let plan = self.plan;
        if mask == 0 || mask & !self.all != 0 {
            return Err(Error::InvalidSelection);
        }
        if mask == self.all {
            plan.evaluate(scratch, output, initial, update)?;
            return Ok(plan.update_count());
        }
        if scratch.len() < plan.scratch_len() || output.len() != plan.output_len() {
            return Err(Error::BufferSize);
        }
        for (i, &cell) in plan.initial.iter().enumerate() {
            if self.needed_by[i] & mask != 0 {
                scratch[i] = initial(cell);
            }
        }
        let mut executed = 0;
        for (i, step) in plan.updates.iter().enumerate() {
            let slot = plan.initial.len() + i;
            if self.needed_by[slot] & mask != 0 {
                let args = step.key.dependencies.map(|index| scratch[index]);
                scratch[slot] = update(step.cell, step.tick, step.key.action, args);
                executed += 1;
            }
        }
        for (i, (&slot, value)) in plan.outputs.iter().zip(output.iter_mut()).enumerate() {
            if mask & (1_u64 << (i / plan.probes_per_scenario)) != 0 {
                *value = scratch[slot];
            }
        }
        Ok(executed)
    }
}
