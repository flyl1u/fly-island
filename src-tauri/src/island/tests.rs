use tauri::PhysicalPosition;

use super::geometry::*;
use super::glass::parse_hex_color;
use super::passthrough::{point_in_hover_bounds, point_in_island, point_in_notch};
use super::state::*;

fn state(mode: IslandMode, scale: f64, expanded_height: f64) -> IslandWindowState {
    IslandWindowState {
        mode,
        collapsed_scale: scale,
        expanded_scale: scale,
        expanded_height,
        ..IslandWindowState::default()
    }
}

#[test]
fn window_drag_requires_an_unlocked_island_and_an_allowed_expanded_gesture() {
    let mut island = IslandWindowState::default();
    assert!(island.can_start_drag(false));
    island.position_locked = true;
    assert!(!island.can_start_drag(false));
    island.mode = IslandMode::Expanded;
    assert!(!island.can_start_drag(true));
    island.position_locked = false;
    assert!(!island.can_start_drag(false));
    assert!(island.can_start_drag(true));
    island.mode = IslandMode::Collapsed;
    assert!(island.can_start_drag(false));
    island.is_tucked = true;
    assert!(!island.can_start_drag(false));
    island.is_tucked = false;
    island.is_dragging = true;
    assert!(!island.can_start_drag(false));
}

#[test]
fn an_edge_tuck_only_hits_the_strip_on_the_target_monitor() {
    let island = IslandWindowState { is_tucked: true, tuck_style: TuckStyle::Edge, ..IslandWindowState::default() };
    let scale = 1.5;
    let top = f64::from(-tucked_top_offset(island, scale));
    let x = STAGE_WINDOW_WIDTH * scale / 2.0;
    assert!(!point_in_island(island, scale, x, top - 1.0));
    assert!(point_in_island(island, scale, x, top + 1.0));
}

#[test]
fn top_docked_taskbar_pushes_island_below_the_work_area() {
    let monitor = (0, 0, 1920, 1080);
    assert_eq!(anchor_top_inset(0, top_taskbar_bottom(monitor, &[(0, 0, 1920, 48)])), 48);
    assert_eq!(anchor_top_inset(0, None), 0);
    assert_eq!(anchor_top_inset(-1080, Some(-1080)), 0);
    assert_eq!(anchor_top_inset(0, Some(-10)), 0);
    // A second monitor above the primary one, with its own top taskbar.
    let upper = (0, -1080, 1920, 1080);
    assert_eq!(anchor_top_inset(-1080, top_taskbar_bottom(upper, &[(0, -1080, 1920, -1032)])), 48);
}

#[test]
fn only_windows_taskbars_push_the_island_down() {
    let monitor = (0, 0, 1920, 1080);
    // A third-party app bar (MyDockFinder) never shows up among the taskbars, however
    // much of the work area it takes, so the island stays at the top.
    assert_eq!(anchor_top_inset(0, top_taskbar_bottom(monitor, &[])), 0);
    // Taskbars on the bottom or a side, or on another monitor, do not count.
    let others = [(0, 1032, 1920, 1080), (0, 0, 48, 1080), (1920, 0, 3840, 48), (-1920, 0, 0, 48)];
    assert_eq!(top_taskbar_bottom(monitor, &others), None);
    assert_eq!(top_taskbar_bottom((1920, 0, 1920, 1080), &others), Some(48));
}

#[test]
fn a_taskbar_snapshot_uses_only_the_current_reserved_top_space() {
    let monitor = (0, -1080, 1920, 1080);
    let top_bar = [(0, -1080, 1920, -1032)];
    assert_eq!(reserved_top_inset(monitor, -1080, &top_bar), 0);
    assert_eq!(reserved_top_inset(monitor, -1032, &top_bar), 48);
    assert_eq!(reserved_top_inset(monitor, -1020, &top_bar), 48);
    assert_eq!(reserved_top_inset(monitor, -1020, &[]), 0);
}

