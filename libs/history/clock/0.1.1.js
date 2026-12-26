class Clock {
  constructor(bpm = 120) {
    this.bpm = bpm;
  }

  beat(timeMs = millis()) {
    return (timeMs / 1000) * (this.bpm / 60);
  }

  phase(timeMs = millis()) {
    const b = this.beat(timeMs);
    return b - Math.floor(b);

    
  }
}
