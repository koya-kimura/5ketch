/**
 * Small DOM-free circle physics for the gallery scene.
 * Bodies are solid 2D discs: linear + angular impulses, Coulomb friction,
 * gravity, a bottom floor and optional side walls.
 */

export const CIRCLE_MASK_RATIO = 0.8;
export const CIRCLE_RADIUS_RATIO = CIRCLE_MASK_RATIO / 2;
export const LINE_RADIUS = 2;
/** Five discrete circle sizes (box sizes; the visible circle is 80%). */
export const FALL_SIZE_LEVELS = [50, 78, 114, 160, 220] as const;

export interface PhysicsParams {
  gravity: number;
  bounce: number;
  friction: number;
  spin: number;
  lines: number;
  spread: number;
  kick: number;
  sizePow: number;
  walls: number;
}

export interface PhysicsLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const DEFAULT_PHYSICS_PARAMS: PhysicsParams = {
  gravity: 1700,
  bounce: 0.4,
  friction: 0.22,
  spin: 2.4,
  lines: 5,
  spread: 0.6,
  kick: 70,
  sizePow: 2,
  walls: 0,
};

export interface PhysicsBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  radius: number;
  mass: number;
  invMass: number;
  invInertia: number;
  angle: number;
  spin: number;
  active: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Pick one of the five size tiers using pow(random, power).
 * power > 1 biases toward smaller circles; power = 1 is uniform; power < 1 favors large.
 */
export function randomFallSize(rng: () => number = Math.random, power = DEFAULT_PHYSICS_PARAMS.sizePow): number {
  const p = Number.isFinite(power) ? Math.max(0.05, power) : 1;
  const u = Math.max(0, Math.min(1, rng()));
  const t = Math.max(0, Math.min(0.999999, Math.pow(u, p)));
  const index = Math.min(FALL_SIZE_LEVELS.length - 1, Math.floor(t * FALL_SIZE_LEVELS.length));
  return FALL_SIZE_LEVELS[index];
}

export function createBody(
  size: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  angle: number,
  spin: number,
): PhysicsBody {
  const radius = size * CIRCLE_RADIUS_RATIO;
  const mass = Math.PI * radius * radius;
  const inertia = 0.5 * mass * radius * radius;
  return {
    x,
    y,
    vx,
    vy,
    size,
    radius,
    mass,
    invMass: 1 / mass,
    invInertia: 1 / inertia,
    angle,
    spin,
    active: true,
  };
}

/**
 * Integrate one frame. Bodies use circle collision so the collision circle
 * matches the masked thumbnail (80% diameter). Tangential impulses spin the
 * discs; friction and restitution come from `params`.
 */