#[test]
fn custom_position_survives_tuck_and_reveal() {
    let mut custom = state(IslandMode::Collapsed, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT);
    custom.custom_position = Some(IslandPosition { x: 420, y: 180 });

    assert_eq!(resolve_stage_position(custom, 100, 12, -48), (420, 180));

    custom.is_tucked = true;
    assert_eq!(resolve_stage_position(custom, 100, 12, -48), (420, -48));

    custom.is_tucked = false;
    assert_eq!(resolve_stage_position(custom, 100, 12, -48), (420, 180));
}

#[test]
fn tucking_remembers_the_actual_normal_position_instead_of_stale_drag_coordinates() {
    for (x, top) in [(420, 0), (-1700, -1080), (2500, 72)] {
        let mut island = IslandWindowState {
            custom_position: Some(IslandPosition { x, y: top + 180 }),
            ..IslandWindowState::default()
        };
        // A non-drag OS move (or a just-snapped drop) changed the window, not its cached y.
        assert_eq!(resolve_stage_position(island, 100, top, top - 28).1, top + 180);
        island.custom_position = position_before_tuck(island, PhysicalPosition::new(x, top), None, 7);
        island.is_tucked = true;
        assert_eq!(resolve_stage_position(island, 100, top, top - 28), (x, top - 28));
        island.is_tucked = false;
        assert_eq!(resolve_stage_position(island, 100, top, top - 28), (x, top));
    }
}

#[test]
fn retucking_mid_reveal_keeps_the_slide_destination_and_floating_positions() {
    let island = IslandWindowState {
        custom_position: Some(IslandPosition { x: -900, y: 180 }),
        ..IslandWindowState::default()
    };
    let at = |y| Some(IslandPosition { x: -900, y });
    assert_eq!(position_before_tuck(island, PhysicalPosition::new(-900, 20), Some((7, (-900, 180))), 7), at(180));
    assert_eq!(position_before_tuck(island, PhysicalPosition::new(-900, 180), None, 7), at(180));
    assert_eq!(position_before_tuck(island, PhysicalPosition::new(-900, 180), Some((6, (-900, 20))), 7), at(180));
    assert_eq!(position_before_tuck(IslandWindowState::default(), PhysicalPosition::new(20, 20), None, 7), None);
}

#[test]
fn reveal_coordinates_do_not_scale_again_or_depend_on_stage_height() {
    for dpi in [1.0, 1.25, 1.5, 1.75] {
        for monitor_top in [-1080, 0, 300] {
          for top_inset in [0, (48.0_f64 * dpi).round() as i32] {
            let top = monitor_top + top_inset;
            for scale in [0.75, 1.0, 1.4] {
                for height in [220.0, 450.0, 800.0] {
                    for style in [TuckStyle::Edge, TuckStyle::Line, TuckStyle::Hidden] {
                        let mut island = IslandWindowState {
                            collapsed_scale: scale, expanded_scale: 1.2, expanded_height: height,
                            tuck_style: style, ..IslandWindowState::default()
                        };
                        let (normal_y, tucked_y) = stage_top_positions(island, monitor_top, top_inset, dpi);
                        assert_eq!(normal_y, top, "taskbar inset is already physical, not scaled twice");
                        assert_eq!(resolve_stage_position(island, -900, top, tucked_y), (-900, top));
                        island.is_tucked = true;
                        assert_eq!(resolve_stage_position(island, -900, top, tucked_y), (-900, tucked_y));
                        island.custom_position = Some(IslandPosition { x: -700, y: top });
                        island.is_tucked = false;
                        assert_eq!(resolve_stage_position(island, -900, top, tucked_y), (-700, top));
                        island.mode = IslandMode::Expanded;
                        island.notice_size = Some((520.0, 180.0));
                        assert_eq!(resolve_stage_position(island, -900, top, tucked_y), (-700, top));
                    }
                }
            }
          }
        }
    }
}

#[test]
fn notch_has_flat_top_and_rounded_bottom_at_all_scales() {
    for scale in [0.75, DEFAULT_COLLAPSED_SCALE, 1.0, 1.4, 2.1] {
        for mode in [IslandMode::Collapsed, IslandMode::Expanded] {
            let (width, height) = state(mode, scale, DEFAULT_EXPANDED_ISLAND_HEIGHT).active_size();
            let radius = mode.corner_radius() * scale;
            let contains = |x, y| point_in_notch(x, y, 80.0, 0.0, width, height, radius, 0.0, CornerShape::Round);

            assert!(contains(80.0, 0.0));
            assert!(contains(80.0 + width, 0.0));
            assert!(contains(80.0 + width / 2.0, height));
            assert!(!contains(80.0, height));
            assert!(!contains(80.0 + width, height));
            assert!(!contains(79.0, 0.0));
            assert!(!contains(80.0 + width / 2.0, height + 1.0));
        }
    }
}

