// Queues that feed keys and the pen to the Psion at a pace EPOC can follow.
import { isModifier } from './keys.js';

/** Key presses waiting to be sent, one per frame. */
export class KeyQueue {
  #events = [];
  #held = new Set();
  /** Modifiers that will be down once everything queued has been sent. */
  #modifiersAtEnd = new Set();

  get isEmpty() { return this.#events.length === 0; }

  press(key) {
    if (isModifier(key)) this.#modifiersAtEnd.add(key);
    this.#events.push({ key, isDown: true });
  }

  release(key) {
    if (isModifier(key)) this.#modifiersAtEnd.delete(key);
    this.#events.push({ key, isDown: false });
  }

  /** Types one stroke whatever modifiers are held, because it may need different ones on a Psion. */
  type({ key, modifier }) {
    const restored = [...this.#modifiersAtEnd].filter((held) => held !== modifier).sort((a, b) => a - b);
    const isAdded = modifier !== null && !this.#modifiersAtEnd.has(modifier);
    for (const held of restored) this.release(held);
    if (isAdded) this.press(modifier);
    this.press(key);
    this.release(key);
    if (isAdded) this.release(modifier);
    for (const held of restored) this.press(held);
  }

  releaseAll() {
    this.#events = this.#events.filter((event) => !event.isDown);
    const queued = new Set(this.#events.map((event) => event.key));
    for (const key of this.#held) if (!queued.has(key)) this.#events.push({ key, isDown: false });
    this.#modifiersAtEnd.clear();
  }

  /** The next event that changes a key, removed from the queue. */
  next() {
    while (this.#events.length > 0) {
      const event = this.#events.shift();
      if (event.isDown === this.#held.has(event.key)) continue;
      if (event.isDown) this.#held.add(event.key); else this.#held.delete(event.key);
      return event;
    }
    return null;
  }
}

/** Feeds pen movement one step per frame, holding short taps long enough to register. */
export class PenQueue {
  /** How long the pen stays at its last point before it lifts, so EPOC reads the end of a stroke. */
  static holdFrames = 8;
  /** How long the pen stays where it went down, so EPOC reads the start of a quick stroke. */
  static startFrames = 4;
  static releaseFrames = 4;

  #samples = [];
  #current = null;
  #changedAt = -1000;
  #movedAt = -1000;

  get isEmpty() { return this.#samples.length === 0; }

  move(x, y) {
    const sample = { x, y, isDown: true };
    // Keep the point where the pen went down; later points only matter if they're the latest.
    if (this.#samples.at(-1)?.isDown && this.#samples.at(-2)?.isDown) {
      this.#samples[this.#samples.length - 1] = sample;
    } else {
      this.#samples.push(sample);
    }
  }

  lift() {
    const last = this.#samples.at(-1) ?? this.#current;
    if (last?.isDown) this.#samples.push({ ...last, isDown: false });
  }

  next(frame) {
    const sample = this.#samples[0];
    if (!sample) return null;
    if (sample.isDown !== (this.#current?.isDown ?? false)) {
      const isReady = sample.isDown
        ? frame - this.#changedAt >= PenQueue.releaseFrames
        : frame - this.#movedAt >= PenQueue.holdFrames;
      if (!isReady) return null;
      this.#changedAt = frame;
    } else if (sample.isDown && frame - this.#changedAt < PenQueue.startFrames) {
      return null;
    }
    if (sample.isDown) this.#movedAt = frame;
    this.#samples.shift();
    this.#current = sample;
    return sample;
  }
}

/**
 * The keys down on the on-screen keyboard.
 *
 * Shift, Ctrl and Fn work two ways: held while other keys are pressed, or tapped first, when they
 * stay down for the next key.
 */
export class TouchKeys {
  /** Each modifier that's down: `state` is touched, waiting or cancelled. */
  #modifiers = new Map();
  #others = new Set();

  get hasModifier() { return this.#modifiers.size > 0; }

  isDown(key) { return this.#modifiers.has(key) || this.#others.has(key); }

  touch(key) {
    if (isModifier(key)) {
      const modifier = this.#modifiers.get(key);
      if (!modifier) {
        this.#modifiers.set(key, { state: 'touched', isUsed: false });
        return [{ key, isDown: true }];
      }
      // Tapping it again cancels it.
      if (modifier.state === 'waiting') modifier.state = 'cancelled';
      return [];
    }
    if (this.#others.has(key)) return [];
    // The next key went down before the last came up: the tapped modifiers were for that one.
    const changes = this.#releaseUsedModifiers();
    this.#others.add(key);
    for (const modifier of this.#modifiers.values()) modifier.isUsed = true;
    return [...changes, { key, isDown: true }];
  }

  lift(key) {
    if (isModifier(key)) {
      const modifier = this.#modifiers.get(key);
      if (!modifier || modifier.state === 'waiting') return [];
      if (modifier.state === 'touched' && !modifier.isUsed) {
        modifier.state = 'waiting';
        return [];
      }
      this.#modifiers.delete(key);
      return [{ key, isDown: false }];
    }
    if (!this.#others.delete(key)) return [];
    return [{ key, isDown: false }, ...(this.#others.size === 0 ? this.#releaseUsedModifiers() : [])];
  }

  releaseAll() {
    const keys = [...this.#others, ...this.#modifiers.keys()];
    this.#others.clear();
    this.#modifiers.clear();
    return keys.map((key) => ({ key, isDown: false }));
  }

  #releaseUsedModifiers() {
    const changes = [];
    for (const [key, { state, isUsed }] of this.#modifiers) {
      if (state !== 'waiting' || !isUsed) continue;
      this.#modifiers.delete(key);
      changes.push({ key, isDown: false });
    }
    return changes;
  }
}
