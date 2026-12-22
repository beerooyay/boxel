use boxel_operator_world::*;

fn bank(direction: [f64; 3]) -> Bank {
    Bank::new(&[
        Operator::medium([0., 0., 0.], 16, 0, 24, 8, 5).unwrap(),
        Operator::medium(direction, 12, 48, 20, 16, 11).unwrap(),
        Operator::medium([-0.4, 0.9, 0.2], 6, 67, 20, 4, 16).unwrap(),
    ])
    .unwrap()
}
fn layout() -> Layout {
    let mut layout = Layout::new(0);
    layout.cubic([[-12., -2., -7.], [-5., 12., 2.], [7., -6., -4.], [12., 5., 9.]], 4.0, 0.05, 1).unwrap();
    layout.push(Capsule::new([-5., -5., -5.], [3., 3., 3.], 2.7, 2).unwrap());
    layout
}
fn compare(sparse: &Sparse, dense: &Dense, lo: i64, hi: i64) -> u16 {
    let mut error = 0;
    for z in lo..hi {
        for y in lo..hi {
            for x in lo..hi {
                for c in 0..4 {
                    error = error.max(sparse.sample([x, y, z], c).abs_diff(dense.sample([x, y, z], c)));
                }
            }
        }
    }
    assert!(error <= sparse.bound(), "error {error}, bound {}", sparse.bound());
    error
}
#[test]
fn changing_map_and_weights_remain_bounded_across_bricks() {
    let mut layout = layout();
    let mut bank = bank([1., 0.4, -0.7]);
    let mut exact = Sparse::exact();
    let mut sparse = Sparse::new(1024);
    let mut dense = Dense::new([-32; 3], 64);
    dense.set_layout(&layout, &bank).unwrap();
    let mut saw_shaving = false;
    let mut saw_compression = false;
    for t in 0..24 {
        if t == 12 {
            layout.push(Capsule::new([4., -9., -1.], [-11., 8., 8.], 2.5, 1).unwrap());
            bank = super_bank();
            dense.set_layout(&layout, &bank).unwrap();
        }
        if t % 3 == 0 {
            let deposits = [([-8, -1, 0], LIGHT, 65535), ([7, 0, -1], MOISTURE, 48000), ([0, 7, -8], HEAT, 55000)];
            for (p, c, v) in deposits {
                exact.deposit(p, c, v);
                sparse.deposit(p, c, v);
                dense.deposit(p, c, v);
            }
        }
        let stats = sparse.step(&layout, &bank).unwrap();
        exact.step(&layout, &bank).unwrap();
        dense.step(&bank).unwrap();
        assert!(stats.bound <= 1024);
        saw_shaving |= stats.shaved > 0;
        saw_compression |= stats.payload_bytes < stats.full_payload_bytes;
        assert_eq!(compare(&exact, &dense, -32, 32), 0);
        compare(&sparse, &dense, -32, 32);
    }
    assert!(saw_shaving && saw_compression);
}
fn super_bank() -> Bank {
    bank([-0.7, 0.2, 1.0])
}
#[test]
fn zero_gain_and_unity_operators_respect_boundary_budget() {
    let zero = Bank::new(&[Operator::new([[0; ROW]; 4]).unwrap()]).unwrap();
    let mut rows = [[0; ROW]; 4];
    for i in 0..4 {
        rows[i][i] = 256;
    }
    let unity = Bank::new(&[Operator::new(rows).unwrap()]).unwrap();
    let layout = Layout::new(0);
    let mut world = Sparse::new(255);
    let p = [-33, 12, 999_999_991];
    world.deposit(p, HEAT, 511);
    world.step(&layout, &unity).unwrap();
    assert_eq!(world.sample(p, HEAT), 256);
    assert_eq!(world.bound(), 255);
    world.step(&layout, &unity).unwrap();
    assert_eq!(world.bound(), 255);
    assert_eq!(world.sample(p, HEAT), 256);
    world.step(&layout, &zero).unwrap();
    assert_eq!(world.resident(), 0);
    assert_eq!(world.bound(), 0);
    assert!(Operator::new([[256; ROW]; 4]).is_err());
    assert!(world.step(&Layout::new(1), &unity).is_err());
}
#[test]
fn hierarchical_raster_matches_direct_geometry_including_overlaps() {
    let layout = layout();
    let mut refined = 0;
    let mut coarse = 0;
    for z in -3..3 {
        for y in -3..3 {
            for x in -3..3 {
                let key = BrickKey([x, y, z]);
                let raster = layout.raster(key);
                let p = key.origin();
                if raster.refined {
                    refined += 1;
                } else {
                    coarse += 1;
                }
                for iz in 0..8 {
                    for iy in 0..8 {
                        for ix in 0..8 {
                            let actual = layout.material([
                                p[0] as f64 + ix as f64,
                                p[1] as f64 + iy as f64,
                                p[2] as f64 + iz as f64,
                            ]);
                            assert_eq!(raster.ids[(iz * 8 + iy) * 8 + ix], actual);
                        }
                    }
                }
            }
        }
    }
    assert!(refined > 0 && coarse > 0);
}
#[test]
fn direction_and_coupling_have_observable_effects() {
    let op = Operator::medium([1., 0.1, 0.], 5, 90, 24, 20, 10).unwrap();
    let bank = Bank::new(&[op]).unwrap();
    let layout = Layout::new(0);
    let mut world = Sparse::exact();
    world.deposit([0; 3], LIGHT, 65535);
    world.deposit([0; 3], MOISTURE, 65535);
    world.deposit([0; 3], HEAT, 1000);
    world.step(&layout, &bank).unwrap();
    assert!(world.sample([1, 0, 0], LIGHT) > world.sample([-1, 0, 0], LIGHT));
    assert!(world.sample([0; 3], HEAT) > 1000);
    assert!(world.sample([0; 3], AEROSOL) > 0);
}
#[test]
fn each_crisp_bitplane_has_exact_mask() {
    for k in 0..=8 {
        let state = Crisp::lattice(k);
        assert_eq!(state.keep(), k);
        assert!(state.stable());
        assert_eq!(state.bits() & 128, 128);
        assert_eq!(state.mask(), u16::MAX << (8 - k));
        for n in 0..=u16::MAX {
            let tail = n & !state.mask();
            assert_eq!(n - (n & state.mask()), tail);
        }
    }
}

