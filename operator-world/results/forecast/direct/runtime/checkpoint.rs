// Obtain the same direct_seed/drop_seed functions as the paired Metal test.
#[path = "../../metal/seed.rs"]
mod shared;
use boxel_operator_world::{
    flux::ConservativeField,
    learned::{Volume, archive},
};

#[unsafe(no_mangle)]
pub unsafe extern "C" fn checkpoint(raw: *const u16) -> *mut ConservativeField {
    let planes = unsafe { std::slice::from_raw_parts(raw, 4 * 32768) };
    let input: [Volume; 4] =
        std::array::from_fn(|j| Volume::new(&planes[j * 32768..(j + 1) * 32768]));
    Box::into_raw(Box::new(archive([&input[0], &input[1], &input[2], &input[3]])))
}
