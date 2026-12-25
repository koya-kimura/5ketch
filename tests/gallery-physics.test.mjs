import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CIRCLE_MASK_RATIO,
  CIRCLE_RADIUS_RATIO,
  DEFAULT_PHYSICS_PARAMS,
  FALL_SIZE_LEVELS,
  LINE_RADIUS,
  createBody,
  maxBodyMotion,
  randomFallSize,
  stepPhysics,
} from '../src/app/gallery-physics.ts';

test('circle sizes are five discrete levels and pow-distributed', () => {
  assert.equal(FALL_SIZE_LEVELS.length, 5);
  assert.equal(CIRCLE_MASK_RATIO, 0.8);
  assert.equal(CIRCLE_RADIUS_RATIO, 0.4);
  assert.equal(randomFallSize(() => 0), FALL_SIZE_LEVELS[0]);
  assert.equal(randomFallSize(() => 0.999999), FALL_SIZE_LEVELS[4]);
  assert.equal(randomFallSize(() => 0.999999, 1), FALL_SIZE_LEVELS[4]);

  let seed = 123456789;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const generated = Array.from({ length: 400 }, () => randomFallSize(rng, 2));
  assert.ok(generated.every((size) => FALL_SIZE_LEVELS.includes(size)));
  assert.equal(new Set(generated).size, 5);
  const counts = FALL_SIZE_LEVELS.map((level) => generated.filter((size) => size === level).length);
  // pow 2 biases strongly toward smaller circles.
  assert.ok(counts[0] > counts[1] && counts[1] > counts[4], `counts ${counts}`);
  // power = 1 is closer to uniform.
  const uniformCounts = FALL_SIZE_LEVELS.map((level) =>
    Array.from({ length: 1000 }, () => randomFallSize(rng, 1)).filter((size) => size === level).length,
  );
  assert.ok(Math.max(...uniformCounts) - Math.min(...uniformCounts) < 140, `uniform ${uniformCounts}`);
});

test('bodies use the visible 80% circle radius and rotational inertia', () => {
  const body = createBody(100, 10, 20, 0, 0, 0, 0);
  assert.equal(body.radius, 40);
  assert.ok(body.invMass > 0 && body.invInertia > 0);
  assert.ok(Math.abs(body.invInertia - 1 / (0.5 * body.mass * body.radius * body.radius)) < 1e-12);
});

test('stepPhysics falls under gravity and rotates', () => {
  const body = createBody(80, 100, 0, 0, 0, 0, 2);
  const params = { ...DEFAULT_PHYSICS_PARAMS };
  stepPhysics([body], 0.016, 800, 600, params);
  assert.ok(body.y > 0);
  assert.ok(body.vy > params.gravity * 0.016 * 0.9);
  assert.ok(body.angle > 0);
  assert.ok(Number.isFinite(body.x) && Number.isFinite(body.y));
  // Gravity is live-adjustable.
  const slow = createBody(80, 100, 0, 0, 0, 0, 0);
  stepPhysics([slow], 0.016, 800, 600, { ...params, gravity: 100 });
  assert.ok(slow.vy < body.vy / 2);
});

test('stepPhysics bounces off the bottom floor with bounce parameter', () => {
  const body = createBody(80, 200, 600 - 32, 0, 300, 0, 0);
  stepPhysics([body], 0.016, 800, 600, { ...DEFAULT_PHYSICS_PARAMS, bounce: 0.5 });
  assert.ok(body.y <= 600 - body.radius + 0.001);
  assert.ok(body.vy < 0, `expected bounce upward, got vy=${body.vy}`);
  assert.ok(Math.abs(body.vy) < 300, 'bounce should lose energy');
  assert.ok(Math.abs(body.vy + 150) < 20, `expected around -150, got ${body.vy}`);
});

test('circle collision separates bodies and friction changes spin', () => {
  const a = createBody(80, 200, 200, 120, 0, 0, 0);
  const b = createBody(80, 200 + 40, 200, -120, 0, 0, 0);
  // Same center line, moving toward each other plus tangential (y) slip.
  a.vy = 60;
  b.vy = -60;
  const params = { ...DEFAULT_PHYSICS_PARAMS, gravity: 0 };
  stepPhysics([a, b], 0.016, 800, 600, params);
  const dist = Math.hypot(a.x - b.x, a.y - b.y);
  const minDist = a.radius + b.radius;
  assert.ok(dist >= minDist * 0.95, `expected separation near ${minDist}, got ${dist}`);
  assert.ok(a.vx < 120, `left body should slow/reverse, got ${a.vx}`);
  assert.ok(b.vx > -120, `right body should slow/reverse, got ${b.vx}`);
  assert.ok(Number.isFinite(a.spin) && Number.isFinite(b.spin));
  assert.ok(Math.abs(a.spin) > 0.001 || Math.abs(b.spin) > 0.001, 'tangential friction should impart spin');
});

