// A Psion Series 7: the emulator core, with its input, screen, memory and memory card.
import { CardError, CardVolume } from './card.js';
import { KeyQueue, PenQueue } from './input.js';

export const FRAMES_PER_SECOND = 64;
export const SCREEN_WIDTH = 640;
export const SCREEN_HEIGHT = 480;
export const SCREEN_BYTES = SCREEN_WIDTH * SCREEN_HEIGHT * 4;
export const ROM_BYTES = 16 * 1024 * 1024;
const RAM_BYTES = 32 * 1024 * 1024;
const CARD_BYTES = 32 * 1024 * 1024;

/** How long a key waits for EPOC to be idle before it's sent anyway. */
const LONGEST_KEY_WAIT = FRAMES_PER_SECOND / 4;

export class Machine {
  keys = new KeyQueue();
  pen = new PenQueue();
  frame = 0;
  hasCard = false;

  #core;
  #machine;
  /** Room in the core's memory to pass RAM and card images through. */
  #scratch;
  #pixels;
  #framesWaitingForIdle = 0;
  #startFrames;
  #firstCard;
  #waitingFiles = [];
  #activity = 0;
  #quietChecks = 0;

  /**
   * Starts a Psion. With `memory` from an earlier one, it restarts with its files still there.
   * `card` is the image of its memory card, or null for an empty one.
   */
  constructor(core, rom, memory = null, card = null) {
    if (rom.length !== ROM_BYTES) throw new Error('This isn’t a Series 7 ROM.');
    if (memory && memory.length !== RAM_BYTES) throw new Error('The saved memory is damaged.');
    this.#core = core;
    this.#scratch = core._malloc(Math.max(RAM_BYTES, CARD_BYTES, card?.length ?? 0));
    this.#pixels = core._malloc(SCREEN_BYTES);
    const romAddress = core._malloc(rom.length);
    core.HEAPU8.set(rom, romAddress);
    if (memory) {
      core.HEAPU8.set(memory, this.#scratch);
      this.#machine = core._psion_create_from_ram(romAddress, rom.length, this.#scratch);
    } else {
      this.#machine = core._psion_create(romAddress, rom.length);
    }
    core._free(romAddress);
    if (!this.#machine) throw new Error('There isn’t enough memory to start the Psion.');
    this.#firstCard = card;
    // EPOC takes a few seconds to start. Starting from saved memory is quicker.
    this.#startFrames = (memory ? 8 : 16) * FRAMES_PER_SECOND;
  }

  destroy() {
    this.#core._psion_destroy(this.#machine);
    this.#core._free(this.#scratch);
    this.#core._free(this.#pixels);
  }

  get isStarting() { return this.frame < this.#startFrames; }

  /** Runs 1/64 of a second of Psion time. */
  step() {
    const core = this.#core;
    const sample = this.pen.next(this.frame);
    if (sample) core._psion_set_pen(this.#machine, sample.x, sample.y, sample.isDown);
    this.frame += 1;
    if (!this.keys.isEmpty) {
      if (!this.#runUntilIdle() && this.#framesWaitingForIdle < LONGEST_KEY_WAIT) {
        // That ran a whole frame.
        this.#framesWaitingForIdle += 1;
        return;
      }
      this.#framesWaitingForIdle = 0;
      const event = this.keys.next();
      if (event) core._psion_set_key(this.#machine, event.key, event.isDown);
    }
    core._psion_run_frame(this.#machine);
  }

  #runUntilIdle() { return this.#core._psion_run_until_idle(this.#machine) !== 0; }

  /** Lets EPOC finish what it's doing, for up to two seconds of Psion time. */
  #rest() {
    for (let i = 0; i < 2 * FRAMES_PER_SECOND && !this.#runUntilIdle(); i++) this.frame += 1;
  }

  /** Copies the screen to `pixels`, unless it's the same as last time. Returns whether it did. */
  copyScreen(pixels) {
    if (!this.#core._psion_copy_screen(this.#machine, this.#pixels)) return false;
    pixels.set(this.#core.HEAPU8.subarray(this.#pixels, this.#pixels + SCREEN_BYTES));
    return true;
  }

  // Saving

  /**
   * What to keep to start another Psion with these files, or null while EPOC is still starting,
   * when it isn't safe to copy. `card` is null if EPOC is part-way through using it.
   */
  snapshot() {
    if (this.isStarting) return null;
    this.#rest();
    this.#core._psion_copy_ram(this.#machine, this.#scratch);
    const memory = this.#core.HEAPU8.slice(this.#scratch, this.#scratch + RAM_BYTES);
    const isBusy = this.#core._psion_card_is_busy(this.#machine);
    return { memory, card: isBusy || !this.hasCard ? null : this.cardImage() };
  }

  // Memory card

  cardImage() {
    const size = this.#core._malloc(4);
    const address = this.#core._psion_card(this.#machine, size);
    const count = this.#core.HEAPU32[size >> 2];
    this.#core._free(size);
    return address ? this.#core.HEAPU8.slice(address, address + count) : null;
  }

  #setCard(image) {
    this.#core.HEAPU8.set(image, this.#scratch);
    return this.#core._psion_set_card(this.#machine, this.#scratch, image.length) !== 0;
  }

  /** Files go on the card once EPOC has finished with it. Each is `{ name, data }`. */
  addFiles(files) { this.#waitingFiles.push(...files); }

  /**
   * Looks after the card. Call it about once a second.
   * Returns the names of files added and of those there was no room for, when there are any.
   */
  updateCard() {
    // EPOC never finishes starting if the card goes in too early.
    if (this.isStarting) return null;
    if (!this.hasCard) {
      this.hasCard = this.#setCard(this.#firstCard ?? CardVolume.formatted().image);
      this.#firstCard = null;
      this.#activity = this.#core._psion_card_activity(this.#machine);
      return null;
    }
    const activity = this.#core._psion_card_activity(this.#machine);
    this.#quietChecks = activity === this.#activity ? this.#quietChecks + 1 : 0;
    this.#activity = activity;
    if (this.#waitingFiles.length === 0 || this.#quietChecks < 2
      || this.#core._psion_card_is_busy(this.#machine) || !this.#runUntilIdle()) return null;

    const files = this.#waitingFiles;
    this.#waitingFiles = [];
    const result = { added: [], withoutRoom: [], isUnreadable: false };
    try {
      const volume = new CardVolume(this.cardImage());
      for (const { name, data } of files) {
        try {
          result.added.push(volume.add(name, data));
        } catch (error) {
          if (!(error instanceof CardError) || error.reason !== 'full') throw error;
          result.withoutRoom.push(name);
        }
      }
      if (result.added.length > 0) this.#setCard(volume.image);
    } catch (error) {
      if (!(error instanceof CardError)) throw error;
      return { added: [], withoutRoom: [], isUnreadable: true };
    }
    this.#activity = this.#core._psion_card_activity(this.#machine);
    return result;
  }

  get cardActivity() { return this.#activity; }
}
