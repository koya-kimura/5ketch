// Private draft — "public": false, so this directory is excluded from dist/.
let t = 0;

function setup() {
  createCanvas(windowWidth, windowHeight);
}

function draw() {
  background(13);
  translate(width / 2, height / 2);
  t += 0.02;
  noFill();
  stroke(88, 196, 255);
  for (let i = 1; i <= 5; i++) {
    ellipse(0, 0, i * 40 + sin(t + i) * 12, i * 40 + cos(t + i) * 12);
  }
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
