//! Conservative nonlinear exchange. Each face is evaluated once and its signed
//! transfer is applied to both cells. The four channels are independent here.
use crate::certificate::LossHistory;
use crate::volume::ConservedBrick;
use crate::{BRICK_CELLS, BRICK_VALUES, BrickKey, CHANNELS, Crisp, RenderAtlas};
use std::collections::{BTreeMap, BTreeSet};

const BINS: usize = 16;
const WIDTH: u32 = 4096;

/// A compact learned constitutive law: 16 Q8 slopes, each in [0, 1/2].
/// Integrating the slopes gives a monotone, continuous piecewise linear flux.
#[derive(Clone, Debug)]
pub struct FluxLaw {
    slopes: [u16; BINS],
    prefix: [u16; BINS],
}

impl FluxLaw {
    pub fn projected(mut slopes: [u16; BINS]) -> Self {
        slopes.iter_mut().for_each(|s| *s = (*s).min(128));
        let mut total = 0;
        let prefix = std::array::from_fn(|k| {
            let before = total;
            total += slopes[k] * 16;
            before
        });
        Self { slopes, prefix }
    }

    pub fn slopes(&self) -> &[u16; BINS] {
        &self.slopes
    }
    pub fn prefix(&self) -> &[u16; BINS] {
        &self.prefix
    }

    /// Box-constrained least squares on observed gradient/transfer pairs.
    /// Training is offline; runtime inference is a small integer lookup.
    pub fn fit(observations: &[(u16, u16)]) -> Self {
        let mut gram = [[0.0; BINS]; BINS];
        let mut rhs = [0.0; BINS];
        for &(d, q) in observations {
            let features: [f64; BINS] = std::array::from_fn(|k| {
                f64::from((i32::from(d) - k as i32 * WIDTH as i32).clamp(0, WIDTH as i32)) / 256.0
            });
            for i in 0..BINS {
                rhs[i] += features[i] * f64::from(q);
                for j in 0..BINS {
                    gram[i][j] += features[i] * features[j];
                }
            }
        }
        let mut slopes = [0.0; BINS];
        for _ in 0..2048 {
            for i in 0..BINS {
                if gram[i][i] == 0.0 {
                    continue;
                }
                let other: f64 = (0..BINS).filter(|&j| j != i).map(|j| gram[i][j] * slopes[j]).sum();
                slopes[i] = ((rhs[i] - other) / gram[i][i]).clamp(0.0, 128.0);
            }
        }
        Self::projected(slopes.map(|s| s.round() as u16))
    }

    #[inline]
    pub fn magnitude(&self, gradient: u16) -> u16 {
        let k = usize::from(gradient >> 12);
        let offset = u32::from(gradient & 4095);
        self.prefix[k] + ((offset * u32::from(self.slopes[k])) >> 8) as u16
    }

    #[inline]
    pub fn exchange(&self, a: u16, b: u16) -> (u16, u16) {
        let q = self.magnitude(a.abs_diff(b));
        if a >= b { (a - q, b + q) } else { (a + q, b - q) }
    }

    pub fn exchange_pairs(&self, pairs: &mut [u16]) {
        assert_eq!(pairs.len() % 2, 0);
        for pair in pairs.chunks_exact_mut(2) {
            (pair[0], pair[1]) = self.exchange(pair[0], pair[1]);
        }
    }

    #[cfg(feature = "praetor")]
    pub fn exchange_pairs_praetor(&self, pairs: &mut [u16]) {
        assert_eq!(pairs.len() % 2, 0);
        unsafe {
            prism_exchange_pairs(
                pairs.as_mut_ptr(),
                (pairs.len() / 2) as u64,
                self.slopes.as_ptr(),
                self.prefix.as_ptr(),
            )
        }
    }
}

#[cfg(feature = "praetor")]
unsafe extern "C" {
    fn prism_exchange_pairs(data: *mut u16, n: u64, slopes: *const u16, prefix: *const u16);
}

type Values = [u16; BRICK_VALUES];

/// Sparse page table with byte offsets into exact variable-length records.
#[derive(Default)]
pub struct CompactRenderAtlas {
    pub(crate) pages: Vec<u32>,
    pub(crate) records: Vec<u8>,
    pub(crate) offsets: Vec<u32>,
}

impl CompactRenderAtlas {
    pub fn bytes(&self) -> usize {
        self.pages.len() * 4 + self.records.len() + self.offsets.len() * 4
    }
}

/// Sparse closed-system transport. Six alternating matchings tile the global
/// lattice faces. An edge belongs to exactly one matching and no cell belongs
/// to two simultaneous exchanges. Compression preserves each channel total.
pub struct ConservativeField {
    bricks: BTreeMap<BrickKey, ConservedBrick>,
    tolerance: u16,
    bound: u16,
    support_preserving: bool,
    lossless_compact: bool,
    history: Option<LossHistory>,
}

