// What PsiWin does over the serial cable: files, and starting and closing programs.
// A port of PsionMachine+Link and PsionMachine+Programs.
import {
  bytes16, bytes32, encodeRequest, encodeText, itemsIn, kinds, LinkError, programsIn, replyTo, Request,
} from './files.js';
import { Key, stroke } from './keys.js';
import { LINK_CHANNEL, PLPSession } from './plp.js';

/**
 * Words at a fixed place on the Psion's screen, for telling what it's showing before pressing keys
 * on the user's behalf. Taken from English ROMs: 1.05(254) for the Series 7, 1.05(450) for the
 * netBook, whose screens are the same, and 1.05(260) for the Series 5mx.
 */
const landmarks = {
  /** The System screen's name, at the top of its toolbar. */
  systemScreen: (model) => (model.id === 'series5mx'
    ? { x: 578, y: 5, width: 54, height: 14, fingerprint: 0x547b223b58e3a0b4n }
    : { x: 580, y: 16, width: 54, height: 14, fingerprint: 0x9df279347514f904n }),
  /** The title of the System screen's "Link to desktop" or "Remote link" dialog. */
  linkDialog: (model) => (model.id === 'series5mx'
    ? { x: 214, y: 65, width: 110, height: 14, fingerprint: 0x931a27f31a8c75d3n }
    : { x: 214, y: 186, width: 130, height: 15, fingerprint: 0x3366d79403eaf740n }),
};

const END_OF_FILE = -25;

/** A way to stop a copy part-way. */
export class Cancellation {
  isCancelled = false;
  cancel() { this.isCancelled = true; }
  check() { if (this.isCancelled) throw new LinkError('cancelled'); }
}
const never = new Cancellation();

export class PsionLink {
  #machine;
  #session = new PLPSession();
  #isOn = false;
  #files = null;
  #commands = null;
  /** What's waiting for an event, or without `isWanted`, only for time to pass on the Psion. */
  #waiters = [];
  #requestNumber = 0;
  /** The last request. EPOC answers them in turn anyway. */
  #last = Promise.resolve();
  /** Psion time, in seconds. */
  #time = 0;

  constructor(machine) {
    this.#machine = machine;
    this.#time = machine.frame / 64;
    machine.link = this;
  }

  // The machine's end. It calls these as it runs.

