// 5ketch template — p5 global mode (no import/export needed)
function setup() {
  createCanvas(windowWidth, windowHeight);
}

function draw() {
  background(13);
  fill(88, 196, 255);
  circle(width / 2 + sin(frameCount * 0.04) * 80, height / 2, 24);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
