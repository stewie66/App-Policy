// Runs on the audio thread: plays what the Psion does, and passes on what the microphone hears.
import { SAMPLE_RATE, SampleQueue } from './sound.js';

class PsionSpeaker extends AudioWorkletProcessor {
  #speaker = new SampleQueue(480, 4000);
  /** The Psion's end, which is the worker that runs it. */
  #psion = null;
  /** How many of the Psion's samples there are to one of the device's. */
  #step = SAMPLE_RATE / sampleRate;
  // The four samples around the one being played, and how far it is between the middle two.
  #around = [0, 0, 0, 0];
  #position = 0;
  // The sound heard since the last sample sent to the Psion.
  #sum = 0;
  #count = 0;
  #heardPosition = 0;
  #heard = [];

  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      this.#psion?.close();
      this.#psion = data;
      this.#psion.onmessage = ({ data: samples }) => this.#speaker.add(samples);
    };
  }

  process([input], [output]) {
    this.#play(output);
    if (input[0]) this.#hear(input[0]);
    return true;
  }

  #play(channels) {
    const length = channels[0].length;
    const count = Math.floor(this.#position + length * this.#step);
    const samples = this.#speaker.take(count);
    let next = 0;
    for (let index = 0; index < length; index++) {
      const [a, b, c, d] = this.#around;
      const x = this.#position;
      // A smooth curve through the samples. Straight lines between them sound harsh.
      const value = b + 0.5 * x * (c - a + x * (2 * a - 5 * b + 4 * c - d + x * (3 * (b - c) + d - a)));
      for (const channel of channels) channel[index] = Math.max(-1, Math.min(1, value / 32768));
      this.#position += this.#step;
      while (this.#position >= 1) {
        this.#position -= 1;
        this.#around.shift();
        this.#around.push(samples[next++] ?? 0);
      }
    }
  }

  #hear(samples) {
    for (const sample of samples) {
      this.#sum += sample;
      this.#count += 1;
      this.#heardPosition += this.#step;
      if (this.#heardPosition < 1) continue;
      this.#heardPosition -= 1;
      const average = this.#sum / this.#count;
      this.#heard.push(Math.max(-32768, Math.min(32767, Math.round(average * 32768))));
      this.#sum = 0;
      this.#count = 0;
    }
    if (this.#heard.length < 200) return;
    this.#psion?.postMessage(Int16Array.from(this.#heard));
    this.#heard = [];
  }
}
registerProcessor('psion-speaker', PsionSpeaker);
