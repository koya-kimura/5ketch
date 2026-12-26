class Easing {
  static linear(t) {
    return t;
  }

  static easeInQuad(t) {
    return t * t;
  }

  static easeOutQuad(t) {
    return 1 - (1 - t) ** 2;
  }

  static easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  }

  static easeInCubic(t) {
    return t ** 3;
  }

  static easeOutCubic(t) {
    return 1 - (1 - t) ** 3;
  }

  static easeInOutCubic(t) {
    return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
  }

  static easeInSine(t) {
    return 1 - Math.cos((t * Math.PI) / 2);
  }

  static easeOutSine(t) {
    return Math.sin((t * Math.PI) / 2);
  }

  static easeInOutSine(t) {
    return (1 - Math.cos(Math.PI * t)) / 2;
  }

  static easeOutBack(t) {
    const c = 1.70158;
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
  }

  static easeOutElastic(t) {
    if (t === 0 || t === 1) return t;

    return 2 ** (-10 * t) * Math.sin((10 * t - 0.75) * ((2 * Math.PI) / 3)) + 1;
  }

  static easeOutBounce(t) {
    const n = 7.5625;
    const d = 2.75;

    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75;
    if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375;

    return n * (t - 2.625 / d) ** 2 + 0.984375;
  }
}
