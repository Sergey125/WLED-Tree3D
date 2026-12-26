class LedAudioClock extends AudioWorkletProcessor {
  constructor() {
    super();
    this.nextFrame = 0;
  }

  process(_inputs, outputs) {
    for (const channel of outputs[0]) channel.fill(0);
    if (currentFrame >= this.nextFrame) {
      this.port.postMessage(currentTime);
      this.nextFrame = currentFrame + sampleRate / 25;
    }
    return true;
  }
}

registerProcessor('led-audio-clock', LedAudioClock);
