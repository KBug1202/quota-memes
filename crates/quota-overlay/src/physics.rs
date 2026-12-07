use quota_core::models::CatalogItem;
use rand::Rng;

#[derive(Debug, Clone)]
pub struct RainParticle {
    pub item: CatalogItem,
    pub batch_count: u32,
    pub start_y: f64,
    pub x: f64,
    pub y: f64,
    pub vx: f64,
    pub vy: f64,
    pub angle: f64,
    pub ang_vel: f64,
    pub radius: f64,
    pub bounces: u32,
    pub alpha: f64,
    pub age_ms: f64,
}

/// Partition `spawn_count` into visual rain batches:
/// - `[50]` repeated `min(fifties, 20)` when `rem >= 100`
/// - `[10]` repeated `min(tens, 20)` when `rem >= 20`
/// - `[1]`  repeated `min(rem, 24)`
pub fn plan_batches(spawn_count: u32) -> Vec<u32> {
    if spawn_count == 0 {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut rem = spawn_count;
    if rem >= 100 {
        let fifties = rem / 50;
        let count = fifties.min(20) as usize;
        out.extend(std::iter::repeat_n(50, count));
        rem -= fifties * 50;
    }
    if rem >= 20 {
        let tens = rem / 10;
        let count = tens.min(20) as usize;
        out.extend(std::iter::repeat_n(10, count));
        rem -= tens * 10;
    }
    let ones = rem.min(24) as usize;
    out.extend(std::iter::repeat_n(1, ones));
    out
}

/// Spawn a new rain particle with gentle inward arc from whichever horizontal half the icon sits on.
pub fn spawn_particle(
    item: CatalogItem,
    batch_count: u32,
    origin_x: f64,
    origin_y: f64,
    width: f64,
    height: f64,
    fall_distance_px: u32,
) -> RainParticle {
    let mut rng = rand::thread_rng();
    let radius = if batch_count >= 50 {
        30.0
    } else if batch_count >= 10 {
        26.0
    } else {
        20.0
    };
    let max_x = (width - radius).max(radius);
    let max_y = (height - radius).max(radius);
    let sx = (origin_x + rng.gen_range(-18.0..=18.0)).clamp(radius, max_x);
    let sy = origin_y.clamp(radius, max_y);
    let vx_dir = if sx > width * 0.5 { -1.0 } else { 1.0 };
    let vx = vx_dir * rng.gen_range(45.0..=180.0);
    let vy = if fall_distance_px == 0 {
        rng.gen_range(-220.0..=-90.0)
    } else {
        rng.gen_range(-90.0..=-20.0)
    };
    RainParticle {
        item,
        batch_count,
        start_y: sy,
        x: sx,
        y: sy,
        vx,
        vy,
        angle: rng.gen_range(-0.3..=0.3),
        ang_vel: rng.gen_range(-4.0..=4.0),
        radius,
        bounces: 0,
        alpha: 1.0,
        age_ms: 0.0,
    }
}

/// Spawn a full-screen rain particle cascading from the top edge of the currently focused monitor.
pub fn spawn_screen_particle(
    item: CatalogItem,
    batch_count: u32,
    width: f64,
    height: f64,
    fall_distance_px: u32,
) -> RainParticle {
    let mut rng = rand::thread_rng();
    let radius = if batch_count >= 50 {
        30.0
    } else if batch_count >= 10 {
        26.0
    } else {
        20.0
    };
    let min_x = (width * 0.10).max(radius);
    let max_x = (width * 0.90).min(width - radius).max(min_x);
    let sx = if max_x > min_x {
        rng.gen_range(min_x..=max_x)
    } else {
        min_x
    };
    let sy = (radius + 14.0).min((height - radius).max(radius));
    let vx = rng.gen_range(-85.0..=85.0);
    let vy = if fall_distance_px == 0 {
        rng.gen_range(40.0..=160.0)
    } else {
        rng.gen_range(20.0..=110.0)
    };
    RainParticle {
        item,
        batch_count,
        start_y: sy,
        x: sx,
        y: sy,
        vx,
        vy,
        angle: rng.gen_range(-0.35..=0.35),
        ang_vel: rng.gen_range(-4.0..=4.0),
        radius,
        bounces: 0,
        alpha: 1.0,
        age_ms: 0.0,
    }
}

/// Advance all rain particles by `dt` seconds.
/// Returns the `batch_count` of each particle that bounced off the floor this step (for Foley bounce audio).
pub fn step_particles(
    particles: &mut Vec<RainParticle>,
    dt: f64,
    width: f64,
    height: f64,
    fall_distance_px: u32,
) -> Vec<u32> {
    let gravity = if fall_distance_px == 0 { 1100.0 } else { 780.0 };
    let mut bounced_batches = Vec::new();

    particles.retain_mut(|p| {
        p.age_ms += dt * 1000.0;
        p.vy += gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.angle += p.ang_vel * dt;

        if p.x < p.radius {
            p.x = p.radius;
            p.vx = p.vx.abs() * 0.6;
        } else if p.x > width - p.radius {
            p.x = width - p.radius;
            p.vx = -p.vx.abs() * 0.6;
        }

        if fall_distance_px > 0 {
            let fall_px = fall_distance_px as f64;
            let fallen = (p.y - p.start_y).max(0.0);
            let fade_start = fall_px * 0.5;
            if fallen >= fade_start {
                let span = (fall_px - fade_start).max(1.0);
                p.alpha = (1.0 - (fallen - fade_start) / span).max(0.0);
            }
            if p.y > height - p.radius {
                p.alpha = 0.0;
            }
        } else {
            let floor_y = height - p.radius - 6.0;
            if p.y >= floor_y {
                p.y = floor_y;
                if p.vy.abs() > 110.0 {
                    p.vy = -p.vy.abs() * 0.54;
                    p.vx *= 0.85;
                    p.ang_vel *= 0.8;
                    p.bounces += 1;
                    bounced_batches.push(p.batch_count);
                } else {
                    p.vy = 0.0;
                    p.vx *= 0.88;
                }
            }
            if p.age_ms > 2400.0 {
                p.alpha = (1.0 - (p.age_ms - 2400.0) / 750.0).max(0.0);
            }
        }

        p.alpha > 0.02 && p.age_ms < 3600.0
    });

    bounced_batches
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dummy_item() -> CatalogItem {
        CatalogItem {
            id: "pho-viet".to_string(),
            name: "Pho".to_string(),
            price_usd: 2.2,
            ..Default::default()
        }
    }

    #[test]
    fn plan_batches_matches_python_exact_caps() {
        assert_eq!(plan_batches(0), Vec::<u32>::new());
        assert_eq!(plan_batches(1), vec![1]);
        assert_eq!(plan_batches(19), vec![1; 19]);
        assert_eq!(plan_batches(20), vec![10, 10]);
        assert_eq!(plan_batches(35), vec![10, 10, 10, 1, 1, 1, 1, 1]);
        assert_eq!(plan_batches(100), vec![50, 50]);
        assert_eq!(plan_batches(125), vec![50, 50, 10, 10, 1, 1, 1, 1, 1]);
        // Cap fifties at 20 even when spawn_count is huge
        let huge = plan_batches(5000);
        assert_eq!(huge.len(), 20);
        assert!(huge.iter().all(|&b| b == 50));
    }

    #[test]
    fn step_particles_floor_bounce_and_rest() {
        let mut particles = vec![RainParticle {
            item: dummy_item(),
            batch_count: 10,
            start_y: 50.0,
            x: 200.0,
            y: 370.0,
            vx: 100.0,
            vy: 300.0,
            angle: 0.0,
            ang_vel: 2.0,
            radius: 26.0,
            bounces: 0,
            alpha: 1.0,
            age_ms: 0.0,
        }];
        let bounced = step_particles(&mut particles, 0.02, 400.0, 400.0, 0);
        assert_eq!(bounced, vec![10]);
        assert_eq!(particles.len(), 1);
        assert_eq!(particles[0].bounces, 1);
        assert!(particles[0].vy < 0.0, "vy should invert after floor bounce");
        assert!((particles[0].vx - 85.0).abs() < 1e-6);
    }

    #[test]
    fn step_particles_mid_air_fade_with_fall_distance() {
        let mut particles = vec![RainParticle {
            item: dummy_item(),
            batch_count: 1,
            start_y: 100.0,
            x: 150.0,
            y: 220.0,
            vx: 0.0,
            vy: 100.0,
            angle: 0.0,
            ang_vel: 0.0,
            radius: 20.0,
            bounces: 0,
            alpha: 1.0,
            age_ms: 0.0,
        }];
        // fall_distance_px = 160 -> fade_start = 80; at y ~ 222, fallen = 122 -> alpha ~ 0.475
        let bounced = step_particles(&mut particles, 0.02, 400.0, 600.0, 160);
        assert!(bounced.is_empty());
        assert_eq!(particles.len(), 1);
        assert!(particles[0].alpha < 0.6 && particles[0].alpha > 0.3);

        // Push past full fall distance -> should fade out and be removed
        particles[0].y = 265.0;
        let _ = step_particles(&mut particles, 0.02, 400.0, 600.0, 160);
        assert!(particles.is_empty());
    }

    #[test]
    fn step_particles_side_wall_bounce_and_expiry() {
        let mut particles = vec![RainParticle {
            item: dummy_item(),
            batch_count: 1,
            start_y: 50.0,
            x: 15.0,
            y: 100.0,
            vx: -100.0,
            vy: 0.0,
            angle: 0.0,
            ang_vel: 0.0,
            radius: 20.0,
            bounces: 0,
            alpha: 1.0,
            age_ms: 2800.0,
        }];
        let _ = step_particles(&mut particles, 0.016, 400.0, 400.0, 0);
        assert_eq!(particles.len(), 1);
        assert_eq!(particles[0].x, 20.0);
        assert!((particles[0].vx - 60.0).abs() < 1e-6);
        assert!(particles[0].alpha < 0.5);

        // Expire past 3600ms
        particles[0].age_ms = 3600.0;
        let _ = step_particles(&mut particles, 0.016, 400.0, 400.0, 0);
        assert!(particles.is_empty());
    }

    #[test]
    fn spawn_screen_particle_starts_near_top_within_monitor_bounds() {
        for _ in 0..20 {
            let p = spawn_screen_particle(dummy_item(), 1, 1920.0, 1080.0, 0);
            assert!(p.x >= p.radius && p.x <= 1920.0 - p.radius);
            assert!(p.y >= p.radius && p.y <= 80.0);
            assert!(p.vy > 0.0);
        }
    }
}
