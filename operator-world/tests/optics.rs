use boxel_operator_world::optics::*;

#[test]
fn angular_exchange_is_passive_and_directional() {
    assert!(OpticalOperator::new([[Q, 1], [0, Q]]).is_none());
    let operator = OpticalOperator::new([[0, Q], [Q / 2, 0]]).unwrap();
    let exchange = operator.scatter([100, 200]);
    assert_eq!(exchange.outgoing, [100, 100]);
    assert_eq!(exchange.absorbed, 100);
    let full = OpticalOperator::projected([[u32::MAX; 64]; 64]).unwrap();
    let input = [u32::MAX; 64];
    let exchange = full.scatter(input);
    assert_eq!(exchange.outgoing.iter().sum::<u64>() + exchange.absorbed, 64 * u64::from(u32::MAX));
}

fn random(seed: &mut u64) -> u32 {
    *seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
    (*seed >> 32) as u32
}

#[test]
fn random_proposals_and_rays_preserve_constraints() {
    let mut seed = 8723;
    for _ in 0..10_000 {
        let proposal: [[u32; 8]; 8] = std::array::from_fn(|_| std::array::from_fn(|_| random(&mut seed)));
        let input = std::array::from_fn(|_| random(&mut seed));
        let exchange = OpticalOperator::projected(proposal).unwrap().scatter(input);
        assert_eq!(
            exchange.outgoing.iter().sum::<u64>() + exchange.absorbed,
            input.into_iter().map(u64::from).sum::<u64>()
        );

        let mut exact = [random(&mut seed); 3];
        let mut bounds = exact.map(|v| Interval::new(v, v));
        for _ in 0..8 {
            let a = random(&mut seed) % (Q + 1);
            let b = random(&mut seed) % (Q + 1);
            let (lo, hi) = (a.min(b), a.max(b));
            let t = lo + random(&mut seed) % (hi - lo + 1);
            let source = std::array::from_fn(|_| random(&mut seed));
            let source_bounds =
                source.map(|s| Interval::new(s.saturating_sub(random(&mut seed)), s.saturating_add(random(&mut seed))));
            exact = Segment::new(t, source).over(exact);
            bounds = BoundedSegment::new(Interval::new(lo, hi), source_bounds).over(bounds);
            for c in 0..3 {
                assert!(bounds[c].contains(exact[c]));
            }
        }
    }
}

#[test]
fn material_endpoints_bound_all_sampled_states() {
    let law = OpticalLaw::new([30, 90, 100, 125], [[5000; 4], [65535; 4], [12000; 4]]);
    let mut seed = 567;
    for _ in 0..10000 {
        let state = std::array::from_fn(|_| random(&mut seed) as u16);
        let error = random(&mut seed) as u16;
        let exact_state = state.map(|s| {
            let lo = s.saturating_sub(error);
            let hi = s.saturating_add(error);
            (u32::from(lo) + random(&mut seed) % (u32::from(hi - lo) + 1)) as u16
        });
        let background = [random(&mut seed), 0, Q];
        let exact = law.segment(exact_state).over(background);
        let bounds = law.bounded(state, error).over(background.map(|v| Interval::new(v, v)));
        assert!(bounds.iter().zip(exact).all(|(b, v)| b.contains(v)));
        let point = law.bounded(state, 0).over(background.map(|v| Interval::new(v, v)));
        assert_eq!(point.map(|b| b.lo()), law.segment(state).over(background));
        assert!(point.iter().all(|b| b.width() == 0));
    }
}
