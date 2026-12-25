import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOID_SIZE_LEVELS,
  CIRCLE_MASK_RATIO,
  DEFAULT_BOIDS_PARAMS,
  averageSpeed,
  boundaryAcceleration,
  isInsideBoundary,
  randomBoidSize,
  steeringAcceleration,
  stepBoids,
} from '../src/app/gallery-boids.ts';

function body(x, y, vx = 0, vy = 0, size = 80) {
  return { x, y, vx, vy, size, radius: (size * CIRCLE_MASK_RATIO) / 2 };
}

function rngFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test('circle sizes are five discrete levels and pow-distributed', () => {
  assert.equal(BOID_SIZE_LEVELS.length, 5);
  assert.equal(CIRCLE_MASK_RATIO, 0.8);
  assert.equal(randomBoidSize(() => 0), BOID_SIZE_LEVELS[0]);
  assert.equal(randomBoidSize(() => 0.999999), BOID_SIZE_LEVELS[4]);
  assert.equal(randomBoidSize(() => 0.999999, 1), BOID_SIZE_LEVELS[4]);

  const rng = rngFrom(123456789);
  const generated = Array.from({ length: 400 }, () => randomBoidSize(rng, 2));
  assert.ok(generated.every((size) => BOID_SIZE_LEVELS.includes(size)));
  assert.equal(new Set(generated).size, 5);
  const counts = BOID_SIZE_LEVELS.map((level) => generated.filter((size) => size === level).length);
  assert.ok(counts[0] > counts[1] && counts[1] > counts[4], `counts ${counts}`);

  const uniformCounts = BOID_SIZE_LEVELS.map(
    (level) => Array.from({ length: 1000 }, () => randomBoidSize(rng, 1)).filter((size) => size === level).length,
  );
  assert.ok(Math.max(...uniformCounts) - Math.min(...uniformCounts) < 140, `uniform ${uniformCounts}`);
});

test('CalculateSteeringForce aims at maxSpeed and clamps by maxForce', () => {
  const steer = steeringAcceleration(3, 4, 0, 0, 100, 1000);
  assert.ok(Math.abs(steer.x - 60) < 1e-9);
  assert.ok(Math.abs(steer.y - 80) < 1e-9);

  const clamped = steeringAcceleration(1, 0, 0, 0, 100, 30);
  assert.ok(Math.abs(Math.hypot(clamped.x, clamped.y) - 30) < 1e-9);
  assert.ok(clamped.x > 0 && Math.abs(clamped.y) < 1e-9);

  // Already at the desired velocity -> no steering force.
  const steady = steeringAcceleration(1, 0, 100, 0, 100, 1000);
  assert.ok(Math.hypot(steady.x, steady.y) < 1e-9);

  // Zero desired direction targets zero velocity.
  const zeroDir = steeringAcceleration(0, 0, 50, 0, 100, 1000);
  assert.ok(Math.abs(zeroDir.x + 50) < 1e-9 && Math.abs(zeroDir.y) < 1e-9);
  assert.deepEqual(steeringAcceleration(0, 0, 0, 0, 100, 1000), { x: 0, y: 0 });
});

test('separation pushes close neighbors apart using normalized directions', () => {
  const bodies = [body(100, 100), body(140, 100)];
  const params = {
    ...DEFAULT_BOIDS_PARAMS,
    maxSpeed: 100,
    maxForce: 100,
    separationWeight: 1,
    alignmentWeight: 0,
    cohesionWeight: 0,
    boundaryWeight: 0,
    separationRadius: 80,
  };
  stepBoids(bodies, 0.016, 1000, 600, params);
  assert.ok(bodies[0].vx < 0, `left body should steer left, got vx=${bodies[0].vx}`);
  assert.ok(bodies[1].vx > 0, `right body should steer right, got vx=${bodies[1].vx}`);
  assert.ok(Math.abs(bodies[0].vy) < 1e-9 && Math.abs(bodies[1].vy) < 1e-9);

  // Far outside separation radius: no separation steering.
  const apart = [body(100, 100), body(300, 100)];
  stepBoids(apart, 0.016, 1000, 600, params);
  assert.equal(apart[0].vx, 0);
  assert.equal(apart[1].vx, 0);
});

test('alignment steers toward neighbor velocity and cohesion toward neighbor center', () => {
  const align = [body(200, 200, 0, 0), body(230, 200, 80, 0)];
  const alignParams = {
    ...DEFAULT_BOIDS_PARAMS,
    maxSpeed: 100,
    maxForce: 200,
    separationWeight: 0,
    alignmentWeight: 1,
    cohesionWeight: 0,
    boundaryWeight: 0,
    alignmentRadius: 100,
  };
  stepBoids(align, 0.016, 1000, 600, alignParams);
  assert.ok(align[0].vx > 0, 'stationary body aligns to moving neighbor');
  assert.ok(align[1].vx < 80, 'moving body matches stationary neighbor');

  const cohere = [body(100, 300), body(220, 300)];
  const cohereParams = {
    ...DEFAULT_BOIDS_PARAMS,
    maxSpeed: 100,
    maxForce: 200,
    separationWeight: 0,
    alignmentWeight: 0,
    cohesionWeight: 1,
    boundaryWeight: 0,
    cohesionRadius: 300,
  };
  stepBoids(cohere, 0.016, 1000, 600, cohereParams);
  assert.ok(cohere[0].vx > 0, 'left body steers toward center');
  assert.ok(cohere[1].vx < 0, 'right body steers toward center');
});

