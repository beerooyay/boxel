use crate::compact::CompactBrick;
use crate::layout::{RegionKey, RegionPlan, region_key};
use crate::operator::{brick, cell, shave};
use crate::{Bank, CHANNELS, Crisp, DENOMINATOR, Layout, Raster};
use std::collections::{BTreeMap, BTreeSet};

pub const BRICK_SIDE: usize = 8;
pub const BRICK_CELLS: usize = 512;
pub const BRICK_VALUES: usize = BRICK_CELLS * CHANNELS;
pub(crate) const HALO_VALUES: usize = 10 * 10 * 10 * CHANNELS;
const MAX_SOURCE_COORD: i64 = 1_000_000_000_000;
fn check_source(p: [i64; 3], channel: usize) {
    assert!(channel < CHANNELS);
    assert!(
        p.iter().all(|v| (-MAX_SOURCE_COORD..=MAX_SOURCE_COORD).contains(v)),
        "source outside supported coordinate range"
    );
}
type Values = [u16; BRICK_VALUES];
const DIRECTIONS: [[i64; 3]; 6] = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct BrickKey(pub [i64; 3]);
impl BrickKey {
    pub fn containing(p: [i64; 3]) -> Self {
        Self(p.map(|v| v.div_euclid(8)))
    }
    pub fn origin(self) -> [i64; 3] {
        self.0.map(|v| v * 8)
    }
    fn neighbor(self, dir: usize) -> Self {
        Self(std::array::from_fn(|i| self.0[i] + DIRECTIONS[dir][i]))
    }
}
fn voxel(x: usize, y: usize, z: usize) -> usize {
    ((z * 8 + y) * 8 + x) * CHANNELS
}
fn halo(x: usize, y: usize, z: usize) -> usize {
    ((z * 10 + y) * 10 + x) * CHANNELS
}

/// Shaved bricks store the upper byte and only their retained lower bitplanes.
/// Full-keep bricks use a contiguous native u16 buffer.
enum Data {
    Full(Box<Values>),
    Packed { top: Box<[u8; BRICK_VALUES]>, tail: Vec<u8> },
}
struct Brick {
    crisp: Crisp,
    data: Data,
    faces: u8,
}
impl Brick {
    fn new(values: Box<Values>, crisp: Crisp, pack: bool) -> Self {
        let mut faces = 0;
        for dir in 0..6 {
            let axis = dir / 2;
            let side = if dir % 2 == 0 { 0 } else { 7 };
            'face: for u in 0..8 {
                for v in 0..8 {
                    let i = match axis {
                        0 => voxel(side, u, v),
                        1 => voxel(u, side, v),
                        _ => voxel(u, v, side),
                    };
                    if values[i..i + 4].iter().any(|&v| v != 0) {
                        faces |= 1 << dir;
                        break 'face;
                    }
                }
            }
        }
        let k = usize::from(crisp.keep());
        let packed = pack && k < 8;
        let crisp = crisp.with_packing(packed);
        let data = if !packed {
            Data::Full(values)
        } else {
            let mut top = Box::new([0; BRICK_VALUES]);
            let mut tail = vec![0; BRICK_VALUES * k / 8];
            for (i, &v) in values.iter().enumerate() {
                top[i] = (v >> 8) as u8;
                if k == 0 {
                    continue;
                }
                let value = (v & 255) >> (8 - k);
                let bit = i * k;
                let byte = bit / 8;
                let shift = bit % 8;
                tail[byte] |= (value << shift) as u8;
                if shift + k > 8 {
                    tail[byte + 1] |= (value >> (8 - shift)) as u8;
                }
            }
            Data::Packed { top, tail }
        };
        Self { crisp, data, faces }
    }
    fn read(&self, i: usize) -> u16 {
        match &self.data {
            Data::Full(v) => v[i],
            Data::Packed { top, tail } => {
                let k = usize::from(self.crisp.keep());
                let high = u16::from(top[i]) << 8;
                if k == 0 {
                    return high;
                }
                let b = i * k;
                let byte = b / 8;
                let shift = b % 8;
                let mut bits = u16::from(tail[byte]);
                if shift + k > 8 {
                    bits |= u16::from(tail[byte + 1]) << 8;
                }
                high | (((bits >> shift) & ((1 << k) - 1)) << (8 - k))
            }
        }
    }
    fn copy(&self, src: usize, out: &mut [u16]) {
        if let Data::Full(v) = &self.data {
            out.copy_from_slice(&v[src..src + out.len()]);
        } else {
            for (i, x) in out.iter_mut().enumerate() {
                *x = self.read(src + i);
            }
        }
    }
    fn bytes(&self) -> usize {
        match &self.data {
            Data::Full(v) => v.len() * 2,
            Data::Packed { top, tail } => top.len() + tail.len(),
        }
    }
}

