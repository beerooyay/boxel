use prism_query::{Error, Plan};

#[test]
fn repeated_and_distant_actions_share_history() {
    let plan = Plan::compile(&[[0; 3], [0; 3]], 3, 12, [[0; 3]], 256, |branch, tick, _| {
        u32::from(branch % 2 == 0 && tick == 1)
    })
    .unwrap();
    assert_eq!(plan.update_count(), 5);
    assert_eq!(plan.independent_update_count(), 36);
    let mut scratch = vec![0; plan.scratch_len()];
    let mut out = [0; 24];
    plan.evaluate(&mut scratch, &mut out, |_| 2, |_, _, a, [x]| x * x + a).unwrap();
    assert_eq!(out, std::array::from_fn(|i| if i / 2 % 2 == 0 { 289 } else { 256 }));
    assert_eq!(plan.evaluate(&mut [], &mut out, |_| 0, |_, _, _, _| 0), Err(Error::BufferSize));
}

#[test]
fn validates_work_and_address_limits() {
    assert!(matches!(
        Plan::compile(&[[i32::MAX, 0, 0]], 1, 1, [[1, 0, 0]], 64, |_, _, _| 0),
        Err(Error::CoordinateOverflow)
    ));
    assert!(matches!(Plan::compile(&[[0; 3]], 10, 1, [[0; 3], [1, 0, 0]], 20, |_, _, _| 0), Err(Error::NodeLimit)));
    let plan = Plan::compile(&[[7, 8, 9]], 0, 3, [[0; 3]], 10, |_, _, _| unreachable!()).unwrap();
    let mut out = [0; 3];
    plan.evaluate(&mut [0], &mut out, |point| point[0], |_, _, _, _| unreachable!()).unwrap();
    assert_eq!(out, [7; 3]);
}

#[test]
fn prepared_plan_can_follow_an_observer() {
    let stencil = [[0; 3], [1, 0, 0]];
    let relative = Plan::compile(&[[0; 3]], 6, 3, stencil, 600, |branch, tick, cell| {
        u32::from(cell == [1, 0, 0] && (tick as usize) < branch)
    })
    .unwrap();
    let absolute = Plan::compile(&[[800, 40, 8]], 6, 3, stencil, 600, |branch, tick, cell| {
        u32::from(cell == [801, 40, 8] && (tick as usize) < branch)
    })
    .unwrap();
    let load = |[x, y, z]: [i32; 3]| x + y + z;
    let step = |[x, _, _]: [i32; 3], t: u32, a: u32, [u, v]: [i32; 2]| x + u + 2 * v + t as i32 + a as i32;
    let mut scratch = vec![0; relative.scratch_len()];
    let (mut actual, mut expected) = ([0; 3], [0; 3]);
    relative.evaluate_at([800, 40, 8], &mut scratch, &mut actual, load, step).unwrap();
    absolute.evaluate(&mut scratch, &mut expected, load, step).unwrap();
    assert_eq!(actual, expected);
    assert_eq!(
        relative.evaluate_at([i32::MAX, 0, 0], &mut scratch, &mut actual, load, step),
        Err(Error::CoordinateOverflow)
    );
}

#[test]
fn selection_keeps_shared_inputs_and_preserves_unselected_slots() {
    let plan = Plan::compile(&[[0; 3]], 5, 3, [[0; 3], [1, 0, 0]], 256, |branch, tick, cell| {
        u32::from(cell == [1, 0, 0] && tick < branch as u32)
    })
    .unwrap();
    let select = plan.prepare_selection().unwrap();
    let init = |[x, _, _]: [i32; 3]| x;
    let update = |_, _, token: u32, [a, b]: [i32; 2]| a + 2 * b + token as i32;
    let mut scratch = vec![0; plan.scratch_len()];
    let mut full = [0; 3];
    plan.evaluate(&mut scratch, &mut full, init, update).unwrap();
    assert_eq!(select.evaluate(0, &mut scratch, &mut full, init, update), Err(Error::InvalidSelection));
    assert_eq!(select.evaluate(8, &mut scratch, &mut full, init, update), Err(Error::InvalidSelection));
    for mask in 1..8 {
        scratch.fill(-10_000);
        let mut selected = [-1; 3];
        let executed = select.evaluate(mask, &mut scratch, &mut selected, init, update).unwrap();
        assert_eq!(selected, std::array::from_fn(|i| if mask & (1 << i) != 0 { full[i] } else { -1 }));
        if mask.count_ones() == 1 {
            assert!(executed < plan.update_count());
        }
    }
}