test('boundary range includes a little outside the viewport and pulls inward', () => {
  const width = 1000;
  const height = 600;
  const params = { ...DEFAULT_BOIDS_PARAMS, maxSpeed: 100, maxForce: 100, boundaryRadius: 1.12 };
  const halfWidth = width / 2;
  const halfHeight = height / 2;

  // 10% outside the screen is still inside the 12% margin.
  assert.equal(isInsideBoundary({ x: width + halfWidth * 0.1, y: height / 2 }, width, height, params), true);
  assert.equal(isInsideBoundary({ x: -halfWidth * 0.1, y: height / 2 }, width, height, params), true);
  assert.equal(isInsideBoundary({ x: width + halfWidth * 0.13, y: height / 2 }, width, height, params), false);
  // Corners are allowed up to the same scaled margin.
  assert.equal(isInsideBoundary({ x: width + halfWidth * 0.1, y: height + halfHeight * 0.1 }, width, height, params), true);
  assert.equal(isInsideBoundary({ x: width + halfWidth * 0.15, y: height }, width, height, params), false);

  // Inside: no boundary force.
  assert.deepEqual(boundaryAcceleration(body(width * 1.05, height / 2), width, height, params), { x: 0, y: 0 });

  // Outside on the right: steer left at maxSpeed, clamped by maxForce.
  const right = boundaryAcceleration(body(width + halfWidth * 0.2, height / 2), width, height, params);
  assert.ok(right.x < 0, `expected inward (-x), got ${right.x}`);
  assert.ok(Math.abs(right.y) < 1e-9);
  assert.ok(Math.abs(Math.hypot(right.x, right.y) - 100) < 1e-9, 'desired inward speed then clamped by maxForce');

  // Outside at top-right: inward radial direction, clamped by maxForce.
  const corner = body(width + 300, -300);
  const cornerAccel = boundaryAcceleration(corner, width, height, params);
  assert.ok(cornerAccel.x < 0 && cornerAccel.y > 0);
  assert.ok(Math.hypot(cornerAccel.x, cornerAccel.y) <= 100 + 1e-9);
});

test('stepBoids lets circles leave the screen and pulls back outside the boundary', () => {
  const width = 1000;
  const height = 600;
  const base = {
    ...DEFAULT_BOIDS_PARAMS,
    maxSpeed: 100,
    maxForce: 100,
    separationWeight: 0,
    alignmentWeight: 0,
    cohesionWeight: 0,
    boundaryWeight: 1,
    boundaryRadius: 1.12,
  };

  // Inside the allowed margin but outside the visible screen: continues moving outward.
  const outside = [body(width + 100, height / 2, 50, 0)];
  stepBoids(outside, 1 / 60, width, height, base);
  assert.ok(outside[0].x > width + 100, 'no wall clamp: circle can move outside the screen');
  assert.ok(outside[0].vx > 0, 'no boundary force while inside the margin');

  // Outside the boundary range: inward acceleration reverses vx.
  const far = [body(width + 300, height / 2, 50, 0)];
  for (let i = 0; i < 120; i += 1) stepBoids(far, 1 / 60, width, height, base);
  assert.ok(far[0].vx < 0 || far[0].x < width + 300, 'boundary force steers back toward center');

  // boundaryWeight scales the boundary contribution.
  const insideNoBoundary = [body(width + 300, height / 2, 0, 0)];
  stepBoids(insideNoBoundary, 1 / 60, width, height, { ...base, boundaryWeight: 0 });
  assert.equal(insideNoBoundary[0].vx, 0);
});

test('stepBoids caps speed at maxSpeed and remains finite over many frames', () => {
  const rng = rngFrom(42);
  const bodies = Array.from({ length: 60 }, (_, index) => {
    const angle = rng() * Math.PI * 2;
    return body(
      (index % 10) * 140 + rng() * 40,
      Math.floor(index / 10) * 140 + rng() * 40,
      Math.cos(angle) * 500,
      Math.sin(angle) * 500,
    );
  });
  const params = { ...DEFAULT_BOIDS_PARAMS };
  for (let frame = 0; frame < 240; frame += 1) stepBoids(bodies, 1 / 60, 1440, 900, params);
  for (const item of bodies) {
    assert.ok(Number.isFinite(item.x) && Number.isFinite(item.y));
    assert.ok(Number.isFinite(item.vx) && Number.isFinite(item.vy));
    const speed = Math.hypot(item.vx, item.vy);
    assert.ok(speed <= params.maxSpeed + 1e-6, `speed ${speed} exceeds maxSpeed`);
  }
  assert.ok(averageSpeed(bodies) > 10, 'flock should keep moving');
  assert.ok(bodies.every((item) => Math.abs(item.x) < 3000 && Math.abs(item.y) < 3000));
});

test('default Boids parameter keys are all exposed by the panel definitions', () => {
  assert.deepEqual(Object.keys(DEFAULT_BOIDS_PARAMS), [
    'maxSpeed',
    'maxForce',
    'separationWeight',
    'alignmentWeight',
    'cohesionWeight',
    'separationRadius',
    'alignmentRadius',
    'cohesionRadius',
    'boundaryRadius',
    'boundaryWeight',
    'sizePow',
  ]);
});
