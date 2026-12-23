//! Host-side Metal bridge for the animated operator-world research renderer.
//! The reference GPU simulation stores its complete state on device between
//! frames. The sparse path stages only the current render-window brick atlas.
use crate::{Bank, Dense, RenderAtlas, flux::CompactRenderAtlas};
use std::{ffi::c_void, ptr::NonNull};

#[repr(C)]
#[derive(Clone, Copy)]
pub struct SceneParams {
    pub side: u32,
    pub width: u32,
    pub height: u32,
    pub mode: u32,
    pub time: f32,
    pub angle: f32,
    pub step: f32,
    pub unused: f32,
}
#[repr(C)]
#[derive(Default, Clone, Copy, Debug)]
pub struct MetalMetrics {
    pub transfer_ms: f64,
    pub encode_ms: f64,
    pub simulation_ms: f64,
    pub render_ms: f64,
    pub read_ms: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
pub struct GpuDeposit {
    pub index: u32,
    pad: [u32; 3],
    pub amount: [u32; 4],
}
impl GpuDeposit {
    pub fn new(index: u32, amount: [u32; 4]) -> Self {
        Self { index, pad: [0; 3], amount }
    }
}
unsafe extern "C" {
    fn boxel_metal_create(
        src: *const u8,
        len: usize,
        side: u32,
        width: u32,
        height: u32,
        material: *const u8,
        material_len: usize,
        weights: *const u16,
        weight_len: usize,
    ) -> *mut c_void;
    fn boxel_metal_destroy(ctx: *mut c_void);
    fn boxel_metal_reset(ctx: *mut c_void);
    fn boxel_metal_buffers(ctx: *mut c_void) -> usize;
    fn boxel_metal_frame(
        ctx: *mut c_void,
        mode: u32,
        samples: *const u8,
        sample_count: usize,
        pages: *const u32,
        page_count: usize,
        offsets: *const u32,
        offset_count: usize,
        events: *const GpuDeposit,
        event_count: usize,
        params: *const SceneParams,
        rgba: *mut u8,
        metrics: *mut MetalMetrics,
    ) -> i32;
    fn boxel_metal_read_state(ctx: *mut c_void, out: *mut u16, count: usize) -> i32;
}
pub struct Renderer {
    ctx: NonNull<c_void>,
    side: usize,
    width: usize,
    height: usize,
}
impl Renderer {
    pub fn new(side: usize, width: usize, height: usize, dense: &Dense, bank: &Bank) -> Result<Self, String> {
        if side == 0 || side % 8 != 0 || width == 0 || height == 0 || side > 512 || width > 16384 || height > 16384 {
            return Err("unsupported render volume or viewport".into());
        }
        let shader = include_str!("../metal/scene.metal");
        let materials = dense.material_ids();
        let weights = bank.coefficients();
        if materials.len() != side.pow(3) || materials.iter().any(|&id| id as usize >= bank.len()) {
            return Err("material layout does not match render domain".into());
        }
        let ctx = unsafe {
            boxel_metal_create(
                shader.as_ptr(),
                shader.len(),
                side as u32,
                width as u32,
                height as u32,
                materials.as_ptr(),
                materials.len(),
                weights.as_ptr(),
                weights.len(),
            )
        };
        Ok(Self { ctx: NonNull::new(ctx).ok_or("Metal initialization failed")?, side, width, height })
    }
    /// Sparse-only renderer initializes no dense GPU state or dense material map.
    pub fn new_sparse(side: usize, width: usize, height: usize) -> Result<Self, String> {
        if side == 0 || side % 8 != 0 || width == 0 || height == 0 || side > 512 || width > 16384 || height > 16384 {
            return Err("unsupported render region or viewport".into());
        }
        let shader = include_str!("../metal/scene.metal");
        let ctx = unsafe {
            boxel_metal_create(
                shader.as_ptr(),
                shader.len(),
                side as u32,
                width as u32,
                height as u32,
                std::ptr::null(),
                0,
                std::ptr::null(),
                0,
            )
        };
        Ok(Self { ctx: NonNull::new(ctx).ok_or("Metal initialization failed")?, side, width, height })
    }
    /// Sum of currently allocated Metal buffer lengths, excluding driver/CPU metadata.
    pub fn allocated_buffer_bytes(&self) -> usize {
        unsafe { boxel_metal_buffers(self.ctx.as_ptr()) }
    }
    pub fn reset_gpu(&mut self) {
        unsafe {
            boxel_metal_reset(self.ctx.as_ptr());
        }
    }
    pub fn params(&self, time: f32, angle: f32) -> SceneParams {
        SceneParams {
            side: self.side as u32,
            width: self.width as u32,
            height: self.height as u32,
            mode: 0,
            time,
            angle,
            step: 0.58,
            unused: 0.,
        }
    }
    fn frame_bytes(
        &mut self,
        mode: u32,
        samples: &[u8],
        pages: &[u32],
        offsets: &[u32],
        events: &[GpuDeposit],
        p: &SceneParams,
        rgba: &mut [u8],
    ) -> Result<MetalMetrics, String> {
        if p.side as usize != self.side
            || p.width as usize != self.width
            || p.height as usize != self.height
            || rgba.len() != self.width * self.height * 4
            || !p.time.is_finite()
            || !p.angle.is_finite()
            || !p.step.is_finite()
            || p.step <= 0.
            || p.mode > 1
        {
            return Err("frame dimensions or ray step invalid".into());
        }
        let mut m = MetalMetrics::default();
        let result = unsafe {
            boxel_metal_frame(
                self.ctx.as_ptr(),
                mode,
                samples.as_ptr(),
                samples.len(),
                pages.as_ptr(),
                pages.len(),
                offsets.as_ptr(),
                offsets.len(),
                events.as_ptr(),
                events.len(),
                p,
                rgba.as_mut_ptr(),
                &mut m,
            )
        };
        if result != 0 {
            return Err(format!("Metal render failed ({result})"));
        }
        Ok(m)
    }
    fn frame(
        &mut self,
        mode: u32,
        samples: &[u16],
        pages: &[u32],
        events: &[GpuDeposit],
        p: &SceneParams,
        rgba: &mut [u8],
    ) -> Result<MetalMetrics, String> {
        let bytes =
            unsafe { std::slice::from_raw_parts(samples.as_ptr().cast::<u8>(), std::mem::size_of_val(samples)) };
        self.frame_bytes(mode, bytes, pages, &[], events, p, rgba)
    }
    pub fn compact(
        &mut self,
        atlas: &CompactRenderAtlas,
        p: &SceneParams,
        rgba: &mut [u8],
    ) -> Result<MetalMetrics, String> {
        if atlas.pages.len() != (self.side / 8).pow(3) {
            return Err("invalid compact atlas".into());
        }
        self.frame_bytes(3, &atlas.records, &atlas.pages, &[], &[], p, rgba)
    }
    /// Decode the compact camera-window bricks once on-device, then use the
    /// native sparse trilinear renderer. Decode time is in simulation_ms.
    pub fn compact_cached(
        &mut self,
        atlas: &CompactRenderAtlas,
        p: &SceneParams,
        rgba: &mut [u8],
    ) -> Result<MetalMetrics, String> {
        if atlas.pages.len() != (self.side / 8).pow(3) {
            return Err("invalid compact atlas".into());
        }
        self.frame_bytes(4, &atlas.records, &atlas.pages, &atlas.offsets, &[], p, rgba)
    }
    pub fn cpu_dense(&mut self, dense: &Dense, p: &SceneParams, rgba: &mut [u8]) -> Result<MetalMetrics, String> {
        if dense.padded_samples().len() != (self.side + 2).pow(3) * 4 {
            return Err("dense size mismatch".into());
        }
        self.frame(0, dense.padded_samples(), &[], &[], p, rgba)
    }
    pub fn sparse(&mut self, atlas: &RenderAtlas, p: &SceneParams, rgba: &mut [u8]) -> Result<MetalMetrics, String> {
        if atlas.pages.len() != (self.side / 8).pow(3)
            || atlas.values.len() % 2048 != 0
            || atlas.pages.iter().any(|&page| page != u32::MAX && page as usize >= atlas.values.len() / 2048)
        {
            return Err("invalid atlas".into());
        }
        self.frame(1, &atlas.values, &atlas.pages, &[], p, rgba)
    }
    pub fn gpu_dense(
        &mut self,
        events: &[GpuDeposit],
        p: &SceneParams,
        rgba: &mut [u8],
    ) -> Result<MetalMetrics, String> {
        let stride = self.side + 2;
        if events.windows(2).any(|e| e[0].index >= e[1].index)
            || events.iter().any(|e| {
                let i = e.index as usize;
                let coords = [i % stride, (i / stride) % stride, i / (stride * stride)];
                coords.iter().any(|&v| v == 0 || v > self.side) || e.amount.iter().any(|&v| v > 65535)
            })
        {
            return Err("GPU deposits must be unique, sorted interior cells with u16 amounts".into());
        }
        self.frame(2, &[], &[], events, p, rgba)
    }
    pub fn read_gpu_state(&mut self) -> Result<Vec<u16>, String> {
        let mut out = vec![0; (self.side + 2).pow(3) * 4];
        if unsafe { boxel_metal_read_state(self.ctx.as_ptr(), out.as_mut_ptr(), out.len()) } != 0 {
            return Err("GPU state readback failed".into());
        }
        Ok(out)
    }
}
impl Drop for Renderer {
    fn drop(&mut self) {
        unsafe {
            boxel_metal_destroy(self.ctx.as_ptr());
        }
    }
}
