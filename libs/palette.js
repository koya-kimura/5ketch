// Source: Color Universal Design Recommended Color Set ver.4.2 (Display / converted from sRGB RGB values)
// https://cudo.jp/?page_id=1565

const PALETTES = {
  accent5: ['#F6AA00', '#FFF100', '#03AF7A', '#005AFF', '#4DC4FF'],
  vivid5: ['#FF4B00', '#FFF100', '#03AF7A', '#005AFF', '#990099'],
  base4: ['#FFCABF', '#FFFF80', '#BFE4FF', '#C9ACE6'],
  warmBase4: ['#FFCA80', '#FFFF80', '#BFE4FF', '#C9ACE6'],
  mix5: ['#000000', '#F6AA00', '#005AFF', '#FFFF80', '#BFE4FF'],
};

function getPalette(name = null) {
  if (name !== null) {
    return PALETTES[name] ?? PALETTES.accent5;
  }

  const keys = Object.keys(PALETTES);
  const picked = Rand.pick(keys);
  return PALETTES[picked];
}
