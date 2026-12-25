// SAMPLE 008 — waves
let t = 0;
const HUE = 296;

function setup() {
  createCanvas(windowWidth, windowHeight);
  frameRate(24);
  noFill();
}

function draw() {
  background(250);
  strokeWeight(2);
  for (let r = 0; r < 11; r++) {
    stroke((HUE + r * 14) % 360, 55, 55);
    beginShape();
    for (let x = 0; x <= width; x += 16) {
      vertex(x, height * (r + 1) / 12 + sin(x * 0.02 + t + r) * 9);
    }
    endShape();
  }
  t += 0.035;
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