#[test]
fn default_notch_stays_at_top_when_expanding() {
    for mode in [IslandMode::Collapsed, IslandMode::Expanded] {
        let state = state(mode, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT);
        assert_eq!(state.margin_y, 0.0);
        assert_eq!(resolve_stage_position(state, 550, 0, -28), (550, 0));
    }
}

#[test]
fn compact_messages_and_mail_reader_keep_the_correct_cursor_boundary() {
    for height in [MIN_EXPANDED_ISLAND_HEIGHT, 114.0, 144.0, 182.0, 244.0, 438.0, 450.0] {
        for scale in [0.75, 1.0, 1.4] {
            let (width, panel_height) = state(IslandMode::Expanded, scale, height).active_size();
            let contains = |y| {
                point_in_notch(
                    width / 2.0,
                    y,
                    0.0,
                    0.0,
                    width,
                    panel_height,
                    EXPANDED_RADIUS * scale,
                    0.0,
                    CornerShape::Round,
                )
            };
            assert!(contains(panel_height));
            assert!(!contains(panel_height + 1.0));
            assert_eq!(
                state(IslandMode::Collapsed, scale, height).active_size().1,
                COLLAPSED_ISLAND_HEIGHT * scale,
            );
        }
        let mut positioned = state(IslandMode::Expanded, 1.0, height);
        positioned.custom_position = Some(IslandPosition { x: 420, y: 180 });
        assert_eq!(resolve_stage_position(positioned, 100, 12, -48), (420, 180));
        positioned.is_tucked = true;
        assert_eq!(resolve_stage_position(positioned, 100, 12, -48), (420, -48));
    }
}

#[test]
fn detached_island_rounds_top_corners() {
    for mode in [IslandMode::Collapsed, IslandMode::Expanded] {
        let mut detached = state(mode, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT);
        assert_eq!(detached.top_corner_radius(), 0.0);
        detached.top_attached = false;
        assert!(detached.top_corner_radius() > 0.0);
        let (width, height) = detached.active_size();
        let contains = |x, y| {
            point_in_notch(
                x,
                y,
                80.0,
                0.0,
                width,
                height,
                mode.corner_radius(),
                detached.top_corner_radius(),
                CornerShape::Round,
            )
        };
        assert!(!contains(80.0, 0.0));
        assert!(!contains(80.0 + width, 0.0));
        assert!(contains(80.0 + width / 2.0, 0.0));
        assert!(!contains(79.0, 0.0));
        detached.top_attached = true;
        assert_eq!(detached.top_corner_radius(), 0.0);
    }
}

#[test]
fn custom_notch_dimensions_apply_to_hit_test_and_tuck_at_each_dpi() {
    let mut island = IslandWindowState {
        collapsed_width: 240.0,
        collapsed_height: 60.0,
        ..state(IslandMode::Collapsed, 1.25, DEFAULT_EXPANDED_ISLAND_HEIGHT)
    };
    let (width, height) = island.active_size();
    assert_eq!((width, height), (300.0, 75.0));
    for dpi in [1.0, 1.25, 1.5, 2.0] {
        let visible = height * dpi + f64::from(tucked_top_offset(island, dpi));
        assert!((visible - 10.0 * dpi).abs() <= 0.5);
        let hit = |x, y| point_in_notch(
            x, y, 0.0, 0.0, width * dpi, height * dpi,
            island.bottom_corner_radius() * island.active_scale() * dpi, 0.0, island.corner_shape,
        );
        assert!(hit(width * dpi / 2.0, height * dpi - 1.0));
        assert!(!hit(width * dpi / 2.0, height * dpi + 1.0));
        assert!(!hit(width * dpi + 1.0, 1.0));
    }
    island.mode = IslandMode::Expanded;
    assert_eq!(island.active_size(), (560.0 * 1.25, DEFAULT_EXPANDED_ISLAND_HEIGHT * 1.25));
}

