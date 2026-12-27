// Sound on its way between the Psion and the device. Used by the machine and by the audio thread.

export const SAMPLE_RATE = 8000;
export const SAMPLES_PER_FRAME = SAMPLE_RATE / 64;

/** Sound waiting to be used, which evens out how irregularly it arrives. */
export class SampleQueue {
  #samples = [];
  #isFlowing = false;

  /**
   * `lead` is how much is gathered before any is used, so that a late delivery isn't heard. Any more
   * than `limit` and the oldest is dropped, so that sound doesn't fall behind.
   */
  constructor(lead, limit) {
    this.lead = lead;
    this.limit = limit;
  }

  add(samples) {
    for (const sample of samples) this.#samples.push(sample);
    if (this.#samples.length > this.limit) this.#samples.splice(0, this.#samples.length - this.lead);
    if (this.#samples.length >= this.lead) this.#isFlowing = true;
  }

  /** The next `count` samples, with silence for any that aren't there. */
  take(count) {
    const taken = new Array(count).fill(0);
    const available = this.#isFlowing ? Math.min(count, this.#samples.length) : 0;
    for (let index = 0; index < available; index++) taken[index] = this.#samples[index];
    this.#samples.splice(0, available);
    if (available < count) this.#isFlowing = false;
    return taken;
  }

  clear() {
    this.#samples = [];
    this.#isFlowing = false;
  }
}