/// Conservative bitplane storage. The discarded low-bit mass is retained in
/// four integer ledgers and deterministically redistributed within the brick.
pub(crate) struct ConservedBrick {
    encoding: ConservedEncoding,
    residual: [u32; CHANNELS],
    support: Option<Box<ResidualSupport>>,
}

enum ConservedEncoding {
    Planes(Brick),
    Exact(Box<CompactBrick>),
}

/// A nonzero-tail mask for each channel. Redistributing only over those
/// cells conserves the ledger and exactly preserves the support on decode.
struct ResidualSupport {
    mask: [[u64; BRICK_CELLS / 64]; CHANNELS],
    share: [u16; CHANNELS],
    extra: [u16; CHANNELS],
}

impl ResidualSupport {
    fn tail(&self, i: usize) -> u16 {
        let channel = i % CHANNELS;
        let cell = i / CHANNELS;
        let word = cell / 64;
        let bit = 1u64 << (cell % 64);
        let mask = &self.mask[channel];
        if mask[word] & bit == 0 {
            return 0;
        }
        let rank =
            mask[..word].iter().map(|word| word.count_ones()).sum::<u32>() + (mask[word] & (bit - 1)).count_ones();
        self.share[channel] + u16::from(rank < u32::from(self.extra[channel]))
    }
}
impl ConservedBrick {
    pub(crate) fn new(mut values: Box<Values>, crisp: Crisp) -> Self {
        let mut residual = [0; CHANNELS];
        if crisp.keep() < 8 {
            for (i, &value) in values.iter().enumerate() {
                residual[i % CHANNELS] += u32::from(value & !crisp.mask());
            }
            shave(&mut values, crisp.mask());
        }
        Self { encoding: ConservedEncoding::Planes(Brick::new(values, crisp, true)), residual, support: None }
    }
    pub(crate) fn new_supported(mut values: Box<Values>, crisp: Crisp) -> Self {
        let saving = BRICK_VALUES * (8 - usize::from(crisp.keep())) / 8;
        if saving <= std::mem::size_of::<ResidualSupport>() {
            return Self::new(values, Crisp::lattice(8));
        }
        let mut residual = [0u32; CHANNELS];
        let mut count = [0u32; CHANNELS];
        let mut mask = [[0u64; BRICK_CELLS / 64]; CHANNELS];
        for (i, &value) in values.iter().enumerate() {
            let tail = value & !crisp.mask();
            if tail != 0 {
                let channel = i % CHANNELS;
                let cell = i / CHANNELS;
                residual[channel] += u32::from(tail);
                count[channel] += 1;
                mask[channel][cell / 64] |= 1u64 << (cell % 64);
            }
        }
        let support = if residual.iter().all(|&r| r == 0) {
            None
        } else {
            Some(Box::new(ResidualSupport {
                mask,
                share: std::array::from_fn(|c| (residual[c] / count[c].max(1)) as u16),
                extra: std::array::from_fn(|c| (residual[c] % count[c].max(1)) as u16),
            }))
        };
        shave(&mut values, crisp.mask());
        Self { encoding: ConservedEncoding::Planes(Brick::new(values, crisp, true)), residual, support }
    }
    pub(crate) fn new_compact(values: Box<Values>) -> Self {
        if let Some(compact) = CompactBrick::encode(&values) {
            Self { encoding: ConservedEncoding::Exact(Box::new(compact)), residual: [0; CHANNELS], support: None }
        } else {
            Self::new(values, Crisp::lattice(8))
        }
    }
    fn retained(&self, i: usize) -> u16 {
        match &self.encoding {
            ConservedEncoding::Planes(brick) => brick.read(i),
            ConservedEncoding::Exact(brick) => brick.read(i),
        }
    }
    pub(crate) fn read(&self, i: usize) -> u16 {
        if let Some(support) = &self.support {
            return self.retained(i) + support.tail(i);
        }
        let residual = self.residual[i % CHANNELS];
        let share = residual / BRICK_CELLS as u32;
        let extra = u32::from((i / CHANNELS) < (residual % BRICK_CELLS as u32) as usize);
        self.retained(i) + (share + extra) as u16
    }
    pub(crate) fn decode(&self) -> Box<Values> {
        if let ConservedEncoding::Exact(compact) = &self.encoding {
            compact.decode()
        } else if self.residual == [0; CHANNELS] {
            let ConservedEncoding::Planes(brick) = &self.encoding else { unreachable!() };
            let mut values = Box::new([0; BRICK_VALUES]);
            brick.copy(0, values.as_mut());
            values
        } else if let Some(support) = &self.support {
            let mut rank = [0u16; CHANNELS];
            Box::new(std::array::from_fn(|i| {
                let c = i % CHANNELS;
                let cell = i / CHANNELS;
                let value = self.retained(i);
                if support.mask[c][cell / 64] & (1u64 << (cell % 64)) == 0 {
                    return value;
                }
                let tail = support.share[c] + u16::from(rank[c] < support.extra[c]);
                rank[c] += 1;
                value + tail
            }))
        } else {
            Box::new(std::array::from_fn(|i| self.read(i)))
        }
    }
    pub(crate) fn totals(&self) -> [u64; CHANNELS] {
        let mut totals = self.residual.map(u64::from);
        for i in 0..BRICK_VALUES {
            totals[i % CHANNELS] += u64::from(self.retained(i));
        }
        totals
    }
    pub(crate) fn copy_into(&self, out: &mut [u16]) {
        assert_eq!(out.len(), BRICK_VALUES);
        if let ConservedEncoding::Planes(brick) = &self.encoding {
            if self.residual == [0; CHANNELS] {
                brick.copy(0, out);
                return;
            }
        }
        out.copy_from_slice(self.decode().as_ref());
    }
    pub(crate) fn bytes(&self) -> usize {
        let payload = match &self.encoding {
            ConservedEncoding::Planes(brick) => brick.bytes(),
            ConservedEncoding::Exact(brick) => brick.bytes(),
        };
        payload
            + std::mem::size_of_val(&self.residual)
            + self.support.as_ref().map_or(0, |_| std::mem::size_of::<ResidualSupport>())
    }