#[test]
fn tucked_styles_keep_their_visible_height_and_only_capture_their_hot_zone() {
    assert_eq!(TuckStyle::from_value(None), TuckStyle::Edge);
    assert_eq!(TuckStyle::from_value(Some("invalid")), TuckStyle::Edge);
    for (name, style, zone_width, zone_height) in [
        ("edge", TuckStyle::Edge, 340.0, 10.0),
        ("line", TuckStyle::Line, 112.0, 10.0),
        ("hidden", TuckStyle::Hidden, 160.0, 6.0),
    ] {
        assert_eq!(TuckStyle::from_value(Some(name)), style);
        for dpi in [1.0, 1.25, 1.5] {
            for scale in [0.75, 1.0, 1.4] {
                for height in [26.0, 32.0, 38.0, 60.0] {
                    let island = IslandWindowState {
                        is_tucked: true, tuck_style: style, collapsed_height: height,
                        ..state(IslandMode::Collapsed, scale, DEFAULT_EXPANDED_ISLAND_HEIGHT)
                    };
                    let offset = tucked_top_offset(island, dpi);
                    let visible = if style == TuckStyle::Edge { 10.0 } else { zone_height * scale };
                    let slid = -((height * scale - visible).max(0.0) * dpi).round() as i32;
                    assert_eq!(offset, if style == TuckStyle::Line { 0 } else { slid });
                    let center = STAGE_WINDOW_WIDTH * dpi / 2.0;
                    let top = -f64::from(offset);
                    let hit = |x, y| point_in_island(island, dpi, x, y);
                    assert!(hit(center, top + visible * dpi / 2.0));
                    assert!(!hit(center + zone_width * scale * dpi / 2.0 + 1.0, top + 1.0));
                    assert!(!hit(center, top + visible * dpi + 1.0));
                    if style == TuckStyle::Line {
                        assert!(!hit(center + 60.0 * scale * dpi, top + 2.0 * scale * dpi));
                        assert!(!hit(center, top + 12.0 * scale * dpi));
                        assert!(hit(center + 52.0 * scale * dpi, top + 8.0 * scale * dpi));
                    }
                    if style != TuckStyle::Edge {
                        assert!(hit(center, top));
                        assert!(!hit(center, top - 1.0));
                        assert!(!hit(center + 100.0 * scale * dpi, top + 1.0));
                    }
                    // Styles never narrow the ordinary collapsed or expanded island.
                    for mode in [IslandMode::Collapsed, IslandMode::Expanded] {
                        let out = IslandWindowState { mode, is_tucked: false, ..island };
                        assert!(point_in_island(out, dpi, center + 100.0 * scale * dpi, 2.0));
                    }
                }
            }
        }
    }
}

#[test]
fn docked_island_does_not_capture_cursor_outside_its_sides() {
    for scale in [0.75, DEFAULT_COLLAPSED_SCALE, 1.0, 1.4, 2.1] {
        let width = COLLAPSED_ISLAND_WIDTH * scale;
        let contains = |x, y| {
            point_in_notch(
                x,
                y,
                80.0,
                0.0,
                width,
                COLLAPSED_ISLAND_HEIGHT * scale,
                COLLAPSED_RADIUS * scale,
                0.0,
                CornerShape::Round,
            )
        };
        assert!(contains(80.0, 0.0));
        assert!(contains(80.0 + width, 0.0));
        for y in [0.0, 3.0 * scale, 6.0 * scale] {
            assert!(!contains(79.0, y));
            assert!(!contains(81.0 + width, y));
        }
    }
}

