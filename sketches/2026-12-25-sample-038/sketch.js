// SAMPLE 038 — squares
let t = 0;
const HUE = 326;

function setup() {
  createCanvas(windowWidth, windowHeight);
  frameRate(24);
  noStroke();
}

function draw() {
  background(246);
  const n = 5;
  const s = min(width, height) / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const k = 0.3 + 0.6 * abs(sin(t + x * 0.7 + y * 0.5));
      fill((HUE + x * 12 + y * 8) % 360, 60, 62);
      rect((x + 0.5) * s - s * k / 2, (y + 0.5) * s - s * k / 2, s * k, s * k);
    }
  }
  t += 0.03;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
