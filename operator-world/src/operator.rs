use crate::volume::{BRICK_CELLS, BRICK_VALUES, HALO_VALUES};

pub const CHANNELS: usize = 4;
pub const HEAT: usize = 0;
pub const MOISTURE: usize = 1;
pub const LIGHT: usize = 2;
pub const AEROSOL: usize = 3;
pub const DENOMINATOR: u32 = 256;
pub const ROW: usize = CHANNELS + 10;

/// Inputs are four local channels, six face samples, and four local nonlinear
/// features: absorbed light, transmitted light, evaporating and remaining moisture.
/// Their respective Lipschitz factors are 1, 2, 1, 2; the effective row gain
/// (sum of coefficient times factor) must not exceed 256.
/// All values are normalized u16, and the denominator is Q8.
#[derive(Clone, Debug)]
pub struct Operator {
    rows: [[u16; ROW]; CHANNELS],
    gain: u16,
}

impl Operator {
    pub fn new(rows: [[u16; ROW]; CHANNELS]) -> Result<Self, &'static str> {
        let gain = rows
            .iter()
            .map(|row| {
                row.iter().enumerate().map(|(i, &v)| u32::from(v) * if i == 11 || i == 13 { 2 } else { 1 }).sum::<u32>()
            })
            .max()
            .unwrap();
        if gain > DENOMINATOR {
            return Err("operator row exceeds unity");
        }
        Ok(Self { rows, gain: gain as u16 })
    }

    /// Quantize arbitrary nonnegative model/controller proposals into an
    /// admissible Q8 operator. This is radial normalization with integer
    /// largest-remainder allocation over the effective Lipschitz weights.
    /// Invalid proposals are rejected, and zero rows remain zero.
    pub fn projected(raw: [[f64; ROW]; CHANNELS], max_gain: u16) -> Result<Self, &'static str> {
        if max_gain > 256 || raw.iter().flatten().any(|v| !v.is_finite() || *v < 0.0) {
            return Err("invalid operator proposal");
        }
        let mut rows = [[0; ROW]; CHANNELS];
        for (r, proposal) in raw.iter().enumerate() {
            let scale = proposal.iter().copied().fold(0.0, f64::max);
            if scale == 0.0 {
                continue;
            }
            let weights = proposal.map(|v| v / scale);
            let cost = std::array::from_fn::<u16, ROW, _>(|i| if i == 11 || i == 13 { 2 } else { 1 });
            let mass: f64 = weights.iter().zip(cost).map(|(w, c)| w * f64::from(c)).sum();
            let mut left = max_gain;
            let target = weights.map(|w| w / mass * f64::from(max_gain));
            for i in 0..ROW {
                let n = (target[i].floor() as u16).min(left / cost[i]);
                rows[r][i] = n;
                left -= n * cost[i];
            }
            let mut order = std::array::from_fn::<usize, ROW, _>(|i| i);
            order.sort_by(|&a, &b| {
                (target[b] - f64::from(rows[r][b])).total_cmp(&(target[a] - f64::from(rows[r][a]))).then(a.cmp(&b))
            });
            for i in order {
                if weights[i] > 0.0 && left >= cost[i] {
                    rows[r][i] += 1;
                    left -= cost[i];
                }
            }
        }
        Self::new(rows)
    }

    /// Inflow along the given arbitrary world-space vector, quantized to six
    /// faces. This is directional transport, not a continuous velocity solver.
    /// Absorbed light and suspended moisture can influence other channels.
    pub fn medium(
        direction: [f64; 3],
        spread: u16,
        advection: u16,
        fade: u16,
        absorption: u16,
        suspension: u16,
    ) -> Result<Self, &'static str> {
        if direction.iter().any(|v| !v.is_finite()) {
            return Err("non-finite direction");
        }
        let total =
            6 * u32::from(spread) + u32::from(advection) + u32::from(fade) + u32::from(absorption.max(suspension));
        if total > DENOMINATOR || absorption.max(suspension) > fade {
            return Err("operator coefficients exceed the reaction budget");
        }
        // Rescale before L1 normalization, so large finite directions cannot overflow.
        let largest = direction.iter().copied().map(f64::abs).fold(0.0, f64::max);
        let unit = if largest > 0.0 { direction.map(|v| v / largest) } else { [0.0; 3] };
        let magnitude = unit.iter().map(|v| v.abs()).sum::<f64>();
        let mut neighbor = [spread; 6];
        if magnitude > 0.0 {
            let mut remaining = advection;
            // Largest remainder by redistributing the residual to the strongest axis.
            let strongest = (0..3).max_by(|&a, &b| unit[a].abs().total_cmp(&unit[b].abs())).unwrap();
            for i in 0..3 {
                let amount = ((unit[i].abs() / magnitude * f64::from(advection)).floor() as u16).min(remaining);
                neighbor[2 * i + usize::from(unit[i] < 0.0)] += amount;
                remaining -= amount;
            }
            neighbor[2 * strongest + usize::from(unit[strongest] < 0.0)] += remaining;
        }
        let transport: u16 = neighbor.iter().sum();
        let retention = 256 - transport - fade;
        let mut rows = [[0; ROW]; CHANNELS];
        for (c, row) in rows.iter_mut().enumerate() {
            row[c] = retention;
            row[CHANNELS..CHANNELS + 6].copy_from_slice(&neighbor);
        }
        // Split part of local light according to moisture and part of local
        // moisture according to heat. The gates live on state, not material IDs.
        // Fade reserves the extra Lipschitz factor of each difference feature.
        rows[LIGHT][LIGHT] -= absorption;
        rows[LIGHT][11] = absorption;
        rows[HEAT][HEAT] -= absorption;
        rows[HEAT][10] = absorption;
        rows[MOISTURE][MOISTURE] -= suspension;
        rows[MOISTURE][13] = suspension;
        rows[AEROSOL][AEROSOL] -= suspension;
        rows[AEROSOL][12] = suspension;
        Self::new(rows)
    }

    pub fn gain(&self) -> u16 {
        self.gain
    }
    pub fn weights(&self) -> &[[u16; ROW]; CHANNELS] {
        &self.rows
    }
}

