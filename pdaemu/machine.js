// A Psion: the emulator core, with its input, screen, sound, memory and memory card.
import { CardError, CardVolume } from './card.js';
import { KeyQueue, PenQueue } from './input.js';
import { models, NOT_A_ROM } from './models.js';
import { SampleQueue, SAMPLES_PER_FRAME } from './sound.js';

export const FRAMES_PER_SECOND = 64;
const CARD_BYTES = 32 * 1024 * 1024;
const SOUND_CAPACITY = 8192;
const SERIAL_CAPACITY = 4096;

/** How long a key waits for EPOC to be idle before it's sent anyway. */
const LONGEST_KEY_WAIT = FRAMES_PER_SECOND / 4;
/** How many seconds the clock can be behind before it's worth putting right. */
export const LARGEST_CLOCK_LAG = 10;

/** Finds which kind of Psion a ROM is for. Returns null if it isn't for any. */
export function identifyROM(core, rom) {
  const address = core._malloc(rom.length + 8);
  const found = (address + rom.length + 3) & ~3;
  core.HEAPU8.set(rom, address);
  const isKnown = core._psion_identify_rom(address, rom.length, found);
  const number = core.HEAPU32[found >> 2];
  core._free(address);
  return isKnown ? Object.values(models).find((model) => model.core === number) : null;
}

export class Machine {
  model;
  keys = new KeyQueue();
  pen = new PenQueue();
  frame = 0;
  hasCard = false;
  /** Whether the sample files are on the card, and that hasn't been saved. See worker.js. */
  hasSamples = false;
  hasClicks = false;
  isRecording = false;
  isPlaying = false;
  /** Called with what the Psion plays each frame, once it has started. */
  onSound = null;
  /** The other end of the serial cable, or null. See link.js. */
  link = null;
  microphone = new SampleQueue(1200, 4000);

  #core;
  #machine;
  /** Room in the core's memory to pass RAM and card images through. */
  #scratch;
  #pixels;
  #sound;
  #serial;
  #hasNewPixels = false;
  #framesWaitingForIdle = 0;
  #nextKeyFrame = 0;
  #startFrames;
  #firstCard;
  #newCard = null;
  #waitingFiles = [];
  #activity = 0;
  #quietChecks = 0;
  #faultCount = 0;
  #framesWithFaults = 0;
  /** When the Psion would have started if it had always kept time, in milliseconds. */
  #created;
  #skippedTime = 0;

  /**
   * Starts a Psion. With a `snapshot` it carries on from there. With only `memory` from an earlier
   * one, it restarts with its files still there. `card` is the image of its memory card, if there's
   * no snapshot, or null for an empty one.
   */
  constructor(core, rom, { snapshot = null, memory = null, card = null } = {}) {
    this.#core = core;
    this.model = identifyROM(core, rom);
    if (!this.model) throw new Error(NOT_A_ROM);
    if (memory && memory.length !== this.#ramSize) throw new Error('The saved memory is damaged.');
    const size = this.#start(rom, snapshot, memory, card);
    this.#scratch = core._malloc(size);
    this.#pixels = core._malloc(this.screenBytes);
    this.#sound = core._malloc(SOUND_CAPACITY * 2);
    this.#serial = core._malloc(SERIAL_CAPACITY);
    this.#created = Date.now();
    if (snapshot) {
      const { date, clockLag } = snapshot.details;
      const away = Math.max(0, this.#created - date);
      this.#created -= (this.runningTime + clockLag) * 1000 + away;
      this.#startFrames = 0;
      this.hasCard = this.cardImage() !== null;
      this.#activity = core._psion_card_activity(this.#machine);
    } else {
      // EPOC takes a while to start. Starting from saved memory is quicker.
      this.#startFrames =
        (memory ? this.model.savedStartTime : this.model.fullStartTime) * FRAMES_PER_SECOND;
    }
    this.#firstCard = card;
  }

  /** Creates the core's machine, and returns how much room passing things to it needs. */
  #start(rom, snapshot, memory, card) {
    const core = this.#core;
    const { core: model } = this.model;
    const withBytes = (bytes, use) => {
      const address = core._malloc(bytes.length);
      if (!address) throw new Error('There isn’t enough memory to start the Psion.');
      core.HEAPU8.set(bytes, address);
      try { return use(address); } finally { core._free(address); }
    };
    this.#machine = withBytes(rom, (address) => {
      if (snapshot) {
        return withBytes(snapshot.state, (state) => core._psion_create_from_state(
          model, address, rom.length, state, snapshot.state.length));
      }
      if (!memory) return core._psion_create(model, address, rom.length);
      return withBytes(memory, (ram) => core._psion_create_from_ram(model, address, rom.length, ram));
    });
    if (!this.#machine) {
      throw new Error(snapshot
        ? 'The Psion can’t carry on from where it was.'
        : 'There isn’t enough memory to start the Psion.');
    }
    return Math.max(this.#ramSize, CARD_BYTES, card?.length ?? 0);
  }

