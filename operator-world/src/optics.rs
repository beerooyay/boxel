//! Passive angular exchange and certified discrete volume compositing.
use crate::CHANNELS;

pub const Q: u32 = 65_536;
pub type Rgb = [u32; 3];

/// Energy counts in angular bins, expressed in a common energy quantum.
/// Column i transfers energy from incident bin i into all outgoing bins.
pub struct OpticalOperator<const N: usize> {
    columns: [[u32; N]; N],
}

#[derive(Debug, PartialEq, Eq)]
pub struct OpticalExchange<const N: usize> {
    pub outgoing: [u64; N],
    pub absorbed: u64,
}

impl<const N: usize> OpticalOperator<N> {
    pub fn new(columns: [[u32; N]; N]) -> Option<Self> {
        if N == 0 || N > 64 || columns.iter().any(|c| c.iter().map(|&w| u64::from(w)).sum::<u64>() > u64::from(Q)) {
            return None;
        }
        Some(Self { columns })
    }

    /// Project nonnegative coefficient proposals onto a per-column Q16 budget.
    /// Overflowing columns are scaled proportionally using integer arithmetic.
    pub fn projected(mut columns: [[u32; N]; N]) -> Option<Self> {
        if N == 0 || N > 64 {
            return None;
        }
        for column in &mut columns {
            let sum = column.iter().map(|&w| u64::from(w)).sum::<u64>();
            if sum > u64::from(Q) {
                for weight in column {
                    *weight = (u64::from(*weight) * u64::from(Q) / sum) as u32;
                }
            }
        }
        Self::new(columns)
    }

    pub fn scatter(&self, incident: [u32; N]) -> OpticalExchange<N> {
        let mut outgoing = [0; N];
        let mut absorbed = 0;
        for (column, input) in self.columns.iter().zip(incident) {
            let mut remaining = u64::from(input);
            for (output, &weight) in outgoing.iter_mut().zip(column) {
                let transfer = (u64::from(input) * u64::from(weight)) >> 16;
                *output += transfer;
                remaining -= transfer;
            }
            absorbed += remaining;
        }
        OpticalExchange { outgoing, absorbed }
    }
}

/// Inclusive intervals over the quantized radiance or transmission domain.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Interval {
    lo: u32,
    hi: u32,
}

impl Interval {
    pub fn new(lo: u32, hi: u32) -> Self {
        assert!(lo <= hi);
        Self { lo, hi }
    }
    pub fn lo(self) -> u32 {
        self.lo
    }
    pub fn hi(self) -> u32 {
        self.hi
    }
    pub fn contains(self, value: u32) -> bool {
        self.lo <= value && value <= self.hi
    }
    pub fn width(self) -> u32 {
        self.hi - self.lo
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Segment {
    transmittance: u32,
    source: Rgb,
}

#[derive(Clone, Copy, Debug)]
pub struct BoundedSegment {
    transmittance: Interval,
    source: [Interval; 3],
}

#[inline]
fn mix(t: u32, source: u32, behind: u32) -> u32 {
    ((u64::from(Q - t) * u64::from(source) + u64::from(t) * u64::from(behind)) >> 16) as u32
}

impl Segment {
    pub fn new(transmittance: u32, source: Rgb) -> Self {
        assert!(transmittance <= Q);
        Self { transmittance, source }
    }
    pub fn over(self, behind: Rgb) -> Rgb {
        std::array::from_fn(|c| mix(self.transmittance, self.source[c], behind[c]))
    }
}

impl BoundedSegment {
    pub fn new(transmittance: Interval, source: [Interval; 3]) -> Self {
        assert!(transmittance.hi <= Q);
        Self { transmittance, source }
    }
    /// The blend is monotone in both radiances and affine in transmission
    /// before integer rounding. The endpoint envelope remains exact after floor.
    pub fn over(self, behind: [Interval; 3]) -> [Interval; 3] {
        std::array::from_fn(|c| {
            let t = self.transmittance;
            let s = self.source[c];
            let r = behind[c];
            Interval::new(
                mix(t.lo, s.lo, r.lo).min(mix(t.hi, s.lo, r.lo)),
                mix(t.lo, s.hi, r.hi).max(mix(t.hi, s.hi, r.hi)),
            )
        })
    }
}

/// A monotone material mapping for a homogeneous ray segment. LUT entry k
/// represents optical depth k/32. Source entries are normalized HDR radiance.
/// The certificate applies to this discrete law, including LUT quantization.
pub struct OpticalLaw {
    extinction: [u16; CHANNELS],
    source: [[u16; CHANNELS]; 3],
    transmission: [u32; 257],
}

impl OpticalLaw {
    pub fn new(extinction: [u16; CHANNELS], source: [[u16; CHANNELS]; 3]) -> Self {
        let transmission = std::array::from_fn(|k| (f64::from(Q) * (-(k as f64) / 32.0).exp()).floor() as u32);
        Self { extinction, source, transmission }
    }

    fn dot(weights: [u16; CHANNELS], state: [u16; CHANNELS]) -> u32 {
        (weights.into_iter().zip(state).map(|(w, x)| u64::from(w) * u64::from(x)).sum::<u64>() >> 16) as u32
    }

    pub fn segment(&self, state: [u16; CHANNELS]) -> Segment {
        Segment::new(
            self.transmission[Self::dot(self.extinction, state).min(256) as usize],
            self.source.map(|weights| Self::dot(weights, state)),
        )
    }

    pub fn bounded(&self, state: [u16; CHANNELS], error: u16) -> BoundedSegment {
        let low = self.segment(state.map(|v| v.saturating_sub(error)));
        let high = self.segment(state.map(|v| v.saturating_add(error)));
        BoundedSegment::new(
            Interval::new(high.transmittance, low.transmittance),
            std::array::from_fn(|c| Interval::new(low.source[c], high.source[c])),
        )
    }
}
