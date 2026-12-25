/**
 * 2D Boids steering adapted from the supplied HLSL:
 *   - separation / alignment / cohesion steering, each clamped by maxForce
 *   - boundary steering that only activates outside a range that extends a
 *     little beyond the viewport, pulling circles back inward toward center
 *
 * There is no gravity, floor, side wall, or circle-circle collision: circles
 * may drift outside the screen while the boundary force steers them inward.
 */

export const CIRCLE_MASK_RATIO = 0.8;
/** Five discrete thumbnail sizes (box size; visible circle is 80%). */
export const BOID_SIZE_LEVELS = [50, 78, 114, 160, 220] as const;

export interface BoidsParams {
  maxSpeed: number;
  maxForce: number;
  separationWeight: number;
  alignmentWeight: number;
  cohesionWeight: number;
  separationRadius: number;
  alignmentRadius: number;
  cohesionRadius: number;
  /** Boundary scale relative to the viewport (1 = screen edge, 1.12 = 12% margin outside). */
  boundaryRadius: number;
  boundaryWeight: number;
  /** Size distribution power applied on reset. */
  sizePow: number;
}

export const DEFAULT_BOIDS_PARAMS: BoidsParams = {
  maxSpeed: 160,
  maxForce: 300,
  separationWeight: 1.5,
  alignmentWeight: 0.9,
  cohesionWeight: 0.6,
  separationRadius: 80,
  alignmentRadius: 130,
  cohesionRadius: 170,
  boundaryRadius: 1.12,
  boundaryWeight: 2,
  sizePow: 2,
};

