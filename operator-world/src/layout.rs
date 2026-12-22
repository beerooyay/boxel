use crate::volume::{BRICK_CELLS, BRICK_SIDE, BrickKey};
use std::sync::atomic::{AtomicU64, Ordering};

pub(crate) const REGION_SIDE: i64 = 64;
pub(crate) type RegionKey = [i64; 3];
pub(crate) fn region_key(key: BrickKey) -> RegionKey {
    key.0.map(|v| v.div_euclid(REGION_SIDE / BRICK_SIDE as i64))
}
pub(crate) struct RegionPlan {
    indices: Vec<usize>,
}
impl RegionPlan {
    pub(crate) fn bytes(&self) -> usize {
        self.indices.len() * std::mem::size_of::<usize>()
    }
}

pub type Vec3 = [f64; 3];
fn sub(a: Vec3, b: Vec3) -> Vec3 {
    std::array::from_fn(|i| a[i] - b[i])
}
fn dot(a: Vec3, b: Vec3) -> f64 {
    (0..3).map(|i| a[i] * b[i]).sum()
}
fn midpoint(a: Vec3, b: Vec3) -> Vec3 {
    std::array::from_fn(|i| (a[i] + b[i]) * 0.5)
}
fn length(a: Vec3) -> f64 {
    dot(a, a).sqrt()
}
fn finite(p: Vec3) -> bool {
    p.iter().all(|x| x.is_finite() && x.abs() <= 1.0e12)
}

/// A vector-authored shape, with a constant-width segment (a point is a sphere).
/// Coordinates are in lattice cells. The operator field can be authored by
/// curves without storing a dense material map or discretized direction list.
#[derive(Clone, Debug)]
pub struct Capsule {
    start: Vec3,
    end: Vec3,
    radius: f64,
    material: u8,
}
impl Capsule {
    pub fn new(start: Vec3, end: Vec3, radius: f64, material: u8) -> Result<Self, &'static str> {
        if !finite(start) || !finite(end) || !radius.is_finite() || radius < 0.0 || radius > 1.0e12 {
            return Err("invalid capsule");
        }
        Ok(Self { start, end, radius, material })
    }
    pub fn material_id(&self) -> u8 {
        self.material
    }
    pub fn distance(&self, p: Vec3) -> f64 {
        let d = sub(self.end, self.start);
        let rel = sub(p, self.start);
        let l2 = dot(d, d);
        let t = if l2 > 0.0 { (dot(rel, d) / l2).clamp(0.0, 1.0) } else { 0.0 };
        length(std::array::from_fn(|i| rel[i] - t * d[i])) - self.radius
    }
}