    pub(crate) fn append_render_record(&self, bytes: &mut Vec<u8>) {
        // Byte offsets are 8-aligned, and raw fallback records have an
        // 8-byte header so the GPU can use aligned ushort4 loads.
        match &self.encoding {
            ConservedEncoding::Exact(compact) => {
                bytes.extend_from_slice(&[1, 0, 0, 0, 0, 0, 0, 0]);
                compact.append(bytes);
            }
            ConservedEncoding::Planes(_) => {
                bytes.extend_from_slice(&[0; 8]);
                for value in self.decode().iter() {
                    bytes.extend_from_slice(&value.to_le_bytes());
                }
            }
        }
        bytes.resize(bytes.len().next_multiple_of(8), 0);
    }
}

#[derive(Default, Clone, Copy, Debug)]
pub struct StepStats {
    pub candidates: usize,
    pub resident: usize,
    pub refined: usize,
    pub classified: usize,
    pub dropped: usize,
    pub shaved: usize,
    pub payload_bytes: usize,
    pub full_payload_bytes: usize,
    pub layout_cache_bytes: usize,
    pub layout_regions: usize,
    pub inherited: u16,
    pub discarded: u16,
    pub bound: u16,
}

/// Certified approximation to the dense fixed-point lattice. Deposits and
/// changes of the external operator map must be identical in both executions.
/// A bound is carried through every step, including omissions and bit shaving.
enum CachedMaterial {
    Uniform(u8),
    Refined(Box<[u8; BRICK_CELLS]>),
}
impl CachedMaterial {
    fn new(raster: Raster) -> Self {
        if raster.refined { Self::Refined(Box::new(raster.ids)) } else { Self::Uniform(raster.ids[0]) }
    }
    fn ids(&self) -> [u8; BRICK_CELLS] {
        match self {
            Self::Uniform(id) => [*id; BRICK_CELLS],
            Self::Refined(ids) => **ids,
        }
    }
    fn bytes(&self) -> usize {
        match self {
            Self::Uniform(_) => 1,
            Self::Refined(_) => BRICK_CELLS,
        }
    }
}
/// A finite, brick-aligned render window over the sparse world. Only resident
/// bricks are decoded into the atlas; absent pages contain `u32::MAX`.
#[derive(Default)]
pub struct RenderAtlas {
    pub pages: Vec<u32>,
    pub values: Vec<u16>,
}
impl RenderAtlas {
    pub fn bytes(&self) -> usize {
        self.pages.len() * 4 + self.values.len() * 2
    }
}

