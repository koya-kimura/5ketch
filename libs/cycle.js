class Cycle {
  static get(t, cycleLength = 8, easeDuration = 2, easeFn = Easing.easeInOutSine) {
    const currentCycle = Math.floor(t / cycleLength);
    const localTime = t - currentCycle * cycleLength;
    const easeStartTime = cycleLength - easeDuration;

    const rawU =
      easeDuration <= 0
        ? localTime >= easeStartTime
          ? 1
          : 0
        : Math.min(1, Math.max(0, (localTime - easeStartTime) / easeDuration));

    const eased = easeFn ? easeFn(rawU) : rawU;
    return currentCycle + eased;
  }

  static lerpNoise(t, cycleLength = 8, easeDuration = 2, seed = 0, easeFn = Easing.easeInOutSine) {
    const currentCycle = Math.floor(t / cycleLength);
    const nextCycle = currentCycle + 1;
    const localTime = t - currentCycle * cycleLength;
    const easeStartTime = cycleLength - easeDuration;

    const rawU =
      easeDuration <= 0
        ? localTime >= easeStartTime
          ? 1
          : 0
        : Math.min(1, Math.max(0, (localTime - easeStartTime) / easeDuration));

    const u = easeFn ? easeFn(rawU) : rawU;

    Rand.push(seed + currentCycle * 10007);
    const a = Rand.range(0, 1);
    Rand.pop();

    Rand.push(seed + nextCycle * 10007);
    const b = Rand.range(0, 1);
    Rand.pop();

    return a + (b - a) * u;
  }
}

class Rand {
  static #multiplier = 6364136223846793005n;
  static #mask64 = 0xffffffffffffffffn;
  static #state = 0x853c49e6748fea9bn;
  static #inc = 0xda3e39cb94b95bdbn;
  static #stack = [];

  static get value() {
    return this.next();
  }

  static seed(seed, seq = 1) {
    this.#state = 0n;
    this.#inc = ((BigInt(seq) << 1n) | 1n) & this.#mask64;
    this.#step();
    this.#state = (this.#state + (BigInt(seed) & this.#mask64)) & this.#mask64;
    this.#step();
  }

  static push(seed = null, seq = 1) {
    this.#stack.push({
      state: this.#state,
      inc: this.#inc,
    });
    if (seed !== null) {
      this.seed(seed, seq);
    }
  }

  static pop() {
    const prev = this.#stack.pop();
    if (prev) {
      this.#state = prev.state;
      this.#inc = prev.inc;
    }
  }

  static #step() {
    this.#state = (this.#state * this.#multiplier + this.#inc) & this.#mask64;
  }

  static next() {
    const oldState = this.#state;
    this.#step();

    const xorshifted = Number(((oldState >> 18n) ^ oldState) >> 27n) >>> 0;
    const rot = Number(oldState >> 59n) & 31;
    const out = ((xorshifted >>> rot) | (xorshifted << (-rot & 31))) >>> 0;

    return out / 4294967296;
  }

  static range(min, max) {
    if (max === undefined) {
      max = min;
      min = 0;
    }
    return min + (max - min) * this.value;
  }

  static int(min, max) {
    if (max === undefined) {
      max = min;
      min = 0;
    }
    return Math.floor(this.range(min, max + 1));
  }

  static pick(arr) {
    return arr[this.int(0, arr.length - 1)];
  }
}