#[derive(Clone)]
pub struct Bank {
    weights: Vec<u16>,
    gain: u16,
}
impl Bank {
    pub fn new(operators: &[Operator]) -> Result<Self, &'static str> {
        if operators.is_empty() || operators.len() > 256 {
            return Err("bank needs 1..=256 operators");
        }
        let weights = operators.iter().flat_map(|op| op.rows.iter().flatten().copied()).collect();
        Ok(Self { weights, gain: operators.iter().map(Operator::gain).max().unwrap() })
    }
    pub fn gain(&self) -> u16 {
        self.gain
    }
    pub fn len(&self) -> usize {
        self.weights.len() / (ROW * CHANNELS)
    }
    pub fn coefficients(&self) -> &[u16] {
        &self.weights
    }
    pub fn is_empty(&self) -> bool {
        self.weights.is_empty()
    }
    pub(crate) fn row(&self, id: u8, channel: usize) -> &[u16] {
        let start = (usize::from(id) * CHANNELS + channel) * ROW;
        &self.weights[start..start + ROW]
    }
}

/// Adapted from Iota's byte layout: bit 0 stable, 1..4 keep level, 5..6
/// mode (0 native, 1 packed in this pilot), 7 lattice. Keep 0..8 preserves the upper byte
/// and the chosen lower bitplanes of a normalized u16 field sample.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Crisp(u8);
impl Crisp {
    pub fn lattice(keep: u8) -> Self {
        assert!(keep <= 8);
        Self(0x81 | (keep << 1))
    }
    pub fn bits(self) -> u8 {
        self.0
    }
    pub fn keep(self) -> u8 {
        (self.0 >> 1) & 15
    }
    pub fn packed(self) -> bool {
        self.0 & 0x20 != 0
    }
    pub(crate) fn with_packing(self, packed: bool) -> Self {
        Self((self.0 & !0x20) | (u8::from(packed) << 5))
    }
    pub fn stable(self) -> bool {
        self.0 & 1 != 0
    }
    pub fn mask(self) -> u16 {
        u16::MAX << (8 - self.keep())
    }
    /// OR reduction gives a safe, cheap upper envelope on any shaved tail.
    pub fn choose(tail_union: u16, allowance: u16) -> Self {
        for k in 0..=8 {
            let state = Self::lattice(k);
            if tail_union & !state.mask() <= allowance {
                return state;
            }
        }
        unreachable!("full precision has zero tail")
    }
}