pub struct Sparse {
    bricks: BTreeMap<BrickKey, Brick>,
    tolerance: u16,
    bound: u16,
    adaptive: bool,
    pack: bool,
    layout_revision: u64,
    material_cache: BTreeMap<BrickKey, CachedMaterial>,
    regions: BTreeMap<RegionKey, RegionPlan>,
}
impl Sparse {
    pub fn new(tolerance: u16) -> Self {
        Self {
            bricks: BTreeMap::new(),
            tolerance,
            bound: 0,
            adaptive: true,
            pack: true,
            layout_revision: 0,
            material_cache: BTreeMap::new(),
            regions: BTreeMap::new(),
        }
    }
    pub fn exact() -> Self {
        Self {
            bricks: BTreeMap::new(),
            tolerance: 0,
            bound: 0,
            adaptive: false,
            pack: false,
            layout_revision: 0,
            material_cache: BTreeMap::new(),
            regions: BTreeMap::new(),
        }
    }
    /// Select the physical storage format of subsequent bricks. Shaving and
    /// the numerical error budget are independent from this runtime choice.
    pub fn set_packing(&mut self, pack: bool) {
        self.pack = pack;
    }
    pub fn bound(&self) -> u16 {
        self.bound
    }
    pub fn resident(&self) -> usize {
        self.bricks.len()
    }
    pub fn payload_bytes(&self) -> usize {
        self.bricks.values().map(Brick::bytes).sum()
    }
    pub fn sample(&self, p: [i64; 3], channel: usize) -> u16 {
        assert!(channel < 4);
        let key = BrickKey::containing(p);
        let [x, y, z] = p.map(|v| v.rem_euclid(8) as usize);
        self.bricks.get(&key).map_or(0, |b| b.read(voxel(x, y, z) + channel))
    }
    /// Stage the active bricks intersecting a finite render region. Reuses host
    /// allocation across frames. External state outside this window is intact.
    pub fn render_atlas(&self, origin: [i64; 3], side: usize, atlas: &mut RenderAtlas) {
        assert!(side > 0 && side % 8 == 0 && origin.iter().all(|v| v % 8 == 0));
        let n = side / 8;
        let count = n.checked_pow(3).expect("render region too large");
        assert!(count < u32::MAX as usize);
        atlas.pages.resize(count, u32::MAX);
        atlas.pages.fill(u32::MAX);
        atlas.values.clear();
        let base = BrickKey::containing(origin).0;
        for (&key, b) in &self.bricks {
            let q = std::array::from_fn::<_, 3, _>(|i| i128::from(key.0[i]) - i128::from(base[i]));
            if q.iter().any(|&v| v < 0 || v >= n as i128) {
                continue;
            }
            let [x, y, z] = q.map(|v| v as usize);
            let slot = atlas.values.len() / BRICK_VALUES;
            atlas.pages[(z * n + y) * n + x] = slot as u32;
            let start = atlas.values.len();
            atlas.values.resize(start + BRICK_VALUES, 0);
            b.copy(0, &mut atlas.values[start..]);
        }
    }
    /// Saturating deposits are nonexpansive, so they do not invalidate the bound.
    pub fn deposit(&mut self, p: [i64; 3], channel: usize, amount: u16) {
        check_source(p, channel);
        if amount == 0 {
            return;
        }
        let key = BrickKey::containing(p);
        let [x, y, z] = p.map(|v| v.rem_euclid(8) as usize);
        let mut values = Box::new([0; BRICK_VALUES]);
        if let Some(b) = self.bricks.get(&key) {
            b.copy(0, values.as_mut());
        }
        let v = &mut values[voxel(x, y, z) + channel];
        *v = v.saturating_add(amount);
        self.bricks.insert(key, Brick::new(values, Crisp::lattice(8), self.pack));
    }
    /// Apply an ordered batch, decoding and rebuilding each touched brick once.
    /// It has the same saturating semantics as repeated deposits.
    pub fn deposit_many(&mut self, events: impl IntoIterator<Item = ([i64; 3], usize, u16)>) {
        let mut changed: BTreeMap<BrickKey, Box<Values>> = BTreeMap::new();
        for (p, channel, amount) in events {
            check_source(p, channel);
            if amount == 0 {
                continue;
            }
            let key = BrickKey::containing(p);
            let [x, y, z] = p.map(|v| v.rem_euclid(8) as usize);
            let values = changed.entry(key).or_insert_with(|| {
                let mut values = Box::new([0; BRICK_VALUES]);
                if let Some(b) = self.bricks.get(&key) {
                    b.copy(0, values.as_mut());
                }
                values
            });
            let v = &mut values[voxel(x, y, z) + channel];
            *v = v.saturating_add(amount);
        }
        for (key, values) in changed {
            self.bricks.insert(key, Brick::new(values, Crisp::lattice(8), self.pack));
        }
    }
    // A one-cell stencil cannot leap over a zero brick face. Every other
    // destination is identically zero when stepping the current approximation.
    fn candidates(&self) -> BTreeSet<BrickKey> {
        let mut set = BTreeSet::new();
        for (&key, b) in &self.bricks {
            set.insert(key);
            for dir in 0..6 {
                if b.faces & (1 << dir) != 0 {
                    set.insert(key.neighbor(dir));
                }
            }
        }
        set
    }
    fn gather(&self, key: BrickKey) -> [u16; HALO_VALUES] {
        let mut padded = [0; HALO_VALUES];
        if let Some(b) = self.bricks.get(&key) {
            for z in 0..8 {
                for y in 0..8 {
                    let h = halo(1, y + 1, z + 1);
                    b.copy(voxel(0, y, z), &mut padded[h..h + 32]);
                }
            }
        }
        for dir in 0..6 {
            let Some(b) = self.bricks.get(&key.neighbor(dir)) else {
                continue;
            };
            let axis = dir / 2;
            let positive = dir % 2 == 1;
            let source = if positive { 0 } else { 7 };
            let target = if positive { 9 } else { 0 };
            for u in 0..8 {
                for v in 0..8 {
                    let (s, t) = match axis {
                        0 => (voxel(source, u, v), halo(target, u + 1, v + 1)),
                        1 => (voxel(u, source, v), halo(u + 1, target, v + 1)),
                        _ => (voxel(u, v, source), halo(u + 1, v + 1, target)),
                    };
                    b.copy(s, &mut padded[t..t + 4]);
                }
            }
        }
        padded
    }
    pub fn step(&mut self, layout: &Layout, bank: &Bank) -> Result<StepStats, &'static str> {
        self.step_with_precision(layout, bank, |_| u16::MAX)
    }
    /// A view/importance policy may reserve more precision per brick. The
    /// policy can only reduce the allowed local loss, preserving the global
    /// invariant. Previously discarded evidence is not restored by this call.
    pub fn step_with_precision(
        &mut self,
        layout: &Layout,
        bank: &Bank,
        mut local_cap: impl FnMut(BrickKey) -> u16,
    ) -> Result<StepStats, &'static str> {
        if !layout.valid_for(bank.len()) {
            return Err("layout references missing operator");
        }
        let inherited = (u32::from(self.bound) * u32::from(bank.gain())).div_ceil(DENOMINATOR) as u16;
        let allowance = self.tolerance - inherited;
        let keys = self.candidates();
        let mut next = BTreeMap::new();
        if self.layout_revision != layout.revision() {
            self.material_cache.clear();
            self.regions.clear();
            self.layout_revision = layout.revision();
        }
        self.material_cache.retain(|key, _| keys.contains(key));
        let regions: BTreeSet<_> = keys.iter().copied().map(region_key).collect();
        self.regions.retain(|key, _| regions.contains(key));
        let mut stats = StepStats { candidates: keys.len(), inherited, ..StepStats::default() };
        for key in keys {
            let allowance = allowance.min(local_cap(key));
            let material = self
                .material_cache
                .entry(key)
                .or_insert_with(|| {
                    let region = region_key(key);
                    let plan = self.regions.entry(region).or_insert_with(|| layout.plan(region));
                    let raster = layout.raster_in(key, plan);
                    stats.classified += 1;
                    stats.refined += usize::from(raster.refined);
                    CachedMaterial::new(raster)
                })
                .ids();
            let input = self.gather(key);
            let mut output = Box::new([0; BRICK_VALUES]);
            brick(&input, &material, bank, &mut output);
            let (peak, union) = output.iter().fold((0, 0), |(p, u), &v| (p.max(v), u | v));
            if peak <= allowance {
                stats.discarded = stats.discarded.max(peak);
                stats.dropped += 1;
                continue;
            }
            let crisp = if self.adaptive { Crisp::choose(union, allowance) } else { Crisp::lattice(8) };
            stats.discarded = stats.discarded.max(union & !crisp.mask());
            if crisp.keep() < 8 {
                shave(&mut output, crisp.mask());
                stats.shaved += 1;
            }
            next.insert(key, Brick::new(output, crisp, self.pack));
        }
        self.bound = inherited + stats.discarded;
        self.bricks = next;
        stats.bound = self.bound;
        stats.resident = self.bricks.len();
        stats.payload_bytes = self.payload_bytes();
        stats.full_payload_bytes = stats.resident * BRICK_VALUES * 2;
        stats.layout_cache_bytes = self.material_cache.values().map(CachedMaterial::bytes).sum::<usize>()
            + self.regions.values().map(RegionPlan::bytes).sum::<usize>();
        stats.layout_regions = self.regions.len();
        Ok(stats)
    }
}