#[test]
fn tuck_and_reveal_move_monotonically_between_physical_positions() {
    for (start, target) in [
        (
            PhysicalPosition::new(665, 0),
            PhysicalPosition::new(665, -32),
        ),
        (
            PhysicalPosition::new(-900, -32),
            PhysicalPosition::new(-900, 270),
        ),
    ] {
        assert_eq!(interpolate_stage_position(start, target, 0.0), start);
        assert_eq!(interpolate_stage_position(start, target, 1.0), target);
        let middle = interpolate_stage_position(start, target, 0.3);
        assert_ne!(middle, start);
        assert_ne!(middle, target);
        let mut last = start;
        for frame in 1..=40 {
            let current = interpolate_stage_position(start, target, frame as f64 / 40.0);
            assert_eq!(current.x, start.x);
            if target.y < start.y {
                assert!(current.y <= last.y && current.y >= target.y);
            } else {
                assert!(current.y >= last.y && current.y <= target.y);
            }
            last = current;
        }
    }
}

#[test]
fn hex_tint_parser_rejects_invalid_values() {
    assert_eq!(parse_hex_color("#101013"), Some((16, 16, 19)));
    assert_eq!(parse_hex_color("101013"), None);
    assert_eq!(parse_hex_color("#xyzxyz"), None);
}

#[test]
fn corner_radius_setting_scales_every_hit_test_radius() {
    let mut expanded = state(IslandMode::Expanded, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT);
    let mut collapsed = state(IslandMode::Collapsed, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT);
    expanded.top_attached = false;
    collapsed.top_attached = false;
    assert_eq!(expanded.bottom_corner_radius(), EXPANDED_RADIUS);
    assert_eq!(collapsed.bottom_corner_radius(), COLLAPSED_RADIUS);
    // Floating, the top corners match the bottom ones.
    assert_eq!(expanded.top_corner_radius(), EXPANDED_RADIUS);
    assert_eq!(collapsed.top_corner_radius(), COLLAPSED_RADIUS);

    expanded.corner_radius = 20.0;
    collapsed.corner_radius = 20.0;
    assert_eq!(expanded.bottom_corner_radius(), 20.0);
    assert!((collapsed.bottom_corner_radius() - COLLAPSED_RADIUS * 20.0 / 30.0).abs() < 1e-9);
    assert_eq!(expanded.top_corner_radius(), 20.0);
    assert!((collapsed.top_corner_radius() - COLLAPSED_RADIUS * 20.0 / 30.0).abs() < 1e-9);
}

#[test]
fn squircle_corners_take_the_area_css_draws_beyond_a_circle() {
    // A 100 x 60 island at the top edge with 30px bottom corners. The point sits on the
    // bottom-left corner's diagonal, 1.08 r from the corner's centre: past the circle (r),
    // inside the squircle, which meets the diagonal at 2^(1/2 - 1/n) r, about 1.125 r for
    // n = 2^1.6.
    let r = 30.0;
    let along_axis = 1.08 * r * std::f64::consts::FRAC_1_SQRT_2;
    let (x, y) = (r - along_axis, 60.0 - r + along_axis);
    let contains = |shape| point_in_notch(x, y, 0.0, 0.0, 100.0, 60.0, r, 0.0, shape);
    assert!(!contains(CornerShape::Round));
    assert!(contains(CornerShape::Squircle));
    // The very corner stays outside both.
    for shape in [CornerShape::Round, CornerShape::Squircle] {
        assert!(!point_in_notch(0.5, 59.5, 0.0, 0.0, 100.0, 60.0, r, 0.0, shape));
        assert!(point_in_notch(50.0, 59.5, 0.0, 0.0, 100.0, 60.0, r, 0.0, shape));
    }
    assert_eq!(CornerShape::from_value("squircle"), Some(CornerShape::Squircle));
    assert_eq!(CornerShape::from_value("round"), Some(CornerShape::Round));
    assert_eq!(CornerShape::from_value("bevel"), None);
}

#[test]
fn an_update_heading_where_the_slide_ends_lets_it_finish() {
    let running = Some((7, (900, 12)));
    // Opening the panel mid-slide: same place, no animation of its own.
    assert!(continues_slide(running, 7, (900, 12), false));
    // Anything else takes over: another place, an animated tuck, or a slide another
    // update (a drag, a reset) already stopped.
    assert!(!continues_slide(running, 7, (900, -24), false));
    assert!(!continues_slide(running, 7, (900, 12), true));
    assert!(!continues_slide(running, 8, (900, 12), false));
    assert!(!continues_slide(None, 7, (900, 12), false));
}

