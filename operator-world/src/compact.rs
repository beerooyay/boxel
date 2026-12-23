//! Exact, spatially adaptive significant-bit encoding for 8³ bricks.
use crate::{BRICK_CELLS, BRICK_VALUES, CHANNELS};

const SLICE: usize = 64;
const SLICES: usize = BRICK_CELLS / SLICE * CHANNELS;
const BASE: u8 = 32;
const SPARSE: u8 = 64;
type Values = [u16; BRICK_VALUES];

pub(crate) struct CompactBrick {
    offsets: [u16; SLICES],
    data: Box<[u8]>,
}

fn width(range: u16) -> u8 {
    (16 - range.leading_zeros()) as u8
}

fn size(bits: u8, count: usize) -> usize {
    (usize::from(bits) * count).div_ceil(8)
}

fn pack(data: &mut Vec<u8>, values: impl Iterator<Item = u16>, bits: u8) {
    let mut word = 0u64;
    let mut pending = 0u32;
    let bits = u32::from(bits);
    for value in values {
        let value = u64::from(value);
        word |= value << pending;
        if pending + bits >= 64 {
            data.extend_from_slice(&word.to_le_bytes());
            word = if pending + bits == 64 { 0 } else { value >> (64 - pending) };
            pending = pending + bits - 64;
        } else {
            pending += bits;
        }
    }
    data.extend_from_slice(&word.to_le_bytes()[..(pending as usize).div_ceil(8)]);
}

fn read_bits(data: &[u8], rank: usize, bits: u8) -> u16 {
    if bits == 0 {
        return 0;
    }
    let start = rank * usize::from(bits);
    let byte = start / 8;
    let count = (start % 8 + usize::from(bits)).div_ceil(8);
    let mut word = 0u32;
    for i in 0..count {
        word |= u32::from(data[byte + i]) << (8 * i);
    }
    ((word >> (start % 8)) & ((1u32 << bits) - 1)) as u16
}

impl CompactBrick {
    /// A slice selects its smallest exact encoding: dense range or positive
    /// range with an explicit 64-bit occupancy mask. Store offsets for
    /// direct access and fall back to the native brick if no memory is saved.
    pub(crate) fn encode(values: &Values) -> Option<Self> {
        let mut offsets = [0u16; SLICES];
        let mut data = Vec::with_capacity(BRICK_VALUES);
        for (slice, offset) in offsets.iter_mut().enumerate() {
            *offset = data.len() as u16;
            let channel = slice % CHANNELS;
            let first = slice / CHANNELS * SLICE;
            let mut min = u16::MAX;
            let mut min_positive = u16::MAX;
            let mut max = 0;
            let mut occupancy = 0u64;
            let lane = &values[first * CHANNELS..(first + SLICE) * CHANNELS];
            for (i, &v) in lane.iter().skip(channel).step_by(CHANNELS).enumerate() {
                min = min.min(v);
                max = max.max(v);
                if v != 0 {
                    min_positive = min_positive.min(v);
                    occupancy |= 1u64 << i;
                }
            }
            let dense_bits = width(max - min);
            let dense_size = 1 + usize::from(min != 0) * 2 + size(dense_bits, SLICE);
            let n = occupancy.count_ones() as usize;
            let sparse_bits = if n == 0 { 0 } else { width(max - min_positive) };
            let sparse_size = 11 + size(sparse_bits, n); // tag, base, mask
            let sparse = sparse_size < dense_size;
            let (base, bits) = if sparse { (min_positive, sparse_bits) } else { (min, dense_bits) };
            data.push(bits | if base != 0 { BASE } else { 0 } | if sparse { SPARSE } else { 0 });
            if base != 0 {
                data.extend_from_slice(&base.to_le_bytes());
            }
            if sparse {
                data.extend_from_slice(&occupancy.to_le_bytes());
            }
            if bits == 0 {
                continue;
            }
            let values = lane.iter().skip(channel).step_by(CHANNELS).copied();
            pack(&mut data, values.filter(|&v| !sparse || v != 0).map(|v| v - base), bits);
            if data.len() + SLICES * 2 >= BRICK_VALUES * 2 {
                return None;
            }
        }
        let bytes = data.len() + std::mem::size_of_val(&offsets);
        (bytes < BRICK_VALUES * 2).then(|| Self { offsets, data: data.into_boxed_slice() })
    }