#[derive(Clone, Debug)]
pub struct Layout {
    background: u8,
    shapes: Vec<Capsule>,
    revision: u64,
}
static REVISION: AtomicU64 = AtomicU64::new(1);
fn revision() -> u64 {
    REVISION.fetch_add(1, Ordering::Relaxed)
}
impl Layout {
    pub fn new(background: u8) -> Self {
        Self { background, shapes: Vec::new(), revision: revision() }
    }
    pub fn push(&mut self, shape: Capsule) {
        self.shapes.push(shape);
        self.revision = revision();
    }
    pub(crate) fn revision(&self) -> u64 {
        self.revision
    }
    pub fn shapes(&self) -> &[Capsule] {
        &self.shapes
    }
    pub fn valid_for(&self, bank_len: usize) -> bool {
        usize::from(self.background) < bank_len && self.shapes.iter().all(|s| usize::from(s.material) < bank_len)
    }
    /// Adaptive cubic Bézier subdivision with a requested geometric flatness
    /// in cell units. The resulting piecewise curved brush is explicit geometry.
    /// It does not consume a dense voxel volume or require a fixed angle palette.
    pub fn cubic(
        &mut self,
        points: [Vec3; 4],
        radius: f64,
        flatness: f64,
        material: u8,
    ) -> Result<usize, &'static str> {
        if !points.iter().copied().all(finite) || !flatness.is_finite() || flatness <= 0.0 {
            return Err("invalid cubic");
        }
        let mut pieces = Vec::new();
        let mut pending = vec![(points, 0)];
        while let Some((p, depth)) = pending.pop() {
            let chord = Capsule::new(p[0], p[3], 0.0, material)?;
            if chord.distance(p[1]).max(chord.distance(p[2])) <= flatness {
                pieces.push(Capsule::new(p[0], p[3], radius, material)?);
            } else {
                if depth >= 18 {
                    return Err("cubic subdivision limit");
                }
                let a = midpoint(p[0], p[1]);
                let b = midpoint(p[1], p[2]);
                let c = midpoint(p[2], p[3]);
                let d = midpoint(a, b);
                let e = midpoint(b, c);
                let m = midpoint(d, e);
                pending.push(([m, e, c, p[3]], depth + 1));
                pending.push(([p[0], a, d, m], depth + 1));
            }
        }
        let n = pieces.len();
        self.shapes.extend(pieces);
        self.revision = revision();
        Ok(n)
    }
    /// Last-painted shape wins. This order also applies across brick borders.
    pub fn material(&self, p: Vec3) -> u8 {
        self.shapes.iter().rev().find(|shape| shape.distance(p) <= 0.0).map_or(self.background, |s| s.material)
    }
    /// Coarse-to-fine material classification. A capsule SDF is 1-Lipschitz:
    /// the brick's center-to-corner radius bounds its variation. Only mixed
    /// bricks need the fine material samples. This is a geometry classifier,
    /// separate from the integer transport certificate. A guard handles f64
    /// boundary rounding within the supported coordinate range.
    pub fn raster(&self, key: BrickKey) -> Raster {
        let plan = self.plan(region_key(key));
        self.raster_in(key, &plan)
    }
    /// Coarse layout region: 8×8×8 detail bricks. Only vector primitives with
    /// a conservative bounding box intersecting this region are retained.
    pub(crate) fn plan(&self, key: RegionKey) -> RegionPlan {
        let lo = key.map(|v| v as f64 * REGION_SIDE as f64);
        let hi = lo.map(|v| v + (REGION_SIDE - 1) as f64);
        let indices = self
            .shapes
            .iter()
            .enumerate()
            .filter_map(|(i, s)| {
                let intersects = (0..3).all(|axis| {
                    let guard = 1e-7 * (1. + s.radius + s.start[axis].abs().max(s.end[axis].abs()));
                    s.start[axis].min(s.end[axis]) - s.radius - guard <= hi[axis]
                        && s.start[axis].max(s.end[axis]) + s.radius + guard >= lo[axis]
                });
                intersects.then_some(i)
            })
            .collect();
        RegionPlan { indices }
    }
    pub(crate) fn raster_in(&self, key: BrickKey, plan: &RegionPlan) -> Raster {
        if plan.indices.is_empty() {
            return Raster { ids: [self.background; BRICK_CELLS], refined: false };
        }
        let start = key.origin();
        let centre = start.map(|v| v as f64 + (BRICK_SIDE as f64 - 1.0) / 2.0);
        let radius = 3.0_f64.sqrt() * (BRICK_SIDE as f64 - 1.0) / 2.0;
        // At large coordinates avoid coarse decisions entirely; direct point
        // sampling remains the specified raster semantics.
        if centre.iter().any(|v| v.abs() > 1.0e8) {
            return self.fine(start, plan);
        }
        for &id in plan.indices.iter().rev() {
            let s = &self.shapes[id];
            let d = s.distance(centre);
            let guard =
                1e-7 * (1.0 + s.radius + s.start.iter().chain(s.end.iter()).map(|x| x.abs()).fold(0.0, f64::max));
            if d > radius + guard {
                continue;
            }
            if d < -radius - guard {
                return Raster { ids: [s.material; BRICK_CELLS], refined: false };
            }
            return self.fine(start, plan);
        }
        Raster { ids: [self.background; BRICK_CELLS], refined: false }
    }
    fn fine(&self, start: [i64; 3], plan: &RegionPlan) -> Raster {
        let mut ids = [self.background; BRICK_CELLS];
        for z in 0..BRICK_SIDE {
            for y in 0..BRICK_SIDE {
                for x in 0..BRICK_SIDE {
                    let p = [start[0] as f64 + x as f64, start[1] as f64 + y as f64, start[2] as f64 + z as f64];
                    ids[(z * BRICK_SIDE + y) * BRICK_SIDE + x] = plan
                        .indices
                        .iter()
                        .rev()
                        .map(|&i| &self.shapes[i])
                        .find(|s| s.distance(p) <= 0.0)
                        .map_or(self.background, |s| s.material);
                }
            }
        }
        Raster { ids, refined: true }
    }
}

pub struct Raster {
    pub ids: [u8; BRICK_CELLS],
    pub refined: bool,
}