/// Dense fixed-point reference over a finite cube with zero exterior. The
/// benchmark keeps the event cone within this domain when checking parity.
pub struct Dense {
    origin: [i64; 3],
    side: usize,
    now: Vec<u16>,
    next: Vec<u16>,
    material: Vec<u8>,
    max_material: u8,
}
impl Dense {
    pub fn new(origin: [i64; 3], side: usize) -> Self {
        assert!(side > 0);
        let size = (side + 2).checked_pow(3).and_then(|v| v.checked_mul(4)).expect("dense volume too large");
        Self { origin, side, now: vec![0; size], next: vec![0; size], material: vec![0; side.pow(3)], max_material: 0 }
    }
    /// Interleaved u16 samples with one zero-padded cell around every face.
    pub fn padded_samples(&self) -> &[u16] {
        &self.now
    }
    /// Immutable material IDs in interior z/y/x order.
    pub fn material_ids(&self) -> &[u8] {
        &self.material
    }
    pub fn payload_bytes(&self) -> usize {
        self.now.len() * 2
    }
    fn index(&self, p: [i64; 3]) -> Option<usize> {
        let [x, y, z] = std::array::from_fn::<_, 3, _>(|i| i128::from(p[i]) - i128::from(self.origin[i]));
        let n = self.side as i128;
        if [x, y, z].iter().any(|&v| v < 0 || v >= n) {
            return None;
        }
        let w = self.side + 2;
        Some((((z as usize + 1) * w + y as usize + 1) * w + x as usize + 1) * 4)
    }
    pub fn deposit(&mut self, p: [i64; 3], channel: usize, amount: u16) {
        assert!(channel < 4);
        if let Some(i) = self.index(p) {
            self.now[i + channel] = self.now[i + channel].saturating_add(amount);
        }
    }
    pub fn sample(&self, p: [i64; 3], channel: usize) -> u16 {
        assert!(channel < 4);
        self.index(p).map_or(0, |i| self.now[i + channel])
    }
    pub fn set_layout(&mut self, layout: &Layout, bank: &Bank) -> Result<(), &'static str> {
        if !layout.valid_for(bank.len()) {
            return Err("layout references missing operator");
        }
        let n = self.side;
        for z in 0..n {
            for y in 0..n {
                for x in 0..n {
                    self.material[(z * n + y) * n + x] = layout.material([
                        self.origin[0] as f64 + x as f64,
                        self.origin[1] as f64 + y as f64,
                        self.origin[2] as f64 + z as f64,
                    ]);
                }
            }
        }
        self.max_material = self.material.iter().copied().max().unwrap();
        Ok(())
    }
    pub fn step(&mut self, bank: &Bank) -> Result<(), &'static str> {
        if usize::from(self.max_material) >= bank.len() {
            return Err("layout references missing operator");
        }
        let n = self.side;
        let w = n + 2;
        let sy = w * 4;
        let sz = w * w * 4;
        for z in 0..n {
            for y in 0..n {
                for x in 0..n {
                    let p = ((z + 1) * w * w + (y + 1) * w + x + 1) * 4;
                    let v = (z * n + y) * n + x;
                    cell(&self.now, p, 4, sy, sz, self.material[v], bank, &mut self.next[p..p + 4]);
                }
            }
        }
        std::mem::swap(&mut self.now, &mut self.next);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn support_codec_preserves_zeros_totals_and_tail_bounds() {
        for seed in 0..16usize {
            let original: Values =
                std::array::from_fn(
                    |i| {
                        if (i + seed) % (seed + 2) == 0 { ((i * 31337 + seed) & 65535) as u16 } else { 0 }
                    },
                );
            let mut totals = [0u64; CHANNELS];
            for (i, &value) in original.iter().enumerate() {
                totals[i % CHANNELS] += u64::from(value);
            }
            for keep in 0..=8 {
                let crisp = Crisp::lattice(keep);
                let brick = ConservedBrick::new_supported(Box::new(original), crisp);
                let decoded = brick.decode();
                assert_eq!(brick.totals(), totals);
                assert!(brick.bytes() <= BRICK_VALUES * 2 + 16);
                for (i, (&decoded, &original)) in decoded.iter().zip(&original).enumerate() {
                    assert_eq!(decoded, brick.read(i));
                    assert_eq!(decoded == 0, original == 0);
                    assert!(decoded.abs_diff(original) <= !crisp.mask());
                }
            }
        }
    }

    #[test]
    fn packed_precision_roundtrips_all_lanes() {
        let original: Values = std::array::from_fn(|i| ((i as u32 * 31337 + 6123) & 65535) as u16);
        for k in 0..=8 {
            let crisp = Crisp::lattice(k);
            let masked = original.map(|v| v & crisp.mask());
            let b = Brick::new(Box::new(masked), crisp, true);
            let mut read = [0; BRICK_VALUES];
            b.copy(0, &mut read);
            assert_eq!(read, masked);
            assert_eq!(b.bytes(), BRICK_VALUES * (8 + k as usize) / 8);
        }
    }
}