    fn slice(&self, slice: usize) -> (u16, u8, u64, &[u8]) {
        let start = usize::from(self.offsets[slice]);
        let mut data = &self.data[start..];
        let tag = data[0];
        data = &data[1..];
        let base = if tag & BASE != 0 {
            let base = u16::from_le_bytes(data[..2].try_into().unwrap());
            data = &data[2..];
            base
        } else {
            0
        };
        let occupancy = if tag & SPARSE != 0 {
            let occupancy = u64::from_le_bytes(data[..8].try_into().unwrap());
            data = &data[8..];
            occupancy
        } else {
            u64::MAX
        };
        (base, tag & 31, occupancy, data)
    }

    pub(crate) fn read(&self, i: usize) -> u16 {
        let cell = i / CHANNELS;
        let slice = cell / SLICE * CHANNELS + i % CHANNELS;
        let bit = 1u64 << (cell % SLICE);
        let (base, bits, occupancy, data) = self.slice(slice);
        if occupancy & bit == 0 {
            return 0;
        }
        let rank = (occupancy & (bit - 1)).count_ones() as usize;
        base + read_bits(data, rank, bits)
    }

    pub(crate) fn decode(&self) -> Box<Values> {
        let mut values = Box::new([0; BRICK_VALUES]);
        for slice in 0..SLICES {
            let (base, bits, mut occupancy, data) = self.slice(slice);
            if base == 0 && bits == 0 {
                continue;
            }
            let first = slice / CHANNELS * SLICE * CHANNELS + slice % CHANNELS;
            let mut word = 0u64;
            let mut available = 0u32;
            let mut cursor = 0usize;
            let mask = (1u64 << bits) - 1;
            let bits = u32::from(bits);
            while occupancy != 0 {
                let bit = occupancy.trailing_zeros() as usize;
                let delta = if bits <= available {
                    let delta = word & mask;
                    word >>= bits;
                    available -= bits;
                    delta
                } else {
                    let count = (data.len() - cursor).min(8);
                    let mut tail = [0u8; 8];
                    tail[..count].copy_from_slice(&data[cursor..cursor + count]);
                    cursor += count;
                    let next = u64::from_le_bytes(tail);
                    let delta = (word | (next << available)) & mask;
                    let missing = bits - available;
                    word = next >> missing;
                    available = 64 - missing;
                    delta
                };
                values[first + CHANNELS * bit] = base + delta as u16;
                occupancy &= occupancy - 1;
            }
        }
        values
    }

    pub(crate) fn bytes(&self) -> usize {
        self.data.len() + std::mem::size_of_val(&self.offsets)
    }

    /// GPU payload uses a fixed table followed by the exact slice stream.
    pub(crate) fn append(&self, bytes: &mut Vec<u8>) {
        for offset in self.offsets {
            bytes.extend_from_slice(&offset.to_le_bytes());
        }
        bytes.extend_from_slice(&self.data);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_roundtrip_across_widths_and_support() {
        let mut state = 3u64;
        for bits in 0..=16 {
            for stride in [1, 2, 5, 13, 64] {
                let mut source = [0u16; BRICK_VALUES];
                let mask = ((1u32 << bits) - 1) as u16;
                for (i, value) in source.iter_mut().enumerate() {
                    state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
                    if i % stride == 0 {
                        *value = ((state >> 32) as u16 & mask).saturating_add(7);
                    }
                }
                if let Some(encoded) = CompactBrick::encode(&source) {
                    assert!(encoded.bytes() < BRICK_VALUES * 2);
                    assert_eq!(*encoded.decode(), source);
                    for (i, &expected) in source.iter().enumerate() {
                        assert_eq!(encoded.read(i), expected);
                    }
                } else {
                    assert!(bits >= 15 && stride == 1, "unexpected space regression on fixture");
                }
            }
        }
        let source = [u16::MAX; BRICK_VALUES];
        assert_eq!(*CompactBrick::encode(&source).unwrap().decode(), source);
        let source = [0; BRICK_VALUES];
        assert_eq!(*CompactBrick::encode(&source).unwrap().decode(), source);
    }
}