#[test]
fn separated_activity_cost_follows_bricks_not_world_extent() {
    let layout = Layout::new(0);
    let bank = Bank::new(&[Operator::medium([0.3, 0.2, -0.6], 12, 36, 32, 12, 8).unwrap()]).unwrap();
    let near = [0; 3];
    let far = [8_000_000_000, -16_000_000_000, 24_000_000_000];
    let mut single = Sparse::exact();
    let mut separated = Sparse::exact();
    single.deposit(near, LIGHT, 65535);
    separated.deposit(near, LIGHT, 65535);
    separated.deposit(far, LIGHT, 65535);
    for _ in 0..12 {
        let a = single.step(&layout, &bank).unwrap();
        let b = separated.step(&layout, &bank).unwrap();
        assert_eq!(b.candidates, 2 * a.candidates);
        assert_eq!(b.resident, 2 * a.resident);
        assert_eq!(b.payload_bytes, 2 * a.payload_bytes);
    }
    assert_eq!(single.sample(near, LIGHT), separated.sample(far, LIGHT));
}

#[test]
fn wetness_changes_light_transport_without_changing_material() {
    let operator = Operator::medium([0.; 3], 5, 0, 32, 24, 16).unwrap();
    let bank = Bank::new(&[operator]).unwrap();
    let layout = Layout::new(0);
    let mut dry = Sparse::exact();
    let mut wet = Sparse::exact();
    dry.deposit([0; 3], LIGHT, 50000);
    wet.deposit([0; 3], LIGHT, 50000);
    wet.deposit([0; 3], MOISTURE, 50000);
    dry.step(&layout, &bank).unwrap();
    wet.step(&layout, &bank).unwrap();
    assert!(wet.sample([0; 3], LIGHT) < dry.sample([0; 3], LIGHT));
    assert!(wet.sample([0; 3], HEAT) > dry.sample([0; 3], HEAT));
}

#[test]
fn local_precision_policy_preserves_bound_and_can_restore_full_keep_for_new_updates() {
    let bank = bank([0.3, 0.8, 0.1]);
    let layout = layout();
    let mut full = Sparse::exact();
    let mut focused = Sparse::new(512);
    let mut adaptive = Sparse::new(512);
    for _ in 0..12 {
        for world in [&mut full, &mut focused, &mut adaptive] {
            world.deposit([0, 0, 0], LIGHT, 55555);
            world.deposit([4096, 0, 0], LIGHT, 33333);
        }
        full.step(&layout, &bank).unwrap();
        adaptive.step(&layout, &bank).unwrap();
        let stats =
            focused.step_with_precision(&layout, &bank, |key| if key.0[0].abs() <= 4 { 0 } else { u16::MAX }).unwrap();
        assert!(stats.bound <= 512);
        // The exact-preserved focus and the approximated distant region do not
        // exchange state in twelve one-cell lattice steps.
        assert_eq!(focused.sample([0; 3], LIGHT), full.sample([0; 3], LIGHT));
        assert!(focused.sample([4096, 0, 0], LIGHT).abs_diff(full.sample([4096, 0, 0], LIGHT)) <= focused.bound());
    }
    assert!(focused.payload_bytes() >= adaptive.payload_bytes());
}

