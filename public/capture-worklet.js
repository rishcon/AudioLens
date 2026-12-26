// Mixes the captured tab to mono and passes it on in blocks of 0.1 s.
registerProcessor('audiolens-capture', class extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(1600); this.n = 0; }
  process([input]) {
    const channels = input.length;
    if (!channels) return true;
    for (let i = 0; i < input[0].length; i++) {
      let v = 0;
      for (let c = 0; c < channels; c++) v += input[c][i] / channels;
      this.block[this.n++] = v;
      if (this.n === 1600) { this.port.postMessage(this.block, [this.block.buffer]); this.block = new Float32Array(1600); this.n = 0; }
    }
    return true;
  }
});