impl ConservativeField {
    pub fn new(tolerance: u16) -> Self {
        Self {
            bricks: BTreeMap::new(),
            tolerance,
            bound: 0,
            support_preserving: false,
            lossless_compact: false,
            history: None,
        }
    }

    /// Enable spatial certificates from the start of a simulation.
    pub fn localized(tolerance: u16, support_preserving: bool) -> Self {
        Self { support_preserving, history: Some(LossHistory::default()), ..Self::new(tolerance) }
    }

    /// Lossless variable-width storage of the exact physical state.
    pub fn compact_exact() -> Self {
        Self { lossless_compact: true, ..Self::new(0) }
    }

    /// Restore a field from an exact brick snapshot. Zero bricks need no
    /// allocation. This starts a new zero-error reference epoch.
    pub fn from_exact_bricks(bricks: impl IntoIterator<Item = (BrickKey, Box<Values>)>, compact: bool) -> Self {
        let mut field = if compact { Self::compact_exact() } else { Self::new(0) };
        for (key, values) in bricks {
            assert!(key.0.iter().all(|v| (-125_000_000_000..=125_000_000_000).contains(v)));
            if values.iter().all(|&v| v == 0) {
                continue;
            }
            let brick = if compact {
                ConservedBrick::new_compact(values)
            } else {
                ConservedBrick::new(values, Crisp::lattice(8))
            };
            assert!(field.bricks.insert(key, brick).is_none(), "duplicate brick in exact snapshot");
        }
        field
    }

    pub fn certificate_bytes(&self) -> usize {
        self.history.as_ref().map_or(0, LossHistory::bytes)
    }

    /// A window certificate against the same event and operator sequence.
    /// Ordinary fields without a loss history return their global bound.
    pub fn error_window(&self, origin: [i64; 3], size: [usize; 3]) -> Vec<u16> {
        self.history.as_ref().map_or_else(
            || {
                vec![
                    self.bound;
                    size.into_iter().try_fold(1usize, |a, b| a.checked_mul(b)).expect("certificate window overflow")
                ]
            },
            |history| history.window(origin, size),
        )
    }

    pub fn bound(&self) -> u16 {
        self.bound
    }
    pub fn resident(&self) -> usize {
        self.bricks.len()
    }
    pub fn payload_bytes(&self) -> usize {
        self.bricks.values().map(ConservedBrick::bytes).sum()
    }
    pub fn totals(&self) -> [u64; CHANNELS] {
        let mut total = [0; CHANNELS];
        for brick in self.bricks.values() {
            for (sum, amount) in total.iter_mut().zip(brick.totals()) {
                *sum += amount;
            }
        }
        total
    }

    fn index(p: [i64; 3], channel: usize) -> usize {
        assert!(channel < CHANNELS);
        let [x, y, z] = p.map(|v| v.rem_euclid(8) as usize);
        ((z * 8 + y) * 8 + x) * CHANNELS + channel
    }

    pub fn sample(&self, p: [i64; 3], channel: usize) -> u16 {
        let i = Self::index(p, channel);
        self.bricks.get(&BrickKey::containing(p)).map_or(0, |brick| brick.read(i))
    }

    fn render_pages(&self, origin: [i64; 3], side: usize) -> impl Iterator<Item = (usize, &ConservedBrick)> {
        assert!(side > 0 && side % 8 == 0 && origin.iter().all(|v| v % 8 == 0));
        let n = side / 8;
        let base = BrickKey::containing(origin).0;
        self.bricks.iter().filter_map(move |(key, brick)| {
            let q: [i128; 3] = std::array::from_fn(|i| i128::from(key.0[i]) - i128::from(base[i]));
            if q.iter().any(|&v| v < 0 || v >= n as i128) {
                return None;
            }
            let [x, y, z] = q.map(|v| v as usize);
            Some(((z * n + y) * n + x, brick))
        })
    }

    pub fn render_atlas(&self, origin: [i64; 3], side: usize, atlas: &mut RenderAtlas) {
        let count = (side / 8).checked_pow(3).expect("render region too large");
        atlas.pages.resize(count, u32::MAX);
        atlas.pages.fill(u32::MAX);
        atlas.values.clear();
        for (page, brick) in self.render_pages(origin, side) {
            atlas.pages[page] = u32::try_from(atlas.values.len() / BRICK_VALUES).expect("atlas too large");
            let start = atlas.values.len();
            atlas.values.resize(start + BRICK_VALUES, 0);
            brick.copy_into(&mut atlas.values[start..]);
        }
    }

    pub fn compact_render_atlas(&self, origin: [i64; 3], side: usize, atlas: &mut CompactRenderAtlas) {
        let count = (side / 8).checked_pow(3).expect("render region too large");
        atlas.pages.resize(count, u32::MAX);
        atlas.pages.fill(u32::MAX);
        atlas.records.clear();
        atlas.offsets.clear();
        for (page, brick) in self.render_pages(origin, side) {
            let offset = u32::try_from(atlas.records.len()).expect("atlas too large");
            assert_ne!(offset, u32::MAX);
            atlas.pages[page] = offset;
            let slot = u32::try_from(atlas.offsets.len()).expect("atlas too large");
            atlas.offsets.push(offset);
            brick.append_render_record(&mut atlas.records);
            atlas.records[offset as usize + 4..offset as usize + 8].copy_from_slice(&slot.to_le_bytes());
        }
    }

