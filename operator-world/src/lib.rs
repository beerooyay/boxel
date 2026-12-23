//! Experimental integer 3D transport. A voxel selects a material operator, while
//! bricks allocate only where the previous approximation can influence a cell.
//! The precision budget is relative to the full fixed-point lattice, not to a
//! continuous physical equation or the rendered image.

mod certificate;
mod compact;
pub mod flux;
mod layout;
pub mod learned;
#[cfg(all(feature = "metal-preview", target_os = "macos"))]
pub mod metal;
mod operator;
pub mod optics;
mod volume;

pub use layout::{Capsule, Layout, Raster, Vec3};
pub use operator::{AEROSOL, Bank, CHANNELS, Crisp, DENOMINATOR, HEAT, LIGHT, MOISTURE, Operator, ROW};
pub use volume::{BRICK_CELLS, BRICK_SIDE, BRICK_VALUES, BrickKey, Dense, RenderAtlas, Sparse, StepStats};