#[test]
fn the_island_follows_only_when_asked_and_only_while_collapsed() {
    use super::follow::may_move;
    use super::geometry::contains;
    assert_eq!(MonitorFollow::from_value("cursor"), Some(MonitorFollow::Cursor));
    assert_eq!(MonitorFollow::from_value("foreground"), Some(MonitorFollow::Foreground));
    assert_eq!(MonitorFollow::from_value("primary"), Some(MonitorFollow::Primary));
    assert_eq!(MonitorFollow::from_value("all"), None);
    assert_eq!(IslandWindowState::default().monitor_follow, MonitorFollow::Primary);

    // A second monitor left of the primary one, with negative coordinates.
    let left = (-1920, 0, 1920, 1080);
    assert!(contains(left, (-1, 0)) && contains(left, (-1920, 1079)));
    assert!(!contains(left, (0, 0)) && !contains(left, (-100, 1080)));

    let mut collapsed = state(IslandMode::Collapsed, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT);
    assert!(may_move(collapsed));
    collapsed.is_tucked = true;
    assert!(may_move(collapsed), "a tucked island follows too");
    collapsed.is_dragging = true;
    assert!(!may_move(collapsed));
    assert!(!may_move(state(IslandMode::Expanded, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT)), "an open panel stays under the pointer");
}

#[test]
fn morphing_tucks_anchor_to_each_work_area_and_restore_floating_positions() {
    // Hidden slides the window instead (see tucked_styles_keep_their_visible_height_...).
    for style in [TuckStyle::Line] {
        for top in [-1080, 0, 48] {
            let mut island = IslandWindowState { tuck_style: style, ..IslandWindowState::default() };
            let normal = resolve_stage_position(island, -900, top, top);
            island.is_tucked = true;
            assert_eq!(tucked_top_offset(island, 1.5), 0);
            assert_eq!(resolve_stage_position(island, -900, top, top), normal);
            island.custom_position = Some(IslandPosition { x: -500, y: top + 180 });
            assert_eq!(resolve_stage_position(island, -900, top, top), (-500, top));
            island.is_tucked = false;
            for mode in [IslandMode::Collapsed, IslandMode::Expanded] {
                island.mode = mode;
                assert_eq!(resolve_stage_position(island, -900, top, top), (-500, top + 180));
            }
        }
    }
}

#[test]
fn edge_tuck_leaves_the_chosen_strip_on_screen() {
    let mut island = IslandWindowState { tuck_style: TuckStyle::Edge, collapsed_scale: 1.0, ..IslandWindowState::default() };
    let height = island.collapsed_height;
    assert_eq!(tucked_top_offset(island, 1.0), -((height - 10.0).round() as i32), "10px by default, as before");
    island.tuck_edge_height = 4.0;
    assert_eq!(tucked_top_offset(island, 2.0), -(((height - 4.0) * 2.0).round() as i32));
}

#[test]
fn a_grown_message_preview_sets_the_hit_area_within_the_stage_and_game_previews_pass_clicks() {
    let mut island = state(IslandMode::Collapsed, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT);
    island.notice_size = notice_size_within_stage(Some(520.0), Some(180.0), 1.0);
    assert_eq!(island.active_size(), (520.0, 180.0));
    // Inside the grown box, below where the plain collapsed bar ends.
    assert!(point_in_island(island, 1.0, 410.0, 120.0));
    island.click_through = true;
    assert!(!point_in_island(island, 1.0, 410.0, 120.0));
    // Expanded, the page's size again.
    island.mode = IslandMode::Expanded;
    assert_eq!(island.active_size().0, EXPANDED_ISLAND_WIDTH);
    // Limits: the stage at the scale, never below the smallest bar, and both sides or none.
    let (width, height) = notice_size_within_stage(Some(2000.0), Some(2000.0), 1.4).unwrap_or_default();
    assert!(width * 1.4 <= STAGE_WINDOW_WIDTH && height * 1.4 <= STAGE_WINDOW_HEIGHT);
    assert_eq!(notice_size_within_stage(Some(10.0), Some(10.0), 1.0), Some((MIN_COLLAPSED_ISLAND_WIDTH, MIN_COLLAPSED_ISLAND_HEIGHT)));
    assert_eq!(notice_size_within_stage(Some(400.0), None, 1.0), None);
    assert_eq!(notice_size_within_stage(Some(f64::NAN), Some(80.0), 1.0), None);
}

