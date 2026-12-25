// SAMPLE 097 — rings
let t = 0;
const HUE = 349;

function setup() {
  createCanvas(windowWidth, windowHeight);
  frameRate(24);
  noFill();
}

function draw() {
  background(10);
  strokeWeight(2);
  const base = min(width, height);
  for (let r = 1; r <= 10; r++) {
    stroke((HUE + r * 16) % 360, 65, 80);
    ellipse(width / 2, height / 2, base * r / 11 + sin(t + r) * 5);
  }
  t += 0.03;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
