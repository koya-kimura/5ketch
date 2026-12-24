// Helper tab — loaded as a classic script after sketch.js (no import/export).
function drawLattice(t) {
  const cols = max(6, floor(width / 72));
  const rows = max(4, floor(height / 72));
  const cw = width / cols;
  const ch = height / rows;
  const wave = Easing.inOutCubic((sin(t * 1.7) + 1) * 0.5);
  const px = (mouseX || width / 2) / width;
  const py = (mouseY || height / 2) / height;

  for (let ix = 0; ix < cols; ix++) {
    for (let iy = 0; iy < rows; iy++) {
      const nx = cols > 1 ? ix / (cols - 1) : 0.5;
      const ny = rows > 1 ? iy / (rows - 1) : 0.5;
      const energy = Easing.outCubic(constrain(1 - dist(nx, ny, px, py) * 1.6, 0, 1));
      const size = (0.16 + energy * 0.68 + wave * 0.12) * min(cw, ch);
      const x = ix * cw + (cw - size) / 2;
      const y = iy * ch + (ch - size) / 2;

      if ((ix + iy) % 2 === 0) {
        fill(88, 196, 255, 90 + energy * 165);
      } else {
        fill(230, 230, 230, 20 + energy * 64);
      }
      rect(x, y, size, size);
    }
  }
}
