use boxel_operator_world::{
    CHANNELS,
    flux::{ConservativeField, FluxLaw},
};

fn laws() -> [FluxLaw; CHANNELS] {
    std::array::from_fn(|channel| FluxLaw::projected(std::array::from_fn(|i| (16 + 7 * i + channel * 11) as u16)))
}

#[test]
fn law_is_monotone_bounded_and_exchange_preserves_mass() {
    for law in laws() {
        let mut previous = 0;
        for d in 0..=u16::MAX {
            let q = law.magnitude(d);
            assert!(q >= previous && q - previous <= 1);
            assert!(q <= d / 2);
            let (a, b) = law.exchange(d, 0);
            assert_eq!(u32::from(a) + u32::from(b), u32::from(d));
            assert_eq!(law.exchange(0, d), (b, a));
            previous = q;
        }
    }
}

#[test]
fn fit_obeys_the_constraint_and_beats_constant_slope() {
    let target = |d: u16| (f64::from(d) * (0.08 + 0.32 * f64::from(d) / (f64::from(d) + 8000.0))) as u16;
    let law = FluxLaw::fit(&(0..=65535u16).step_by(67).map(|d| (d, target(d))).collect::<Vec<_>>());
    let fixed = FluxLaw::projected([87; 16]);
    let mut errors = [0u64; 2];
    for d in (0..=65535u16).filter(|d| d % 67 != 0) {
        errors[0] += u64::from(law.magnitude(d).abs_diff(target(d)));
        errors[1] += u64::from(fixed.magnitude(d).abs_diff(target(d)));
    }
    assert!(errors[0] < errors[1] / 2);
    assert!(law.slopes().iter().all(|&s| s <= 128));
}

#[test]
fn sparse_and_conservative_shave_match_dense_envelope() {
    const N: usize = 40;
    let idx = |x: usize, y: usize, z: usize, c: usize| ((z * N + y) * N + x) * CHANNELS + c;
    let mut reference = vec![0u16; N * N * N * CHANNELS];
    let mut exact = ConservativeField::new(0);
    let mut adaptive = ConservativeField::new(512);
    let laws = laws();
    for (p, c, v) in [
        ([-1, 0, 0], 0, 65535),
        ([0, 0, 0], 0, 39011),
        ([0, -1, 0], 1, 45087),
        ([0, 0, -1], 2, 532),
        ([7, 7, 7], 3, 10693),
    ] {
        let [x, y, z] = p.map(|v| (v + 16) as usize);
        reference[idx(x, y, z, c)] = v;
        assert_eq!(exact.deposit(p, c, v), v);
        assert_eq!(adaptive.deposit(p, c, v), v);
    }
    let total = exact.totals();
    assert_eq!(exact.deposit([-1, 0, 0], 0, 1), 0);
    let mut packed = false;
    for _ in 0..5 {
        for axis in 0..3 {
            for parity in 0..2 {
                for z in 0..N {
                    for y in 0..N {
                        for x in 0..N {
                            let p = [x, y, z];
                            if p[axis] % 2 != parity || p[axis] + 1 == N {
                                continue;
                            }
                            let mut q = p;
                            q[axis] += 1;
                            for (c, law) in laws.iter().enumerate() {
                                let a = idx(p[0], p[1], p[2], c);
                                let b = idx(q[0], q[1], q[2], c);
                                (reference[a], reference[b]) = law.exchange(reference[a], reference[b]);
                            }
                        }
                    }
                }
            }
        }
        exact.step(&laws);
        adaptive.step(&laws);
        assert_eq!(exact.totals(), total);
        assert_eq!(adaptive.totals(), total);
        assert!(adaptive.bound() <= 512);
        for z in 0..N {
            for y in 0..N {
                for x in 0..N {
                    let p = [x, y, z].map(|v| v as i64 - 16);
                    for c in 0..CHANNELS {
                        let v = reference[idx(x, y, z, c)];
                        assert_eq!(exact.sample(p, c), v);
                        assert!(adaptive.sample(p, c).abs_diff(v) <= adaptive.bound());
                    }
                }
            }
        }
        packed |= adaptive.payload_bytes() < exact.payload_bytes();
    }
    // Allocation can grow on moist, low-value bricks owing to tail redistribution.
    assert!(packed);
}

#[test]
fn distant_region_does_not_change_local_exchange() {
    let laws = laws();
    let mut a = ConservativeField::new(0);
    let mut b = ConservativeField::new(0);
    a.deposit([0, 0, 0], 0, 65535);
    b.deposit([0, 0, 0], 0, 65535);
    b.deposit([1_000_000_000, 0, 0], 0, 65535);
    for _ in 0..2 {
        a.step(&laws);
        b.step(&laws);
    }
    for z in -5..5 {
        for y in -5..5 {
            for x in -5..5 {
                assert_eq!(a.sample([x, y, z], 0), b.sample([x, y, z], 0));
            }
        }
    }
    assert_eq!(b.resident(), 2 * a.resident());
}

#[test]
fn local_certificate_contains_all_sample_errors_across_moving_sources() {
    let mut fields =
        [ConservativeField::new(0), ConservativeField::localized(512, false), ConservativeField::localized(512, true)];
    let laws = laws();
    let origin = [-24; 3];
    let size = [48; 3];
    for tick in 0..6 {
        for (channel, value) in [(0, 26000), (1, 13000), (3, 4000)] {
            for field in &mut fields {
                assert_eq!(field.deposit([tick * 2 - 6, -1, 0], channel, value), value);
                assert_eq!(field.deposit([1_000_000, -1, 0], channel, value), value);
            }
        }
        for field in &mut fields {
            field.step(&laws);
        }
        for field in &fields[1..] {
            assert_eq!(field.totals(), fields[0].totals());
            let local = field.error_window(origin, size);
            for (i, &bound) in local.iter().enumerate() {
                let p = [i % 48, i / 48 % 48, i / (48 * 48)].map(|x| x as i64 - 24);
                assert!(bound <= field.bound());
                for c in 0..CHANNELS {
                    assert!(
                        field.sample(p, c).abs_diff(fields[0].sample(p, c)) <= bound,
                        "tick {tick}, pos {p:?}, channel {c}"
                    );
                }
            }
            assert_eq!(field.error_window([500_000; 3], [3; 3]), vec![0; 27]);
        }
    }
}