export interface BoidsBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  radius: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function safeNumber(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** Pick one of the five sizes using pow(random, power). */
export function randomBoidSize(
  rng: () => number = Math.random,
  power = DEFAULT_BOIDS_PARAMS.sizePow,
): number {
  const p = Number.isFinite(power) ? Math.max(0.05, power) : 1;
  const u = Math.max(0, Math.min(1, rng()));
  const t = Math.max(0, Math.min(0.999999, Math.pow(u, p)));
  const index = Math.min(BOID_SIZE_LEVELS.length - 1, Math.floor(t * BOID_SIZE_LEVELS.length));
  return BOID_SIZE_LEVELS[index];
}

export function clampMagnitude(x: number, y: number, max: number): { x: number; y: number } {
  const length = Math.hypot(x, y);
  if (!(length > max) || length === 0) return { x, y };
  const scale = max / length;
  return { x: x * scale, y: y * scale };
}

/**
 * CalculateSteeringForce: desiredVelocity = normalize(direction) * maxSpeed,
 * acceleration = clamp(desiredVelocity - currentVelocity, maxForce).
 */
export function steeringAcceleration(
  dirX: number,
  dirY: number,
  vx: number,
  vy: number,
  maxSpeed: number,
  maxForce: number,
): { x: number; y: number } {
  const length = Math.hypot(dirX, dirY);
  // SafeNormalize(0) yields a zero desired velocity, so a moving body slows
  // down when its neighbor average has no direction.
  const desiredX = length > 1e-6 ? (dirX / length) * maxSpeed : 0;
  const desiredY = length > 1e-6 ? (dirY / length) * maxSpeed : 0;
  return clampMagnitude(desiredX - vx, desiredY - vy, maxForce);
}

/** True while the body center is inside the viewport plus its boundary margin. */
export function isInsideBoundary(
  body: Pick<BoidsBody, 'x' | 'y'>,
  width: number,
  height: number,
  params: BoidsParams = DEFAULT_BOIDS_PARAMS,
): boolean {
  const halfWidth = Math.max(1, width) / 2;
  const halfHeight = Math.max(1, height) / 2;
  const scale = Math.max(0.1, safeNumber(params.boundaryRadius, DEFAULT_BOIDS_PARAMS.boundaryRadius));
  const nx = (body.x - width / 2) / halfWidth;
  const ny = (body.y - height / 2) / halfHeight;
  return Math.abs(nx) <= scale && Math.abs(ny) <= scale;
}

/**
 * CalculateBoundaryAcceleration, adapted to the 2D viewport:
 * zero inside the boundary range; outside it steers toward the center at
 * maxSpeed, clamped by maxForce. The caller multiplies by boundaryWeight.
 */
export function boundaryAcceleration(
  body: BoidsBody,
  width: number,
  height: number,
  params: BoidsParams = DEFAULT_BOIDS_PARAMS,
): { x: number; y: number } {
  if (isInsideBoundary(body, width, height, params)) return { x: 0, y: 0 };
  const px = body.x - width / 2;
  const py = body.y - height / 2;
  const distance = Math.hypot(px, py);
  if (!(distance > 1e-6)) return { x: 0, y: 0 };
  const maxSpeed = Math.max(0, safeNumber(params.maxSpeed, DEFAULT_BOIDS_PARAMS.maxSpeed));
  const maxForce = Math.max(0, safeNumber(params.maxForce, DEFAULT_BOIDS_PARAMS.maxForce));
  const boundaryVx = (-px / distance) * maxSpeed;
  const boundaryVy = (-py / distance) * maxSpeed;
  return clampMagnitude(boundaryVx - body.vx, boundaryVy - body.vy, maxForce);
}

export function stepBoids(
  bodies: BoidsBody[],
  dt: number,
  width: number,
  height: number,
  params: BoidsParams = DEFAULT_BOIDS_PARAMS,
): void {
  if (!(dt > 0) || bodies.length === 0) return;
  const step = Math.min(dt, 0.033);
  const maxSpeed = Math.max(0, safeNumber(params.maxSpeed, DEFAULT_BOIDS_PARAMS.maxSpeed));
  const maxForce = Math.max(0, safeNumber(params.maxForce, DEFAULT_BOIDS_PARAMS.maxForce));
  const separationWeight = Math.max(0, safeNumber(params.separationWeight, DEFAULT_BOIDS_PARAMS.separationWeight));
  const alignmentWeight = Math.max(0, safeNumber(params.alignmentWeight, DEFAULT_BOIDS_PARAMS.alignmentWeight));
  const cohesionWeight = Math.max(0, safeNumber(params.cohesionWeight, DEFAULT_BOIDS_PARAMS.cohesionWeight));
  const separationRadius = Math.max(0, safeNumber(params.separationRadius, DEFAULT_BOIDS_PARAMS.separationRadius));
  const alignmentRadius = Math.max(0, safeNumber(params.alignmentRadius, DEFAULT_BOIDS_PARAMS.alignmentRadius));
  const cohesionRadius = Math.max(0, safeNumber(params.cohesionRadius, DEFAULT_BOIDS_PARAMS.cohesionRadius));
  const boundaryWeight = Math.max(0, safeNumber(params.boundaryWeight, DEFAULT_BOIDS_PARAMS.boundaryWeight));
  const separationSq = separationRadius * separationRadius;
  const alignmentSq = alignmentRadius * alignmentRadius;
  const cohesionSq = cohesionRadius * cohesionRadius;

  const accelerations = bodies.map(() => ({ x: 0, y: 0 }));

  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i];
    let separationX = 0;
    let separationY = 0;
    let separationCount = 0;
    let alignmentX = 0;
    let alignmentY = 0;
    let alignmentCount = 0;
    let cohesionX = 0;
    let cohesionY = 0;
    let cohesionCount = 0;

    for (let j = 0; j < bodies.length; j += 1) {
      if (i === j) continue;
      const other = bodies[j];
      const dx = other.x - body.x;
      const dy = other.y - body.y;
      const distSq = dx * dx + dy * dy;

      if (separationRadius > 0 && distSq < separationSq && distSq > 1e-8) {
        const inv = 1 / Math.sqrt(distSq);
        separationX -= dx * inv;
        separationY -= dy * inv;
        separationCount += 1;
      }
      if (alignmentRadius > 0 && distSq < alignmentSq) {
        alignmentX += other.vx;
        alignmentY += other.vy;
        alignmentCount += 1;
      }
      if (cohesionRadius > 0 && distSq < cohesionSq) {
        cohesionX += other.x;
        cohesionY += other.y;
        cohesionCount += 1;
      }
    }

    let ax = 0;
    let ay = 0;
    if (separationCount > 0) {
      const steer = steeringAcceleration(
        separationX / separationCount,
        separationY / separationCount,
        body.vx,
        body.vy,
        maxSpeed,
        maxForce,
      );
      ax += steer.x * separationWeight;
      ay += steer.y * separationWeight;
    }
    if (alignmentCount > 0) {
      const steer = steeringAcceleration(
        alignmentX / alignmentCount,
        alignmentY / alignmentCount,
        body.vx,
        body.vy,
        maxSpeed,
        maxForce,
      );
      ax += steer.x * alignmentWeight;
      ay += steer.y * alignmentWeight;
    }
    if (cohesionCount > 0) {
      const steer = steeringAcceleration(
        cohesionX / cohesionCount - body.x,
        cohesionY / cohesionCount - body.y,
        body.vx,
        body.vy,
        maxSpeed,
        maxForce,
      );
      ax += steer.x * cohesionWeight;
      ay += steer.y * cohesionWeight;
    }

    const boundary = boundaryAcceleration(body, width, height, params);
    ax += boundary.x * boundaryWeight;
    ay += boundary.y * boundaryWeight;

    accelerations[i].x = ax;
    accelerations[i].y = ay;
  }

  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i];
    const accel = accelerations[i];
    body.vx += accel.x * step;
    body.vy += accel.y * step;
    const speed = Math.hypot(body.vx, body.vy);
    if (speed > maxSpeed && maxSpeed > 0) {
      body.vx = (body.vx / speed) * maxSpeed;
      body.vy = (body.vy / speed) * maxSpeed;
    } else if (maxSpeed === 0) {
      body.vx = 0;
      body.vy = 0;
    }
    body.x += body.vx * step;
    body.y += body.vy * step;
  }
}

/** Read-only helper (useful for tests/debugging). */
export function averageSpeed(bodies: BoidsBody[]): number {
  if (bodies.length === 0) return 0;
  return bodies.reduce((sum, body) => sum + Math.hypot(body.vx, body.vy), 0) / bodies.length;
}

export function clampParamValue(value: number, min: number, max: number): number {
  return clamp(value, min, max);
}