#[test]
fn collapsed_corners_follow_their_own_setting_once_sent() {
    let mut state = IslandWindowState { mode: IslandMode::Collapsed, corner_radius: 42.0, ..IslandWindowState::default() };
    // An older front end sends no collapsed radius: the old 12 / 30 ratio stays.
    assert!((state.bottom_corner_radius() - 16.8).abs() < 1e-9);
    state.collapsed_corner_radius = Some(8.0);
    assert_eq!(state.bottom_corner_radius(), 8.0);
    state.mode = IslandMode::Expanded;
    assert_eq!(state.bottom_corner_radius(), 42.0, "the open island keeps the open radius");
}

#[test]
fn collapsed_bar_takes_clicks_in_its_corners_and_just_beside_it() {
    for dpi in [1.0, 1.25, 1.5, 2.0] {
        let island = IslandWindowState { collapsed_height: 38.0, ..state(IslandMode::Collapsed, 1.0, DEFAULT_EXPANDED_ISLAND_HEIGHT) };
        let (width, height) = island.active_size();
        let left = (STAGE_WINDOW_WIDTH - width) / 2.0 * dpi;
        let right = left + width * dpi;
        let bottom = height * dpi;
        // The bottom corners, where the first and last buttons sit.
        assert!(point_in_island(island, dpi, left + 1.0, bottom - 1.0));
        assert!(point_in_island(island, dpi, right - 1.0, bottom - 1.0));
        // A few px outside the sides still counts; further out passes through.
        assert!(point_in_island(island, dpi, left - 3.0 * dpi, bottom / 2.0));
        assert!(!point_in_island(island, dpi, left - 6.0 * dpi, bottom / 2.0));
        assert!(!point_in_island(island, dpi, right + 6.0 * dpi, bottom / 2.0));
        assert!(!point_in_island(island, dpi, left + width * dpi / 2.0, bottom + 1.0));
    }
}

#[test]
fn expanded_hover_covers_the_button_edges_but_not_the_surrounding_stage() {
    for dpi in [1.0, 1.25, 1.75] {
        let size = (560.0 * 0.85, 440.0 * 0.85);
        let left = (STAGE_WINDOW_WIDTH - size.0) * dpi / 2.0;
        let bottom = size.1 * dpi;
        assert!(point_in_hover_bounds(size, dpi, left - 6.0 * dpi, bottom));
        assert!(!point_in_hover_bounds(size, dpi, left - 10.0 * dpi, bottom));
        assert!(!point_in_hover_bounds(size, dpi, left + 20.0 * dpi, bottom + 10.0 * dpi));
        // A wider collapsed bar can still be visible on the opening spring.
        let original = (720.0 * 1.4, 38.0 * 1.4);
        assert!(point_in_hover_bounds(original, dpi, left - 12.0 * dpi, 20.0 * dpi));
        assert!(!point_in_hover_bounds(size, dpi, left - 12.0 * dpi, 20.0 * dpi));
    }
}

#[test]
fn only_the_current_generations_slide_counts_as_animating() {
    // The cursor loop holds hover-leave while the stage slides out from under a still cursor;
    // a superseded slide (older generation) must not hold it forever.
    assert!(!slide_in_progress(None, 3));
    assert!(slide_in_progress(Some((3, (10, 0))), 3));
    assert!(!slide_in_progress(Some((2, (10, 0))), 3));
}

mod corridor_tests {
    use super::super::corridor::*;
    use super::super::state::*;

    fn line_state(scale: f64) -> IslandWindowState {
        IslandWindowState { is_tucked: true, tuck_style: TuckStyle::Line, collapsed_scale: scale, ..IslandWindowState::default() }
    }

    /// Window left/top in physical px for a stage of `STAGE_WINDOW_WIDTH` at `dpi`.
    fn untucked(state: IslandWindowState) -> IslandWindowState {
        IslandWindowState { is_tucked: false, ..state }
    }

