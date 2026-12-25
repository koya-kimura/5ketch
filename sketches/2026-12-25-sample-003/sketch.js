// SAMPLE 003 — orbits
let t = 0;
const HUE = 111;

function setup() {
  createCanvas(windowWidth, windowHeight);
  frameRate(24);
  noStroke();
}

function draw() {
  background(12);
  const r = min(width, height) * 0.34;
  for (let d = 0; d < 8; d++) {
    const a = t * (d % 2 ? -1 : 1) + d * 0.8;
    fill((HUE + d * 22) % 360, 68, 85);
    circle(width / 2 + cos(a) * r * (d + 1) / 9, height / 2 + sin(a) * r * (d + 1) / 9, 7 + d * 3);
  }
  t += 0.025;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
