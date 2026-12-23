use crate::{BRICK_SIDE, BrickKey};

struct LossLayer {
    tick: u64,
    bricks: Vec<(BrickKey, u16)>,
}

/// Each loss is a local perturbation after a complete six-matching step.
/// On later steps its influence travels at most two cells along each axis.
#[derive(Default)]
pub(crate) struct LossHistory {
    tick: u64,
    layers: Vec<LossLayer>,
}

impl LossHistory {
    pub(crate) fn record(&mut self, bricks: Vec<(BrickKey, u16)>) {
        self.tick = self.tick.checked_add(1).expect("simulation tick overflow");
        if !bricks.is_empty() {
            self.layers.push(LossLayer { tick: self.tick, bricks });
        }
    }

    pub(crate) fn bytes(&self) -> usize {
        self.layers.capacity() * std::mem::size_of::<LossLayer>()
            + self
                .layers
                .iter()
                .map(|layer| layer.bricks.capacity() * std::mem::size_of::<(BrickKey, u16)>())
                .sum::<usize>()
    }

    /// Query a finite camera window in x-fastest order. A maximum within a
    /// loss layer accounts for all possible causal predecessors, then maxima
    /// are summed across independent loss layers. Empty regions remain exact.
    pub(crate) fn window(&self, origin: [i64; 3], size: [usize; 3]) -> Vec<u16> {
        let count = size.into_iter().try_fold(1usize, |a, b| a.checked_mul(b)).expect("certificate window overflow");
        let mut total = vec![0u16; count];
        let mut scratch = vec![0u16; count];
        for layer in &self.layers {
            scratch.fill(0);
            let reach = 2 * i128::from(self.tick - layer.tick);
            for &(key, loss) in &layer.bricks {
                let corner = key.origin();
                let lower: [usize; 3] = std::array::from_fn(|axis| {
                    (i128::from(corner[axis]) - reach - i128::from(origin[axis])).clamp(0, size[axis] as i128) as usize
                });
                let upper: [usize; 3] = std::array::from_fn(|axis| {
                    (i128::from(corner[axis]) + BRICK_SIDE as i128 + reach - i128::from(origin[axis]))
                        .clamp(0, size[axis] as i128) as usize
                });
                for z in lower[2]..upper[2] {
                    for y in lower[1]..upper[1] {
                        let base = (z * size[1] + y) * size[0];
                        for bound in &mut scratch[base + lower[0]..base + upper[0]] {
                            *bound = (*bound).max(loss);
                        }
                    }
                }
            }
            for (bound, loss) in total.iter_mut().zip(&scratch) {
                *bound = bound.saturating_add(*loss);
            }
        }
        total
    }
}