    #[test]
    fn corridor_spans_both_widths_and_the_gap_at_any_dpi() {
        for dpi in [1.0, 1.25, 1.5, 2.0] {
            let tucked = line_state(1.0);
            let hot = tucked_hot_rect(tucked, 0.0, 0.0, dpi);
            let island = island_rect(untucked(tucked), 0.0, 200.0 * dpi, dpi);
            let corridor = corridor_rect(hot, island).expect("island is far below the line");
            assert_eq!(corridor.top, hot.top);
            assert!(corridor.bottom >= island.top);
            assert_eq!(corridor.left, hot.left.min(island.left));
            assert_eq!(corridor.right, hot.right.max(island.right));
        }
    }

    #[test]
    fn no_corridor_when_the_island_is_at_the_top() {
        let tucked = line_state(1.0);
        let hot = tucked_hot_rect(tucked, 0.0, 0.0, 1.0);
        let island = island_rect(untucked(tucked), 0.0, 0.0, 1.0);
        assert!(corridor_rect(hot, island).is_none());
    }

    #[test]
    fn negative_monitor_coordinates_work_the_same() {
        // A monitor left of and above the primary one.
        let tucked = line_state(1.0);
        let (left, top) = (-2000.0, -1080.0);
        let hot = tucked_hot_rect(tucked, left, top, 1.0);
        let island = island_rect(untucked(tucked), left + 40.0, top + 300.0, 1.0);
        let corridor = corridor_rect(hot, island).expect("gap");
        let middle_y = (hot.bottom + island.top) / 2.0;
        assert!(corridor.contains((hot.left + hot.right) / 2.0, middle_y));
        assert!(!corridor.contains(corridor.right + 5.0, middle_y));
    }

    #[test]
    fn corridor_lives_from_hover_on_the_line_until_the_island_is_entered() {
        let tucked = line_state(1.0);
        let mut tracker = PeekCorridor::default();
        let hot = tucked_hot_rect(tucked, 0.0, 0.0, 1.0);
        let cursor = ((hot.left + hot.right) / 2.0, hot.top + 2.0);
        // On the line, tucked: arms.
        assert_eq!(tracker.observe(tucked, (0.0, 0.0), 1.0, cursor, true), (false, CorridorChange::None));
        // The island slid to y=200; the cursor is over neither, but in the corridor.
        let out = untucked(tucked);
        assert_eq!(tracker.observe(out, (0.0, 200.0), 1.0, cursor, false), (true, CorridorChange::Started));
        assert_eq!(tracker.observe(out, (0.0, 200.0), 1.0, cursor, false), (true, CorridorChange::None));
        // The cursor enters the island: the corridor ends and the normal test applies.
        let inside = (cursor.0, 215.0);
        assert_eq!(tracker.observe(out, (0.0, 200.0), 1.0, inside, true), (false, CorridorChange::EndedEntered));
        // Back in the gap now: no corridor any more, so the island is left.
        assert_eq!(tracker.observe(out, (0.0, 200.0), 1.0, cursor, false), (false, CorridorChange::None));
    }

    #[test]
    fn leaving_the_corridor_sideways_ends_it_and_tucking_clears_it() {
        let tucked = line_state(1.0);
        let mut tracker = PeekCorridor::default();
        let hot = tucked_hot_rect(tucked, 0.0, 0.0, 1.0);
        let cursor = ((hot.left + hot.right) / 2.0, hot.top + 2.0);
        tracker.observe(tucked, (0.0, 0.0), 1.0, cursor, true);
        let out = untucked(tucked);
        tracker.observe(out, (0.0, 200.0), 1.0, cursor, false);
        assert_eq!(tracker.observe(out, (0.0, 200.0), 1.0, (-500.0, 100.0), false), (false, CorridorChange::EndedLeft));
        // A peek that did not start on the line (message) never gets a corridor.
        let mut tracker = PeekCorridor::default();
        tracker.observe(tucked, (0.0, 0.0), 1.0, (-500.0, 100.0), false);
        assert_eq!(tracker.observe(out, (0.0, 200.0), 1.0, cursor, false), (false, CorridorChange::None));
    }
}
