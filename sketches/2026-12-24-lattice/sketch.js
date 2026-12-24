// LATTICE_01 — Easing.js is enabled in sketch.json (LIB drawer).
let phase = 0;

function setup() {
  createCanvas(windowWidth, windowHeight);
  noStroke();
}

function draw() {
  background(13);
  drawLattice(phase);
  phase += 0.012;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