test('rotation and tangential velocity produce rolling contact on the floor', () => {
  // Contact point at the bottom: slip = vx - spin * radius. A spinning disc
  // dropped on the floor should gain horizontal velocity via friction.
  const body = createBody(100, 300, 600 - 40, 0, 100, 0, 4);
  const params = { ...DEFAULT_PHYSICS_PARAMS, bounce: 0.2, friction: 0.6, gravity: 0 };
  stepPhysics([body], 0.016, 800, 600, params);
  assert.ok(body.vx > 0, `expected friction from spin to push right, got vx=${body.vx}`);
  assert.ok(body.spin < 4, 'spin should reduce after floor friction');
});

test('walls parameter contains bodies, otherwise they leave through the sides', () => {
  const paramsOpen = { ...DEFAULT_PHYSICS_PARAMS, walls: 0 };
  const offLeft = createBody(40, -80, 300, -100, 0, 0, 0);
  const offRight = createBody(40, 880, 300, 100, 0, 0, 0);
  stepPhysics([offLeft, offRight], 0.016, 800, 600, paramsOpen);
  assert.equal(offLeft.active, false);
  assert.equal(offRight.active, false);
  assert.equal(maxBodyMotion([offLeft, offRight]), 0);

  const paramsWalls = { ...DEFAULT_PHYSICS_PARAMS, walls: 1, bounce: 0.5 };
  const left = createBody(40, 12, 300, -200, 0, 0, 0);
  const right = createBody(40, 788, 300, 200, 0, 0, 0);
  stepPhysics([left, right], 0.016, 800, 600, paramsWalls);
  assert.ok(left.x >= left.radius - 0.001);
  assert.ok(right.x <= 800 - right.radius + 0.001);
  assert.ok(left.vx > 0 && right.vx < 0);
  assert.equal(left.active && right.active, true);
});

test('line segments collide with circles and bounce them with rotation', () => {
  const line = { x1: 100, y1: 360, x2: 700, y2: 320 };
  const body = createBody(80, 400, 220, 0, 80, 0, 0);
  const params = { ...DEFAULT_PHYSICS_PARAMS, gravity: 1700, bounce: 0.4, friction: 0.4 };
  let bounced = false;
  for (let frame = 0; frame < 120; frame += 1) {
    stepPhysics([body], 1 / 60, 800, 600, params, [line]);
    if (body.vy < -30) bounced = true;
    // Never tunnel through the segment: center stays above the ramp line.
    const lineYAtX = line.y1 + ((line.y2 - line.y1) * (body.x - line.x1)) / (line.x2 - line.x1);
    if (body.x >= line.x1 && body.x <= line.x2) {
      assert.ok(body.y <= lineYAtX - body.radius - LINE_RADIUS + 1.5, `tunneled: y=${body.y} line=${lineYAtX}`);
    }
  }
  assert.ok(bounced, 'circle should bounce off the line');
  assert.ok(body.vx < -1, `slight slope should push the circle sideways, got vx=${body.vx}`);
  assert.ok(Math.abs(body.spin) > 0.01, 'friction on the line should spin the circle');
});

test('many bodies stay finite and settle on the floor', () => {
  const bodies = Array.from({ length: 30 }, (_, i) =>
    createBody(50 + (i % 5) * 12, 100 + (i % 10) * 60, -40 - i * 20, (i % 7) - 3, 20, 0, 1),
  );
  for (let frame = 0; frame < 900; frame += 1) stepPhysics(bodies, 1 / 60, 800, 600);
  for (const body of bodies) {
    assert.ok(Number.isFinite(body.x) && Number.isFinite(body.y) && Number.isFinite(body.vx) && Number.isFinite(body.vy));
    assert.ok(body.y <= 600 - body.radius + 1);
  }
  assert.ok(maxBodyMotion(bodies) < 40, 'bodies should lose energy after many frames');
});
