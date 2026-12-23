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

/// A segment for a single bounded sensor. The bound on the *unread* suffix
/// is part of the type. The more general RGB Segment can hold HDR values.
#[derive(Clone, Copy, Debug)]
pub struct SensorSegment {
    transmission: u32,
    source: u16,
}

impl Segment {
    /// Select one normalized channel. Reject out-of-range HDR coefficients.
    pub fn sensor(self, channel: usize) -> Option<SensorSegment> {
        Some(SensorSegment::new(self.transmittance, u16::try_from(*self.source.get(channel)?).ok()?))
    }
}

impl SensorSegment {
    pub fn new(transmission: u32, source: u16) -> Self {
        assert!(transmission <= Q);
        Self { transmission, source }
    }

    pub fn over(self, behind: u16) -> u16 {
        mix(self.transmission, u32::from(self.source), u32::from(behind)) as u16
    }

    /// Smallest behind value sufficient for an inclusive test. 0 means
    /// always true and Q impossible. The ambiguous branch implies t > 0.
    pub fn required(self, cutoff: u16) -> u32 {
        let t = self.transmission;
        let rhs = Q * u32::from(cutoff);
        let c = (Q - t) * u32::from(self.source);
        if rhs <= c {
            0
        } else if rhs > c + t * (Q - 1) {
            Q
        } else {
            1 + (rhs - c - 1) / t
        }
    }
}

/// Decide whether one final sensor value reaches the threshold. Samples
/// arrive nearest first, opposite to the order of arithmetic in 'over'.
/// Returns the decision and number of segments read. Only for a bounded
/// one-channel path with sources and transmissions independent of 'behind'.
pub fn reaches(
    nearest_first: impl IntoIterator<Item = SensorSegment>,
    background: u16,
    mut cutoff: u16,
) -> (bool, usize) {
    let mut reads = 0;
    if cutoff == 0 {
        return (true, reads);
    }
    for sample in nearest_first {
        reads += 1;
        match sample.required(cutoff) {
            0 => return (true, reads),
            Q => return (false, reads),
            k => cutoff = k as u16,
        }
    }
    (background >= cutoff, reads)
}

#[cfg(test)]
mod threshold_tests {
    use super::*;

    #[test]
    fn exact_boundary_and_adjacent_values() {
        for t in [0, 1, 7, 32767, 32768, 65535, Q] {
            for s in [0, 1, 20000, 65534, 65535] {
                let seg = SensorSegment::new(t, s);
                for x in 0..=u16::MAX {
                    let y = seg.over(x);
                    assert!(u32::from(x) >= seg.required(y));
                    if y < u16::MAX {
                        assert!(u32::from(x) < seg.required(y + 1));
                    }
                }
            }
        }
    }

    #[test]
    fn attenuation_does_not_imply_forgetting_on_integer_lattice() {
        // For every 0 < t < Q, both source and source-1 are fixed points.
        for t in 1..Q {
            let step = SensorSegment::new(t, 45875);
            assert_eq!(step.over(45874), 45874);
            assert_eq!(step.over(45875), 45875);
            assert_eq!(step.required(45875), 45875);
        }
    }

    #[test]
    fn compositing_consistent_with_rgb_including_ties() {
        let mut seed = 17u32;
        let mut rand = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            seed >> 16
        };
        for n in 0..1000 {
            let ray: Vec<_> = (0..n % 97).map(|_| Segment::new(rand(), [rand(), rand(), rand()])).collect();
            let bg = [rand(), rand(), rand()];
            let y = ray.iter().rev().fold(bg, |r, s| s.over(r));
            for c in 0..3 {
                for k in [0, y[c], (y[c] + 1).min(65535), rand()] {
                    let (hit, work) = reaches(ray.iter().map(|s| s.sensor(c).unwrap()), bg[c] as u16, k as u16);
                    assert_eq!(hit, y[c] >= k);
                    assert!(work <= ray.len());
                }
            }
        }
        assert!(Segment::new(Q, [Q; 3]).sensor(0).is_none());
        let opaque = SensorSegment::new(0, 100);
        assert_eq!(reaches(std::iter::repeat(opaque), 0, 100), (true, 1));
        assert_eq!(reaches([opaque], 0, 101), (false, 1));
    }
}
