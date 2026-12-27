// Runs the Psion away from the page, so neither holds the other up.
import createPsion from './engine/psion.js';
import { FRAMES_PER_SECOND, Machine, ROM_BYTES, SCREEN_BYTES } from './machine.js';
import * as storage from './storage.js';

const KNOWN_ROMS = {
  '8e78d474185b443d10267d18446f2524b49fdfcc': '1.05 (254), build 756',
  '288e9ecaf67f56794e65bf2cf90fbd54a5c8eb4a': '1.05 (254), build 754',
};
const FRAME_TIME = 1000 / FRAMES_PER_SECOND;
/** Changes are saved once the user has paused for this long… */
const QUIET_BEFORE_SAVE = 4000;
/** …or has been busy for this long. */
const LONGEST_UNSAVED = 30000;

let core = null;
let machine = null;
let rom = null;
let isVisible = true;
let isRunning = false;
/** When the first and latest changes since the last save were, or null if there are none. */
let changes = null;
let savedCardActivity = 0;
let saving = Promise.resolve(true);
const freeBuffers = [new ArrayBuffer(SCREEN_BYTES), new ArrayBuffer(SCREEN_BYTES)];

const post = (type, details = {}, transfer = []) => self.postMessage({ type, ...details }, transfer);

// Running

const channel = new MessageChannel();
channel.port1.onmessage = () => run();
/** Timers wait at least 4 ms, which a device that's behind can't spare. */
function runAfter(delay) {
  if (delay > 1) setTimeout(run, delay); else channel.port2.postMessage(null);
}

let deadline = 0;
let meter = { start: 0, work: 0, frames: 0 };

function startRunning() {
  if (isRunning || !machine || !isVisible) return;
  isRunning = true;
  deadline = performance.now();
  meter = { start: deadline, work: 0, frames: 0 };
  runAfter(0);
}

function run() {
  if (!machine || !isVisible) {
    isRunning = false;
    return;
  }
  try {
    const started = performance.now();
    const isStarting = machine.isStarting;
    for (let i = 0; i < (isStarting ? 8 : 1); i++) machine.step();
    showScreen();
    if (machine.frame % FRAMES_PER_SECOND === 0) everySecond();
    const now = performance.now();
    if (isStarting) {
      deadline = now;
      meter = { start: now, work: 0, frames: 0 };
      runAfter(0);
      return;
    }
    measure(now - started, now);
    deadline += FRAME_TIME;
    // Too slow to keep up, or back from the background: carry on from here.
    if (now > deadline + 100) deadline = now;
    runAfter(deadline - now);
  } catch (error) {
    // The core can't carry on, but what was saved last is still good.
    isRunning = false;
    machine = null;
    core = null;
    post('stopped', { message: String(error) });
  }
}

function showScreen() {
  const buffer = freeBuffers.at(-1);
  if (!buffer || !machine.copyScreen(new Uint8Array(buffer))) return;
  freeBuffers.pop();
  post('screen', { buffer }, [buffer]);
}

function measure(work, now) {
  meter.work += work;
  meter.frames += 1;
  const elapsed = now - meter.start;
  if (elapsed < 1000) return;
  const emulated = meter.frames * FRAME_TIME;
  post('performance', { speed: emulated / elapsed, load: meter.work / emulated });
  meter = { start: now, work: 0, frames: 0 };
}

function everySecond() {
  const result = machine.updateCard();
  if (result) post('files', result);
  if (machine.cardActivity !== savedCardActivity || result?.added.length) noteChange();
  const now = performance.now();
  if (changes && (now - changes.latest > QUIET_BEFORE_SAVE || now - changes.first > LONGEST_UNSAVED)) {
    save();
  }
}

// Saving

const saver = new Worker(new URL('saver.js', import.meta.url), { type: 'module' });
const unfinishedSaves = new Map();
let lastSave = 0;
saver.onmessage = ({ data: { id, problem } }) => {
  const { resolve, reject } = unfinishedSaves.get(id);
  unfinishedSaves.delete(id);
  if (problem === undefined) resolve(); else reject(new Error(problem));
};

let hasSaverFailed = false;
const saverFailure = () => new Error('Saving isn’t working. Reopen the app.');
saver.onerror = () => {
  hasSaverFailed = true;
  for (const { reject } of unfinishedSaves.values()) reject(saverFailure());
  unfinishedSaves.clear();
};

