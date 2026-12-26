function setup() {
  createCanvas(windowWidth, windowHeight);
}

function draw() {
  background(0);

  fill(255, 255, 0);
  noStroke();
  circle(width / 2, height / 2, 100);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