/// Row input indexes for an arbitrary padded 3D grid, with channels interleaved.
#[inline(always)]
pub(crate) fn cell(src: &[u16], p: usize, sx: usize, sy: usize, sz: usize, id: u8, bank: &Bank, out: &mut [u16]) {
    let light = src[p + LIGHT];
    let moisture = src[p + MOISTURE];
    let heat = src[p + HEAT];
    let absorbed = light.min(moisture);
    let transmitted = light - absorbed;
    let evaporating = moisture.min(heat);
    let remaining = moisture - evaporating;
    for c in 0..CHANNELS {
        let w = bank.row(id, c);
        let sum = u32::from(w[0]) * u32::from(src[p])
            + u32::from(w[1]) * u32::from(src[p + 1])
            + u32::from(w[2]) * u32::from(src[p + 2])
            + u32::from(w[3]) * u32::from(src[p + 3])
            + u32::from(w[4]) * u32::from(src[p + c - sx])
            + u32::from(w[5]) * u32::from(src[p + c + sx])
            + u32::from(w[6]) * u32::from(src[p + c - sy])
            + u32::from(w[7]) * u32::from(src[p + c + sy])
            + u32::from(w[8]) * u32::from(src[p + c - sz])
            + u32::from(w[9]) * u32::from(src[p + c + sz])
            + u32::from(w[10]) * u32::from(absorbed)
            + u32::from(w[11]) * u32::from(transmitted)
            + u32::from(w[12]) * u32::from(evaporating)
            + u32::from(w[13]) * u32::from(remaining);
        out[c] = (sum >> 8) as u16;
    }
}

pub(crate) fn brick(
    input: &[u16; HALO_VALUES],
    material: &[u8; BRICK_CELLS],
    bank: &Bank,
    output: &mut [u16; BRICK_VALUES],
) {
    #[cfg(feature = "praetor")]
    // Every id is checked against the bank by the volume before this call.
    unsafe {
        boxel_transport_brick(
            input.as_ptr(),
            material.as_ptr(),
            bank.weights.as_ptr(),
            bank.len() as u64,
            output.as_mut_ptr(),
        );
    }
    #[cfg(not(feature = "praetor"))]
    for z in 0..8 {
        for y in 0..8 {
            for x in 0..8 {
                let v = (z * 8 + y) * 8 + x;
                let p = (((z + 1) * 10 + y + 1) * 10 + x + 1) * 4;
                cell(input, p, 4, 40, 400, material[v], bank, &mut output[v * 4..v * 4 + 4]);
            }
        }
    }
}

pub(crate) fn shave(values: &mut [u16; BRICK_VALUES], mask: u16) {
    if mask == u16::MAX {
        return;
    }
    #[cfg(feature = "praetor")]
    unsafe {
        boxel_shave_brick(values.as_mut_ptr(), mask);
    }
    #[cfg(not(feature = "praetor"))]
    for value in values {
        *value &= mask;
    }
}

#[cfg(feature = "praetor")]
unsafe extern "C" {
    fn boxel_transport_brick(
        input: *const u16,
        material: *const u8,
        weights: *const u16,
        bank_len: u64,
        output: *mut u16,
    );
    fn boxel_shave_brick(data: *mut u16, mask: u16);
}