    /// Returns the accepted quantity, explicitly accounting for saturation.
    pub fn deposit(&mut self, p: [i64; 3], channel: usize, amount: u16) -> u16 {
        assert!(p.iter().all(|v| (-1_000_000_000_000..=1_000_000_000_000).contains(v)));
        let key = BrickKey::containing(p);
        let i = Self::index(p, channel);
        let mut values = self.bricks.get(&key).map_or_else(|| Box::new([0; BRICK_VALUES]), ConservedBrick::decode);
        let previous = values[i];
        values[i] = previous.saturating_add(amount);
        let accepted = values[i] - previous;
        if accepted > 0 {
            self.bricks.insert(key, ConservedBrick::new(values, Crisp::lattice(8)));
        }
        accepted
    }

    pub fn step(&mut self, laws: &[FluxLaw; CHANNELS]) {
        let mut active: BTreeMap<_, _> = self.bricks.iter().map(|(&key, brick)| (key, brick.decode())).collect();
        for axis in 0..3 {
            for parity in 0..2 {
                matching(&mut active, axis, parity, laws);
            }
        }
        let allowance = self.tolerance.saturating_sub(self.bound);
        // Both the original tail and the restored tail lie in [0, Q-1].
        let crisp = Crisp::choose(u16::MAX, allowance);
        let mut loss = 0;
        let mut local_losses = Vec::new();
        self.bricks = active
            .into_iter()
            .map(|(key, values)| {
                if crisp.keep() == 8 {
                    let brick = if self.lossless_compact {
                        ConservedBrick::new_compact(values)
                    } else {
                        ConservedBrick::new(values, crisp)
                    };
                    return (key, brick);
                }
                let before = values.clone();
                let brick = if self.support_preserving {
                    ConservedBrick::new_supported(values, crisp)
                } else {
                    ConservedBrick::new(values, crisp)
                };
                let mut local_loss = 0;
                for (i, value) in before.iter().enumerate() {
                    local_loss = local_loss.max(value.abs_diff(brick.read(i)));
                }
                loss = loss.max(local_loss);
                if self.history.is_some() && local_loss > 0 {
                    local_losses.push((key, local_loss));
                }
                (key, brick)
            })
            .collect();
        self.bound += loss;
        if let Some(history) = &mut self.history {
            history.record(local_losses);
        }
    }
}

fn neighbor(mut key: BrickKey, axis: usize, offset: i64) -> BrickKey {
    key.0[axis] += offset;
    key
}

fn matching(active: &mut BTreeMap<BrickKey, Box<Values>>, axis: usize, parity: usize, laws: &[FluxLaw; CHANNELS]) {
    let stride = [1, 8, 64][axis];
    for values in active.values_mut() {
        for cell in 0..BRICK_CELLS {
            let coordinate = cell / stride % 8;
            if coordinate % 2 != parity || coordinate == 7 {
                continue;
            }
            for (channel, law) in laws.iter().enumerate() {
                let a = cell * CHANNELS + channel;
                let b = a + stride * CHANNELS;
                (values[a], values[b]) = law.exchange(values[a], values[b]);
            }
        }
    }
    if parity == 0 {
        return;
    }
    // Only materialize neighbors reachable across this matching. Faces of a
    // missing brick are zero, so pairs with two absent endpoints do no work.
    let mut edges = BTreeSet::new();
    for (&key, values) in active.iter() {
        for cell in 0..BRICK_CELLS {
            let coordinate = cell / stride % 8;
            if coordinate != 0 && coordinate != 7 {
                continue;
            }
            if values[cell * CHANNELS..(cell + 1) * CHANNELS].iter().all(|&v| v == 0) {
                continue;
            }
            edges.insert(if coordinate == 0 { neighbor(key, axis, -1) } else { key });
        }
    }
    for left in edges {
        let right = neighbor(left, axis, 1);
        let mut b = active.remove(&right).unwrap_or_else(|| Box::new([0; BRICK_VALUES]));
        let a = active.entry(left).or_insert_with(|| Box::new([0; BRICK_VALUES]));
        for cell in 0..BRICK_CELLS {
            if cell / stride % 8 != 7 {
                continue;
            }
            for (channel, law) in laws.iter().enumerate() {
                let ai = cell * CHANNELS + channel;
                let bi = (cell - 7 * stride) * CHANNELS + channel;
                (a[ai], b[bi]) = law.exchange(a[ai], b[bi]);
            }
        }
        active.insert(right, b);
    }
    active.retain(|_, values| values.iter().any(|&v| v != 0));
}