  get isWaitingForPsion() { return this.#isOn && this.#waiters.some((waiter) => waiter.isWanted); }

  /** Passes on what EPOC sent, and returns what to send back. */
  exchange(received, time) {
    this.#time = time;
    if (!this.#isOn) return [];
    const keepAlive = this.isWaitingForPsion ? 0.015 : 1;
    const events = [...this.#session.receive(received, time), ...this.#session.tick(time, keepAlive)];
    for (const event of events) {
      if (event.type === 'lost') {
        this.#files = null;
        this.#commands = null;
        const lost = this.#waiters.filter((waiter) => waiter.isWanted);
        this.#waiters = this.#waiters.filter((waiter) => !waiter.isWanted);
        for (const waiter of lost) waiter.reject(new LinkError('noAnswer'));
      } else {
        const index = this.#waiters.findIndex((waiter) => waiter.isWanted?.(event));
        if (index >= 0) this.#waiters.splice(index, 1)[0].resolve(event);
      }
    }
    return this.#session.takeOutgoing();
  }

  endFrame(time) {
    this.#time = time;
    const finished = this.#waiters.filter((waiter) => waiter.deadline <= time);
    if (finished.length === 0) return;
    this.#waiters = this.#waiters.filter((waiter) => waiter.deadline > time);
    for (const waiter of finished) waiter.resolve(null);
  }

  /** The machine is stopping for good. */
  unplug() {
    this.disconnect();
    if (this.#machine.link === this) this.#machine.link = null;
  }

  // Waiting

  /** Waits for something to arrive, or returns null after a number of seconds of Psion time. */
  #event(seconds, isWanted) {
    return new Promise((resolve, reject) => {
      this.#waiters.push({ deadline: this.#time + seconds, isWanted, resolve, reject });
    });
  }

  /** Lets EPOC run for a number of seconds of its own time. */
  #pass(seconds) { return this.#event(seconds, null); }

  // Connecting

  /**
   * Connects to EPOC's Remote Link. If EPOC's end is off, as it is whenever it restarts, this goes
   * to the System screen and turns it on there.
   */
  async connect() {
    this.#isOn = true;
    try {
      while (this.#machine.isStarting) await this.#pass(0.25);
      if (await this.#connect(3)) return;
      if (!(await this.#turnOn())) throw new LinkError('noAnswer');
    } catch (error) {
      this.disconnect();
      throw error;
    }
  }

  /** Stops talking to EPOC. Its end stays ready to connect again. */
  disconnect() {
    this.#isOn = false;
    this.#session = new PLPSession();
    this.#files = null;
    this.#commands = null;
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const waiter of waiters) waiter.reject(new LinkError('off'));
  }

  async #connect(seconds) {
    const end = this.#time + seconds;
    while (this.#time < end) {
      if (this.#session.isConnected) return true;
      await this.#plugIn();
      this.#session.connect();
      if (await this.#event(1, (event) => event.type === 'connected')) return true;
    }
    return this.#session.isConnected;
  }

  /**
   * Unplugs the cable and plugs it in again. A Series 5mx looks for its other end then, and only
   * notices if the cable was out for a moment.
   */
  async #plugIn() {
    if (this.#machine.model.id !== 'series5mx') return;
    this.#machine.setCable(false);
    try { await this.#pass(0.1); } finally { this.#machine.setCable(true); }
  }

  /** Connects again after EPOC stops answering. */
  async #reconnect() {
    if (this.#machine.model.id !== 'series5mx') return this.#connect(10);
    // Once a Series 5mx has been off, its Remote Link doesn't answer until it's set again.
    return (await this.#connect(3)) || this.#turnOn();
  }

  async #turnOn() {
    // Off, Cable and Infrared go round in a circle, so three steps always reach Cable.
    for (let step = 0; step < 3; step++) {
      await this.#openLinkDialog();
      this.#type(Key.right);
      this.#type(Key.enter);
      if (await this.#connect(4)) return true;
    }
    return false;
  }

  /** Checks the screen first, because the same keys do other things elsewhere. */
  async #openLinkDialog() {
    if (!this.#shows('systemScreen')) {
      const { left, bottom } = this.#machine.model.icons;
      const [, , x, y] = [...left, ...bottom].find(([name]) => name === 'system');
      this.#machine.pen.move(x, y);
      this.#machine.pen.lift();
      await this.#pass(2);
    }
    if (!this.#shows('systemScreen')) throw new LinkError('noAnswer');
    const letterL = 76;
    this.#type(letterL, Key.control);
    await this.#pass(2);
    if (!this.#shows('linkDialog')) {
      // The control panel may be open on top, and keeps the keys to itself.
      this.#type(Key.escape);
      await this.#pass(1);
      this.#type(letterL, Key.control);
      await this.#pass(2);
    }
    if (!this.#shows('linkDialog')) throw new LinkError('noAnswer');
  }

  #type(key, modifier) { this.#machine.keys.type(stroke(key, modifier)); }
  #shows(name) { return this.#machine.shows(landmarks[name](this.#machine.model)); }

  // Files

  /** The letters of the disks in the Psion, without its ROM. */
  disks() {
    return this.#repeating(async () => {
      const { data } = await this.#request(Request.listDisks);
      return data.slice(0, 25).flatMap((kind, index) => (kind ? [String.fromCharCode(65 + index)] : []));
    });
  }

  /** What's in a folder, such as `C:\Documents\`. */
  contents(path) {
    return this.#repeating(async () => {
      // Hidden and system items too, folders, and each file's application.
      const wanted = 0x10000037;
      const handle = await this.#open(Request.openFolder, [...bytes32(wanted), ...encodeText(path)]);
      const items = [];
      for (;;) {
        const { status, data } = await this.#request(Request.readFolder, handle, true);
        items.push(...itemsIn(data));
        if (status !== 0 || data.length === 0) break;
      }
      await this.#request(Request.close, handle);
      return items;
    });
  }

  /** Copies a file to the Psion, replacing one with the same name. */
  async write(data, path, { progress = () => {}, cancellation = never } = {}) {
    // Bigger pieces need resending, which makes them much slower.
    const pieceSize = 1024;
    try {
      await this.#repeating(async () => {
        const handle = await this.#open(Request.replaceFile, [...bytes32(0x200), ...encodeText(path)]);
        for (let start = 0; start < data.length; start += pieceSize) {
          const piece = data.subarray(start, start + pieceSize);
          await this.#closing(handle, cancellation, () =>
            this.#request(Request.writeFile, [...handle, ...piece]));
          progress((start + piece.length) / data.length);
        }
        await this.#request(Request.close, handle);
      }, cancellation);
    } catch (error) {
      // Part of a file is worse than none.
      if (error.reason === 'cancelled' || error.reason === 'diskFull') await this.delete(path).catch(() => {});
      throw error;
    }
  }

  /** Copies a file from the Psion. */
  read(path, { size = 0, progress = () => {}, cancellation = never } = {}) {
    return this.#repeating(async () => {
      // Agenda lets others read a file it has open, but only if they share it completely.
      const sharedWithAny = 2;
      const handle = await this.#open(Request.openFile, [...bytes32(sharedWithAny), ...encodeText(path)]);
      const pieces = [];
      let count = 0;
      for (;;) {
        const { status, data } = await this.#closing(handle, cancellation, () =>
          this.#request(Request.readFile, [...handle, ...bytes32(512)], true));
        // A short piece isn't the end. An empty one is.
        if (data.length === 0) break;
        pieces.push(new Uint8Array(data));
        count += data.length;
        if (size > 0) progress(Math.min(count / size, 1));
        if (status !== 0) break;
      }
      await this.#request(Request.close, handle);
      const whole = new Uint8Array(count);
      let position = 0;
      for (const piece of pieces) {
        whole.set(piece, position);
        position += piece.length;
      }
      return whole;
    }, cancellation);
  }

  delete(path) { return this.#repeating(() => this.#request(Request.delete, encodeText(path))); }

  // Programs

  /** Opens a file in the program it belongs to. */
  open(path, kind) {
    const name = kinds[kind]?.program;
    if (!name) throw new LinkError('fileMissing');
    return this.#start(`Z:\\System\\Apps\\${name}\\${name}.app`, path);
  }

  /** Opens EPOC's installer on a `.sis` file. The user answers its questions on the Psion. */
  install(path) { return this.#start('Z:\\System\\Apps\\InstApp\\InstApp.app', path); }

  async #start(program, file) {
    const runProgram = 1;
    const runner = new TextEncoder().encode('Z:\\System\\Programs\\AppRun.exe');
    // Without the quotes, a name stops at its first space.
    const args = encodeText(`${program} O"${file}"`).slice(2);
    // The runner's path fills 128 bytes.
    const padding = new Array(128 - runner.length).fill(0);
    const [status = 0xff] = await this.#command([runProgram, ...runner, ...padding, args.length, ...args, 0]);
    if (status !== 0) throw new LinkError('refused', status);
  }

  /**
   * Does something with a file, first closing the program that has it open if EPOC says it's in
   * use. The program saves its changes. With a `kind`, the file is opened again afterwards if the
   * user was looking at it.
   */
  async releasing(path, kind, work) {
    try {
      return await work();
    } catch (error) {
      if (error.reason !== 'fileInUse') throw error;
    }
    const wasInFront = await this.closePrograms(path);
    try {
      return await work();
    } finally {
      if (wasInFront && kind) await this.open(path, kind).catch(() => {});
    }
  }

  /** Closes the programs that have a file open, which saves it. Returns whether one was in front. */
  async closePrograms(path) {
    const running = await this.#runningPrograms();
    const users = running.filter(({ document }) => document.toLowerCase() === path.toLowerCase());
    if (users.length === 0) return false;
    // The list starts with the one in front, but doesn't have the System screen.
    const wasInFront = users.includes(running[0]) && !this.#shows('systemScreen');
    const stopProgram = 3;
    for (const { name } of users) await this.#command([stopProgram, ...encodeText(name).slice(2), 0]);
    // The answer is the same whether it closes or not.
    for (let tries = 0; tries < 100; tries++) {
      const left = await this.#runningPrograms();
      if (!left.some((one) => users.some((user) => user.name === one.name && user.document === one.document))) {
        return wasInFront;
      }
      await this.#pass(0.1);
    }
    throw new LinkError('fileInUse');
  }

  async #runningPrograms() {
    const listPrograms = 2;
    return programsIn(await this.#command([listPrograms, 'C'.charCodeAt(0), 0]));
  }

  // Requests

  /** Asks EPOC's service for programs to do something. */
  #command(message) {
    return this.#exclusively(async () => this.#answer(message, await this.#commandChannel(), () => true));
  }

  async #open(request, args) {
    const { data } = await this.#request(request, args);
    if (data.length < 4) throw new LinkError('noAnswer');
    return data.slice(0, 4);
  }

  /** Closes a file if working with it fails, so EPOC doesn't keep it in use. */
  async #closing(handle, cancellation, work) {
    try {
      cancellation.check();
      return await work();
    } catch (error) {
      if (this.#session.isConnected) await this.#request(Request.close, handle).catch(() => {});
      throw error;
    }
  }

  #request(request, args = [], allowsEnd = false) {
    return this.#exclusively(async () => {
      const channel = await this.#fileChannel();
      const number = this.#nextNumber();
      const message = await this.#answer(
        encodeRequest(request, number, args), channel, (data) => replyTo(number, data) !== null);
      const reply = replyTo(number, message);
      if (reply.status !== 0 && !(allowsEnd && reply.status === END_OF_FILE)) throw LinkError.from(reply.status);
      return reply;
    });
  }

  #nextNumber() {
    this.#requestNumber = (this.#requestNumber + 1) & 0xffff;
    return this.#requestNumber;
  }

  async #answer(message, { local, remote }, isWanted) {
    this.#session.send(message, local, remote, this.#time);
    const event = await this.#event(30, ({ type, channel, data }) =>
      type === 'message' && channel === local && isWanted(data));
    if (!event) throw new LinkError('noAnswer');
    return event.data;
  }

  async #fileChannel() {
    this.#files ??= await this.#openChannel('SYS$RFSV.*');
    if (!this.#files) throw new LinkError('noAnswer');
    return this.#files;
  }

  async #commandChannel() {
    for (let tries = 0; tries < 3; tries++) {
      this.#commands ??= await this.#openChannel('SYS$RPCS.*');
      if (this.#commands) return this.#commands;
      // EPOC only starts this service when asked, and sometimes needs asking again.
      const registration = [0, ...bytes16(this.#nextNumber()), ...new TextEncoder().encode('SYS$RPCS')];
      this.#session.send(registration, LINK_CHANNEL, LINK_CHANNEL, this.#time);
      await this.#event(8, ({ type, channel }) => type === 'message' && channel === LINK_CHANNEL);
    }
    throw new LinkError('noAnswer');
  }

  async #openChannel(service) {
    const local = this.#session.open(service, this.#time);
    const event = await this.#event(15, ({ type, channel }) => type === 'opened' && channel === local);
    return event && event.remote !== null ? { local, remote: event.remote } : null;
  }

  /**
   * Runs `work`, and again from the beginning if the link drops part-way. After files go on or off
   * the memory card, it isn't ready for a moment, so this waits for it.
   */
  async #repeating(work, cancellation = never) {
    let drops = 0;
    let waits = 0;
    for (;;) {
      try {
        return await work();
      } catch (error) {
        if (error.reason === 'noAnswer' && drops < 3) {
          drops += 1;
          cancellation.check();
          if (!this.#isOn) throw new LinkError('off');
          if (!(await this.#reconnect())) throw new LinkError('noAnswer');
        } else if (error.reason === 'notReady' && waits < 20) {
          waits += 1;
          cancellation.check();
          await this.#pass(0.5);
        } else {
          throw error;
        }
      }
    }
  }

  /** One at a time, in the order they were asked for. */
  #exclusively(work) {
    const result = this.#last.then(() => {
      if (!this.#isOn) throw new LinkError('off');
      return work();
    });
    this.#last = result.catch(() => {});
    return result;
  }
}