  destroy() {
    this.link?.unplug();
    this.#core._psion_destroy(this.#machine);
    for (const address of [this.#scratch, this.#pixels, this.#sound, this.#serial]) this.#core._free(address);
  }

  get #ramSize() { return this.#core._psion_ram_size(this.model.core); }
  get screenBytes() { return this.model.screenWidth * this.model.screenHeight * 4; }
  get isStarting() { return this.frame < this.#startFrames; }
  /** How long the Psion has run, in seconds of its own time. */
  get runningTime() { return this.#core._psion_running_time(this.#machine); }
  /** Whether EPOC itself has crashed, and only a restart helps. It takes a second to be sure. */
  get hasCrashed() { return this.#framesWithFaults >= FRAMES_PER_SECOND; }

  // Running

  /** Runs 1/64 of a second of Psion time. */
  step() {
    const core = this.#core;
    const sample = this.pen.next(this.frame);
    if (sample) core._psion_set_pen(this.#machine, sample.x, sample.y, sample.isDown);
    core._psion_set_clicks(this.#machine, this.hasClicks);
    this.frame += 1;
    this.#runWithKeys();

    const faults = core._psion_fault_count(this.#machine);
    this.#framesWithFaults = faults === this.#faultCount ? 0 : this.#framesWithFaults + 1;
    this.#faultCount = faults;
    this.link?.endFrame(this.frame / FRAMES_PER_SECOND);
    this.#exchangeSound();
  }

  #runWithKeys() {
    if (this.frame >= this.#nextKeyFrame && !this.keys.isEmpty) {
      if (!this.#runUntilIdle() && this.#framesWaitingForIdle < LONGEST_KEY_WAIT) {
        // That ran a whole frame.
        this.#framesWaitingForIdle += 1;
        this.#exchangeSerial(1);
        return;
      }
      this.#framesWaitingForIdle = 0;
      const event = this.keys.next();
      if (event) {
        this.#core._psion_set_key(this.#machine, event.key, event.isDown);
        this.#nextKeyFrame = this.frame + this.model.framesPerKey;
      }
    }
    // Files copy faster when each end hears from the other sooner.
    const parts = this.link?.isWaitingForPsion ? 8 : 1;
    for (let part = 1; part <= parts; part++) {
      this.#core._psion_run_part_frame(this.#machine, parts);
      this.#exchangeSerial(part / parts);
    }
  }

  #runUntilIdle() { return this.#core._psion_run_until_idle(this.#machine) !== 0; }

  /** Lets EPOC finish what it's doing, for up to two seconds of Psion time. */
  #rest() {
    for (let i = 0; i < 2 * FRAMES_PER_SECOND && !this.#runUntilIdle(); i++) this.frame += 1;
  }

  /**
   * Puts the Psion's clock right after a pause, such as while the app was in the background.
   * Alarms that were due then ring now.
   *
   * EPOC only expects the time to jump while it's off, so this switches it off for a moment.
   */
  catchUpClock(now = Date.now()) {
    const lag = this.clockLag(now);
    if (lag < LARGEST_CLOCK_LAG) return;
    const seconds = Math.round(lag);
    this.#core._psion_skip_time_when_off(this.#machine, seconds);
    this.#skippedTime += seconds;
    this.keys.type(this.model.off);
  }

  /** How many seconds the Psion's clock is behind. */
  clockLag(now = Date.now()) {
    return (now - this.#created) / 1000 - this.runningTime - this.#skippedTime;
  }

  // Serial cable

  #exchangeSerial(partOfFrame) {
    if (!this.link) return;
    const core = this.#core;
    const received = [];
    for (let count; (count = core._psion_read_serial(this.#machine, this.#serial, SERIAL_CAPACITY)) > 0;) {
      received.push(...core.HEAPU8.subarray(this.#serial, this.#serial + count));
    }
    const outgoing = this.link.exchange(received, (this.frame - 1 + partOfFrame) / FRAMES_PER_SECOND);
    for (let start = 0; start < outgoing.length; start += SERIAL_CAPACITY) {
      const part = outgoing.slice(start, start + SERIAL_CAPACITY);
      core.HEAPU8.set(part, this.#serial);
      core._psion_write_serial(this.#machine, this.#serial, part.length);
    }
  }

  /** A Series 5mx looks for its other end when the cable goes in. The others don't notice. */
  setCable(isIn) { this.#core._psion_plug_in_cable(this.#machine, isIn); }

  // Sound

  #exchangeSound() {
    const core = this.#core;
    const count = core._psion_read_sound(this.#machine, this.#sound, SOUND_CAPACITY);
    const wasRecording = this.isRecording;
    this.isRecording = core._psion_is_recording(this.#machine) !== 0;
    this.isPlaying = core._psion_is_playing(this.#machine) !== 0;
    // EPOC runs faster than real time while it starts.
    if (this.isStarting) return;

    if (this.onSound) {
      const length = this.isPlaying ? count : Math.max(count, SAMPLES_PER_FRAME);
      const played = new Int16Array(length);
      played.set(core.HEAP16.subarray(this.#sound >> 1, (this.#sound >> 1) + count));
      this.onSound(played);
    }
    if (!this.isRecording) return;
    if (!wasRecording) this.microphone.clear();
    core.HEAP16.set(this.microphone.take(SAMPLES_PER_FRAME), this.#sound >> 1);
    core._psion_write_sound(this.#machine, this.#sound, SAMPLES_PER_FRAME);
  }

  // Screen

  #updatePixels() {
    if (this.#core._psion_copy_screen(this.#machine, this.#pixels)) this.#hasNewPixels = true;
    return this.#core.HEAPU8.subarray(this.#pixels, this.#pixels + this.screenBytes);
  }

  /** Copies the screen to `pixels`, unless it's the same as last time. Returns whether it did. */
  copyScreen(pixels) {
    const latest = this.#updatePixels();
    if (!this.#hasNewPixels) return false;
    this.#hasNewPixels = false;
    pixels.set(latest);
    return true;
  }

  /** Whether part of the screen shows what the landmark does. See link.js. */
  shows({ x, y, width, height, fingerprint }) {
    const pixels = this.#updatePixels();
    // An FNV-1a hash of which pixels are dark.
    let hash = 0xcbf29ce484222325n;
    for (let row = y; row < y + height; row++) {
      for (let column = x; column < x + width; column++) {
        const start = (row * this.model.screenWidth + column) * 4;
        const isDark = pixels[start] + pixels[start + 1] + pixels[start + 2] < 384;
        hash = BigInt.asUintN(64, (hash ^ (isDark ? 1n : 0n)) * 0x100000001b3n);
      }
    }
    return hash === fingerprint;
  }

  // Saving

  /**
   * Everything the Psion is doing, with its memory card, for another to carry on from. Null while
   * EPOC is still starting, or if it has crashed.
   */
  snapshot() {
    if (this.isStarting || this.hasCrashed) return null;
    // Keys and the pen may have been let go of since the last frame. EPOC would never hear of it.
    for (let i = 0; i < 2 * FRAMES_PER_SECOND && !(this.keys.isEmpty && this.pen.isEmpty); i++) this.step();
    const core = this.#core;
    const size = core._psion_state_size(this.#machine);
    const address = core._malloc(size);
    if (!address) return null;
    core._psion_save_state(this.#machine, address);
    const state = core.HEAPU8.slice(address, address + size);
    core._free(address);
    return { details: { date: Date.now(), clockLag: this.clockLag(), hasOldCard: this.hasOldCard }, state };
  }

  /**
   * What to keep to start another Psion with these files, or null while EPOC is still starting,
   * when it isn't safe to copy. `card` is null if EPOC is part-way through using it.
   */
  files() {
    if (this.isStarting) return null;
    this.#rest();
    this.#core._psion_copy_ram(this.#machine, this.#scratch);
    const memory = this.#core.HEAPU8.slice(this.#scratch, this.#scratch + this.#ramSize);
    const isBusy = this.#core._psion_card_is_busy(this.#machine);
    return { memory, card: this.#newCard?.slice() ?? (isBusy || !this.hasCard ? null : this.cardImage()) };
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

  emptyCard() { return this.model.hasShortFileNames ? CardVolume.formattedPack() : CardVolume.formatted(); }

  /** Whether what's on the card is about to change, or EPOC is part-way through using it. */
  get isCardBusy() {
    return this.#waitingFiles.length > 0 || this.#core._psion_card_is_busy(this.#machine) !== 0;
  }

  /** Whether the card that's in is about to be replaced. */
  get hasOldCard() { return this.#newCard !== null; }

  /** Changes everything on the card, once EPOC has finished with it. */
  replaceCard(image) { this.#newCard = image; }

  /**
   * Files go on the card once EPOC has finished with it. Each is `{ name, data }`, and can have a
   * `folder`. With `isOnce`, a file that's there already stays as it is. One with `onAdded` has it
   * called with the name it got, or null if there was no room, and isn't in what `updateCard` returns.
   */
  addFiles(files) { this.#waitingFiles.push(...files); }

  /**
   * Looks after the card. Call it about once a second.
   * Returns the names of files added and of those there was no room for, when there are any.
   */
  updateCard() {
    // EPOC never finishes starting if the card goes in too early.
    if (this.isStarting) return null;
    if (!this.hasCard) {
      this.hasCard = this.#setCard(this.#firstCard ?? this.emptyCard().image);
      this.#firstCard = null;
      this.#activity = this.#core._psion_card_activity(this.#machine);
      return null;
    }
    const activity = this.#core._psion_card_activity(this.#machine);
    this.#quietChecks = activity === this.#activity ? this.#quietChecks + 1 : 0;
    this.#activity = activity;
    if ((this.#waitingFiles.length === 0 && !this.#newCard) || this.#quietChecks < 2
      || this.#core._psion_card_is_busy(this.#machine) || !this.#runUntilIdle()) return null;

    if (this.#newCard) {
      this.#setCard(this.#newCard);
      this.#newCard = null;
      this.#activity = this.#core._psion_card_activity(this.#machine);
      return null;
    }
    const files = this.#waitingFiles;
    this.#waitingFiles = [];
    const result = { added: [], withoutRoom: [], isUnreadable: false };
    try {
      const volume = new CardVolume(this.cardImage());
      const finished = [];
      let isChanged = false;
      for (const { name, data, folder, isOnce, onAdded } of files) {
        let added = null;
        try {
          added = volume.add(name, data, { folder: folder ?? this.model.folderFor(name), isOnce });
          isChanged = true;
        } catch (error) {
          if (!(error instanceof CardError) || error.reason !== 'full') throw error;
        }
        if (onAdded) finished.push(() => onAdded(added));
        else if (added) result.added.push(added);
        else result.withoutRoom.push(name);
      }
      if (isChanged) this.#setCard(volume.image);
      for (const finish of finished) finish();
    } catch (error) {
      if (!(error instanceof CardError)) throw error;
      for (const { onAdded } of files) onAdded?.(null);
      return { added: [], withoutRoom: [], isUnreadable: true };
    }
    this.#activity = this.#core._psion_card_activity(this.#machine);
    return result;
  }

  get cardActivity() { return this.#activity; }
}