#[test]
fn batch_deposits_match_serial_deposits_with_saturation_and_shaved_input() {
    let mut a = Sparse::new(512);
    let mut b = Sparse::new(512);
    let bank = bank([0.3, 0.1, 0.2]);
    let layout = layout();
    let events =
        [([0, 0, 0], LIGHT, 65400), ([0, 0, 0], LIGHT, 200), ([-8, -9, 0], MOISTURE, 22000), ([7, -1, 8], HEAT, 60003)];
    for _ in 0..3 {
        for (p, c, v) in events {
            a.deposit(p, c, v);
        }
        b.deposit_many(events);
        assert_eq!(a.step(&layout, &bank).unwrap().bound, b.step(&layout, &bank).unwrap().bound);
        for z in -12..12 {
            for y in -16..12 {
                for x in -12..12 {
                    for c in 0..4 {
                        assert_eq!(a.sample([x, y, z], c), b.sample([x, y, z], c));
                    }
                }
            }
        }
    }
}

#[test]
fn controller_proposals_are_projected_into_the_checked_operator_budget() {
    let mut seed = 123456789_u64;
    for limit in [0, 1, 64, 137, 255, 256] {
        for _ in 0..100 {
            let raw = std::array::from_fn(|_| {
                std::array::from_fn(|_| {
                    seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
                    ((seed >> 32) % 1_000_000) as f64
                })
            });
            let op = Operator::projected(raw, limit).unwrap();
            assert!(op.gain() <= limit);
            assert_eq!(op.weights(), Operator::projected(raw, limit).unwrap().weights());
        }
    }
    assert!(Operator::projected([[f64::NAN; ROW]; 4], 256).is_err());
    assert!(Operator::projected([[1.; ROW]; 4], 257).is_err());
    assert_eq!(Operator::projected([[0.; ROW]; 4], 256).unwrap().gain(), 0);
}

#[test]
fn projected_live_weight_updates_and_storage_switches_preserve_the_certificate() {
    let layout = Layout::new(0);
    let mut exact = Sparse::exact();
    let mut adaptive = Sparse::new(128);
    let mut dense = Dense::new([-16; 3], 32);
    for frame in 0..12 {
        let direction = [(frame as f64 * 0.6).cos(), 0.4, (frame as f64 * 0.6).sin()];
        let proposed = Operator::medium(direction, 9, 52, 24, 12, 10).unwrap();
        let raw = proposed.weights().map(|row| row.map(f64::from));
        let bank = Bank::new(&[Operator::projected(raw, 232).unwrap()]).unwrap();
        dense.set_layout(&layout, &bank).unwrap();
        adaptive.set_packing(frame % 2 == 0);
        let p = [frame % 3 - 1, 0, -1];
        for (c, v) in [(HEAT, 35000), (MOISTURE, 42000), (LIGHT, 60000)] {
            exact.deposit(p, c, v);
            adaptive.deposit(p, c, v);
            dense.deposit(p, c, v);
        }
        exact.step(&layout, &bank).unwrap();
        adaptive.step(&layout, &bank).unwrap();
        dense.step(&bank).unwrap();
        assert_eq!(compare(&exact, &dense, -16, 16), 0);
        compare(&adaptive, &dense, -16, 16);
        assert!(adaptive.bound() <= 128);
    }
}

#[test]
fn render_atlas_matches_sparse_samples_in_negative_and_cropped_regions() {
    let layout = layout();
    let bank = bank([0.25, 0.9, -0.3]);
    for packed in [true, false] {
        let mut world = Sparse::new(512);
        world.set_packing(packed);
        for _ in 0..6 {
            world.deposit_many([
                ([-9, -2, -1], LIGHT, 50000),
                ([0, 7, -8], HEAT, 34000),
                ([8, 8, 8], MOISTURE, 60000),
                ([512, 512, 512], LIGHT, 60000),
            ]);
            world.step(&layout, &bank).unwrap();
        }
        let mut atlas = RenderAtlas::default();
        let origin = [-16, -16, -16];
        let side = 32;
        world.render_atlas(origin, side, &mut atlas);
        assert_eq!(atlas.pages.len(), 64);
        assert!(atlas.values.len() / BRICK_VALUES <= world.resident());
        for z in 0..side {
            for y in 0..side {
                for x in 0..side {
                    let page = atlas.pages[((z / 8) * 4 + y / 8) * 4 + x / 8];
                    let local = ((z % 8 * 8 + y % 8) * 8 + x % 8) * 4;
                    let p = [origin[0] + x as i64, origin[1] + y as i64, origin[2] + z as i64];
                    for c in 0..4 {
                        let got =
                            if page == u32::MAX { 0 } else { atlas.values[page as usize * BRICK_VALUES + local + c] };
                        assert_eq!(got, world.sample(p, c));
                    }
                }
            }
        }
        world.render_atlas([1024; 3], 16, &mut atlas);
        assert_eq!(atlas.pages, [u32::MAX; 8]);
        assert!(atlas.values.is_empty());
    }
}