export function stepPhysics(
  bodies: PhysicsBody[],
  dt: number,
  width: number,
  height: number,
  params: PhysicsParams = DEFAULT_PHYSICS_PARAMS,
  lines: PhysicsLine[] = [],
): void {
  if (!(dt > 0)) return;
  const step = Math.min(dt, 0.033);
  const gravity = Number.isFinite(params.gravity) ? params.gravity : DEFAULT_PHYSICS_PARAMS.gravity;
  const bounce = clamp(Number.isFinite(params.bounce) ? params.bounce : DEFAULT_PHYSICS_PARAMS.bounce, 0, 0.98);
  const friction = clamp(Number.isFinite(params.friction) ? params.friction : DEFAULT_PHYSICS_PARAMS.friction, 0, 1);
  const walls = params.walls >= 0.5;

  // 1. Integrate motion.
  for (const body of bodies) {
    if (!body.active) continue;
    body.vy += gravity * step;
    body.x += body.vx * step;
    body.y += body.vy * step;
    body.angle += body.spin * step;
    body.vx *= 0.9995;
  }

  // 2. Circle-circle contacts (two relaxation passes).
  for (let iteration = 0; iteration < 2; iteration += 1) {
    for (let i = 0; i < bodies.length; i += 1) {
      const a = bodies[i];
      if (!a.active) continue;
      for (let j = i + 1; j < bodies.length; j += 1) {
        const b = bodies[j];
        if (!b.active) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDist * minDist) continue;
        let dist = Math.sqrt(distSq);
        if (dist < 0.001) {
          dx = 0;
          dy = 1;
          dist = 1;
        }
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        const invSum = a.invMass + b.invMass;
        if (invSum <= 0) continue;

        // Positional correction.
        const push = (overlap * 0.82) / invSum;
        a.x -= nx * push * a.invMass;
        a.y -= ny * push * a.invMass;
        b.x += nx * push * b.invMass;
        b.y += ny * push * b.invMass;

        // Contact offsets from each center.
        const raX = nx * a.radius;
        const raY = ny * a.radius;
        const rbX = -nx * b.radius;
        const rbY = -ny * b.radius;

        // Relative velocity at the contact point (B relative to A), including spin.
        let vaX = a.vx - a.spin * raY;
        let vaY = a.vy + a.spin * raX;
        let vbX = b.vx - b.spin * rbY;
        let vbY = b.vy + b.spin * rbX;
        let rvx = vbX - vaX;
        let rvy = vbY - vaY;
        const velNormal = rvx * nx + rvy * ny;
        if (velNormal >= 0) continue;

        // Normal impulse (through centers; no angular term).
        const normalImpulse = (-(1 + bounce) * velNormal) / invSum;
        a.vx -= normalImpulse * a.invMass * nx;
        a.vy -= normalImpulse * a.invMass * ny;
        b.vx += normalImpulse * b.invMass * nx;
        b.vy += normalImpulse * b.invMass * ny;

        // Tangential friction impulse including the rotational inertia term.
        vaX = a.vx - a.spin * raY;
        vaY = a.vy + a.spin * raX;
        vbX = b.vx - b.spin * rbY;
        vbY = b.vy + b.spin * rbX;
        rvx = vbX - vaX;
        rvy = vbY - vaY;
        const tx = -ny;
        const ty = nx;
        const velTangent = rvx * tx + rvy * ty;
        const angularTermA = a.radius * a.radius * a.invInertia;
        const angularTermB = b.radius * b.radius * b.invInertia;
        const tangentMass = invSum + angularTermA + angularTermB;
        let tangentImpulse = -velTangent / tangentMass;
        const maxFriction = friction * Math.abs(normalImpulse);
        tangentImpulse = clamp(tangentImpulse, -maxFriction, maxFriction);

        a.vx -= tangentImpulse * a.invMass * tx;
        a.vy -= tangentImpulse * a.invMass * ty;
        b.vx += tangentImpulse * b.invMass * tx;
        b.vy += tangentImpulse * b.invMass * ty;
        a.spin -= tangentImpulse * a.radius * a.invInertia;
        b.spin -= tangentImpulse * b.radius * b.invInertia;
      }
    }
  }

  // 3. Static line segments (ramps/pegs) as finite capsules.
  if (lines.length > 0) {
    for (let pass = 0; pass < 2; pass += 1) {
      for (const body of bodies) {
        if (!body.active) continue;
        for (const line of lines) {
          const abx = line.x2 - line.x1;
          const aby = line.y2 - line.y1;
          const lengthSq = abx * abx + aby * aby;
          if (lengthSq <= 0.0001) continue;
          const t = clamp(((body.x - line.x1) * abx + (body.y - line.y1) * aby) / lengthSq, 0, 1);
          const cx = line.x1 + abx * t;
          const cy = line.y1 + aby * t;
          let dx = body.x - cx;
          let dy = body.y - cy;
          const minDist = body.radius + LINE_RADIUS;
          const distSq = dx * dx + dy * dy;
          if (distSq >= minDist * minDist) continue;
          let dist = Math.sqrt(distSq);
          if (dist < 0.001) {
            // Degenerate: push along the line's normal.
            const len = Math.sqrt(lengthSq);
            dx = -aby / len;
            dy = abx / len;
            dist = 1;
          } else {
            dx /= dist;
            dy /= dist;
          }
          const nx = dx;
          const ny = dy;
          body.x += nx * (minDist - dist);
          body.y += ny * (minDist - dist);

          // Contact point relative to center (from center toward the line).
          const rx = -nx * body.radius;
          const ry = -ny * body.radius;
          const vcx = body.vx - body.spin * ry;
          const vcy = body.vy + body.spin * rx;
          const velNormal = vcx * nx + vcy * ny;
          if (velNormal >= 0) continue;

          const deltaNormal = -(1 + bounce) * velNormal;
          body.vx += deltaNormal * nx;
          body.vy += deltaNormal * ny;

          const vcx2 = body.vx - body.spin * ry;
          const vcy2 = body.vy + body.spin * rx;
          const tx = -ny;
          const ty = nx;
          const velTangent = vcx2 * tx + vcy2 * ty;
          const tangentMass = body.invMass + body.radius * body.radius * body.invInertia;
          let tangentImpulse = -velTangent / tangentMass;
          const normalImpulse = deltaNormal / Math.max(body.invMass, 1e-9);
          const maxFriction = friction * Math.abs(normalImpulse);
          tangentImpulse = clamp(tangentImpulse, -maxFriction, maxFriction);
          body.vx += tangentImpulse * body.invMass * tx;
          body.vy += tangentImpulse * body.invMass * ty;
          body.spin -= tangentImpulse * body.radius * body.invInertia;
        }
      }
    }
  }

  // 4. Bottom floor, optional side walls, cleanup.
  for (const body of bodies) {
    if (!body.active) continue;

    if (body.y + body.radius > height) {
      body.y = height - body.radius;
      if (body.vy > 0) {
        const impactVy = body.vy;
        body.vy = -impactVy * bounce;
        if (Math.abs(body.vy) < 28) body.vy = 0;
        const normalImpulse = ((1 + bounce) * impactVy) / Math.max(body.invMass, 1e-9);
        const slip = body.vx - body.spin * body.radius;
        const tangentMass = body.invMass + body.radius * body.radius * body.invInertia;
        let tangentImpulse = -slip / tangentMass;
        const maxFriction = friction * normalImpulse;
        tangentImpulse = clamp(tangentImpulse, -maxFriction, maxFriction);
        body.vx += tangentImpulse * body.invMass;
        body.spin -= tangentImpulse * body.radius * body.invInertia;
      }
      if (body.vy === 0) {
        body.vx *= 0.985;
        body.spin *= 0.985;
      }
    }

    if (walls) {
      if (body.x - body.radius < 0) {
        body.x = body.radius;
        if (body.vx < 0) body.vx = -body.vx * bounce;
        body.spin *= 0.92;
      } else if (body.x + body.radius > width) {
        body.x = width - body.radius;
        if (body.vx > 0) body.vx = -body.vx * bounce;
        body.spin *= 0.92;
      }
    } else if (body.x + body.radius < -30 || body.x - body.radius > width + 30) {
      body.active = false;
    }

    const speed = Math.hypot(body.vx, body.vy);
    if (speed > 2800) {
      const scale = 2800 / speed;
      body.vx *= scale;
      body.vy *= scale;
    }
    if (Math.abs(body.spin) > 40) body.spin = Math.sign(body.spin) * 40;
  }
}

export function maxBodyMotion(bodies: PhysicsBody[]): number {
  let max = 0;
  for (const body of bodies) {
    if (!body.active) continue;
    max = Math.max(max, Math.hypot(body.vx, body.vy), Math.abs(body.spin) * body.radius);
  }
  return max;
}