/** Compresses and saves all the items together. Their bytes can't be used afterwards. */
function saveCompressed(items) {
  if (hasSaverFailed) return Promise.reject(saverFailure());
  const id = ++lastSave;
  return new Promise((resolve, reject) => {
    unfinishedSaves.set(id, { resolve, reject });
    saver.postMessage({ id, items }, Object.values(items).map((bytes) => bytes.buffer));
  });
}

function noteChange() {
  const now = performance.now();
  changes = { first: changes?.first ?? now, latest: now };
  if (machine) savedCardActivity = machine.cardActivity;
}

/** Saves the Psion's memory and card together. Returns whether they're saved. */
function save() {
  if (!machine || !rom || !changes) return saving;
  const snapshot = machine.snapshot();
  if (!snapshot) return saving;
  const unsaved = changes;
  changes = null;
  const items = { [`memory-${rom.hash}`]: snapshot.memory };
  if (snapshot.card) items.card = snapshot.card;
  // Sent now, not after the save before it, because iOS may be about to close the app.
  const finished = saveCompressed(items);
  saving = (async () => {
    try {
      await finished;
      post('saved');
      return true;
    } catch (error) {
      changes ??= { first: performance.now(), latest: unsaved.latest };
      post('problem', { message: `The Psion couldn’t be saved. ${error.message}` });
      return false;
    }
  })();
  return saving;
}

// Starting

async function identify(data) {
  if (data.byteLength !== ROM_BYTES) {
    throw new Error('This isn’t a Series 7 ROM. Choose a 16 MB Series 7 ROM file.');
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', data));
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { data: new Uint8Array(data), hash, version: KNOWN_ROMS[hash] ?? null };
}

async function start(newROM) {
  core ??= await createPsion({ print() {}, printErr() {} });
  const [memory, card] = await Promise.all(
    [`memory-${newROM.hash}`, 'card'].map(async (key) => {
      const saved = await storage.load(key);
      return saved ? storage.decompress(saved) : null;
    }));
  machine?.destroy();
  machine = null;
  machine = new Machine(core, newROM.data, memory, card);
  rom = newROM;
  // A new Psion is worth keeping as soon as it has started.
  changes = memory ? null : { first: performance.now(), latest: performance.now() };
  savedCardActivity = 0;
  post('started', { version: rom.version });
  startRunning();
}

/** Saves, or says why the Psion shouldn't be replaced yet. */
async function saveOrThrow() {
  if (!(await save())) throw new Error('The Psion is still running, because it couldn’t be saved.');
}

const requests = {
  async load() {
    const data = await storage.load('rom');
    if (data) await start(await identify(data)); else post('needsROM');
  },
  async importROM({ data }) {
    const newROM = await identify(data);
    await saveOrThrow();
    await storage.save({ rom: data });
    await start(newROM);
  },
  async restart() {
    await saveOrThrow();
    await start(rom);
  },
  async prepareToUpdate() {
    if (machine) await saveOrThrow();
    post('readyToUpdate');
  },
  async erase() {
    await saving;
    await storage.remove(`memory-${rom.hash}`);
    await start(rom);
  },
};

const signals = {
  key({ key, isDown }) {
    if (isDown) machine?.keys.press(key); else machine?.keys.release(key);
    noteChange();
  },
  type({ stroke }) {
    machine?.keys.type(stroke);
    noteChange();
  },
  pen({ x, y }) {
    machine?.pen.move(x, y);
    noteChange();
  },
  liftPen() { machine?.pen.lift(); },
  releaseKeys() { machine?.keys.releaseAll(); },
  addFiles({ files }) {
    machine?.addFiles(files.map(({ name, data }) => ({ name, data: new Uint8Array(data) })));
  },
  buffer({ buffer }) { freeBuffers.push(buffer); },
  hide() {
    // iOS may close the app at any time from now on.
    machine?.keys.releaseAll();
    machine?.pen.lift();
    save();
    isVisible = false;
  },
  show() {
    isVisible = true;
    startRunning();
  },
};

// Requests replace the Psion, so they happen one at a time.
let lastRequest = Promise.resolve();
self.onmessage = ({ data: message }) => {
  if (Object.hasOwn(signals, message.type)) {
    signals[message.type](message);
    return;
  }
  lastRequest = lastRequest.then(async () => {
    try {
      await requests[message.type](message);
    } catch (error) {
      post(machine ? 'problem' : 'failed', { message: error?.message ?? String(error) });
    }
  });
};
