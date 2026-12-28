// Runs the Psion away from the page, so neither holds the other up.
import { CardVolume } from './card.js';
import createPsion from './engine/psion.js';
import { Cancellation, PsionLink } from './link.js';
import { FRAMES_PER_SECOND, identifyROM, Machine } from './machine.js';
import { knownROMs, LARGEST_ROM, models, NOT_A_ROM } from './models.js';
import * as storage from './storage.js';

const FRAME_TIME = 1000 / FRAMES_PER_SECOND;
/** Changes are saved once the user has paused for this long… */
const QUIET_BEFORE_SAVE = 4000;
/** …or has been busy for this long. */
const LONGEST_UNSAVED = 30000;
/** How long the speaker stays on after a sound, in frames, so the next one starts at once. */
const FRAMES_TO_KEEP_SPEAKER = 10 * FRAMES_PER_SECOND;

let core = null;
let machine = null;
/** `{ data, hash, model, version }` */
let rom = null;
let isVisible = true;
let isRunning = false;
/** When the first and latest changes since the last save were, or null if there are none. */
let changes = null;
let savedCardActivity = 0;
let saving = Promise.resolve(true);
let freeBuffers = [];
/** Whether the clock may need putting right. */
let hasBeenAway = true;
/** Whether EPOC has started. Keys and taps before then can stop its programs opening. */
let isReady = false;
/** Whether the machine carried on from a saved state, which hasn't been seen to work yet. */
let isTryingState = false;
let lastCrash = -Infinity;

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
  hasBeenAway = true;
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
    if (!isStarting && !isReady) {
      isReady = true;
      post('ready');
    }
    if (hasBeenAway && !isStarting) {
      hasBeenAway = false;
      machine.catchUpClock();
    }
    for (let i = 0; i < (isStarting ? 8 : 1); i++) machine.step();
    showScreen();
    showRecording();
    if (machine.hasCrashed) {
      isRunning = false;
      recover();
      return;
    }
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
  if (isTryingState) {
    isTryingState = false;
    storage.save({ [`trying-${rom.hash}`]: null }).catch(() => {});
  }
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

/** Restarts a Psion whose EPOC has crashed. If that doesn't last, only the user can decide. */
function recover() {
  const isAgain = performance.now() - lastCrash < 60000;
  lastCrash = performance.now();
  if (isAgain) {
    post('problem', { message: 'The Psion keeps crashing. In Settings you can restart it, or erase it to start as new.' });
    return;
  }
  handle(async () => {
    await restart();
    post('problem', { message: 'The Psion crashed, so it was restarted. Your saved files stay, but changes you hadn’t saved in open documents are lost.' });
  });
}

// Sound

/** Goes to the audio thread. See speaker.js. */
let speaker = null;
let hasClicks = false;
let quietFrames = Infinity;
let isRecording = false;

function playSound(samples) {
  if (machine.isPlaying || samples.some((sample) => sample !== 0)) {
    if (quietFrames > FRAMES_TO_KEEP_SPEAKER) post('sound', { isOn: true });
    quietFrames = 0;
  } else {
    quietFrames += 1;
    if (quietFrames === FRAMES_TO_KEEP_SPEAKER + 1) post('sound', { isOn: false });
  }
  if (quietFrames <= FRAMES_TO_KEEP_SPEAKER) speaker?.postMessage(samples, [samples.buffer]);
}

function showRecording() {
  if (machine.isRecording === isRecording) return;
  isRecording = machine.isRecording;
  post('recording', { isOn: isRecording });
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

/** Compresses `bytes` and saves them together with `values`. The bytes can't be used afterwards. */
function saveCompressed(bytes, values) {
  if (hasSaverFailed) return Promise.reject(saverFailure());
  const id = ++lastSave;
  return new Promise((resolve, reject) => {
    unfinishedSaves.set(id, { resolve, reject });
    saver.postMessage({ id, bytes, values }, Object.values(bytes).map((item) => item.buffer));
  });
}

function noteChange() {
  const now = performance.now();
  changes = { first: changes?.first ?? now, latest: now };
  if (machine) savedCardActivity = machine.cardActivity;
}

/** So a later save always has a higher number, even if the device's clock was put back. */
let lastNumber = 0;
const nextNumber = () => (lastNumber = Math.max(lastNumber + 1, Date.now()));

/**
 * Saves what the Psion is doing, with its files. Returns whether they're saved. Unless `always`,
 * nothing happens if nothing has changed.
 *
 * The state goes first, because there may be very little time. The files are for when a state can't
 * be used: after a crash, or an update to the core.
 */
function save({ always = false, withState = true } = {}) {
  if (!machine || !rom || !(changes || always)) return saving;
  const { hash, model } = rom;
  const state = withState ? machine.snapshot() : null;
  const files = machine.files();
  if (!files) return saving;
  const unsaved = changes ?? { latest: performance.now() };
  changes = null;
  const number = nextNumber();

  // Sent now, not after the save before it, because iOS may be about to close the app.
  const parts = [];
  if (state) {
    isTryingState = false;
    parts.push(saveCompressed(
      { [`state-${hash}`]: state.state },
      { [`details-${hash}`]: { ...state.details, number }, [`trying-${hash}`]: null }));
  }
  const bytes = { [`memory-${hash}`]: files.memory };
  const values = { [`memory-number-${hash}`]: number };
  if (files.card) {
    bytes[`card-${model.id}`] = files.card;
    values[`card-number-${model.id}`] = number;
    if (machine.hasSamples) values[`samples-${model.id}`] = true;
  }
  // An older state would bring back older files.
  if (!state) Object.assign(values, noState(hash));
  parts.push(saveCompressed(bytes, values));
  saving = (async () => {
    try {
      await Promise.all(parts);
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

const noState = (hash) => ({ [`state-${hash}`]: null, [`details-${hash}`]: null, [`trying-${hash}`]: null });

// Starting

const loadCore = async () => { core ??= await createPsion({ print() {}, printErr() {} }); };

async function identify(buffer) {
  await loadCore();
  const data = new Uint8Array(buffer);
  const model = data.length <= LARGEST_ROM ? identifyROM(core, data) : null;
  if (!model) throw new Error(NOT_A_ROM);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', data));
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { data, hash, model, version: knownROMs[hash] ?? null };
}

async function loadCompressed(key) {
  const saved = await storage.load(key);
  return saved ? storage.decompress(saved) : null;
}

/** The state to carry on from, or null if there isn't one that can be used. */
async function loadSnapshot(hash) {
  const [details, isTrying, memoryNumber] = await Promise.all(
    [`details-${hash}`, `trying-${hash}`, `memory-number-${hash}`].map(storage.load));
  if (!details) return null;
  // One that stops the app or the Psion working mustn't do so every time. Files saved since it
  // would be lost with it.
  if (isTrying || details.number < (memoryNumber ?? 0)) {
    await storage.save(noState(hash));
    return null;
  }
  try {
    await storage.save({ [`trying-${hash}`]: true });
    return { details, state: await loadCompressed(`state-${hash}`) };
  } catch {
    return null;
  }
}

/** What a Psion was last doing, with its files. */
async function loadLast({ hash, model }) {
  const snapshot = await loadSnapshot(hash);
  const [memory, card, cardNumber] = await Promise.all([
    loadCompressed(`memory-${hash}`), loadCompressed(`card-${model.id}`), storage.load(`card-number-${model.id}`),
  ]);
  const { hasOldCard = false, number } = snapshot?.details ?? {};
  // The card may have been in this kind of Psion with another ROM since.
  return { snapshot, memory, card, hasNewerCard: hasOldCard || cardNumber > number };
}

/** Starts a Psion from a state the user kept, as `loadLast` gives it, or from where it was last. */
async function start(newROM, kept = null) {
  await loadCore();
  const { hash, model, data } = newROM;
  const { snapshot, memory, card, hasNewerCard } = kept ?? await loadLast(newROM);
  const roms = (await storage.keys()).filter((key) => String(key).startsWith('rom-'));

  stopMachine();
  let resumed = null;
  if (snapshot?.state) {
    try {
      resumed = new Machine(core, data, { snapshot });
      if (card && hasNewerCard) resumed.replaceCard(card);
    } catch {
      // Such as after an update to the core. Its files are still there.
    }
  }
  machine = resumed ?? new Machine(core, data, { memory, card });
  machine.hasClicks = hasClicks;
  machine.onSound = playSound;
  rom = newROM;
  isTryingState = resumed !== null && !kept;
  isReady = false;
  // A new Psion is worth keeping as soon as it has started.
  changes = (memory || resumed) && !kept ? null : { first: performance.now(), latest: performance.now() };
  savedCardActivity = machine.cardActivity;
  freeBuffers = [new ArrayBuffer(machine.screenBytes), new ArrayBuffer(machine.screenBytes)];
  post('started', {
    model: model.id, version: rom.version,
    available: Object.keys(models).filter((id) => roms.includes(`rom-${id}`)),
  });
  startRunning();
  showStates().catch(() => {});
  addSamples().catch(() => {});
  return { isExact: resumed !== null };
}

/** Each machine's card gets the sample files once, so any the user deletes stay deleted. */
async function addSamples() {
  const adding = machine;
  const { id, hasSamples } = adding.model;
  if (!hasSamples || await storage.load(`samples-${id}`)) return;
  const samples = await (await fetch(new URL('samples.json', import.meta.url))).json();
  adding.addFiles(Object.entries(samples).map(([name, data]) => ({
    name, data: Uint8Array.from(atob(data), (character) => character.charCodeAt(0)), folder: 'Samples', isOnce: true,
    // If there's no room, they're tried again next time.
    onAdded(added) {
      if (added === null || adding !== machine) return;
      adding.hasSamples = true;
      noteChange();
    },
  })));
}

// States the user keeps

const keptPrefix = () => `kept-${rom.hash}-`;

/** Tells the page what's kept of this Psion, latest first. */
async function showStates() {
  const { hash } = rom;
  const prefix = keptPrefix();
  const keys = (await storage.keys()).filter((key) => String(key).startsWith(prefix));
  const states = await Promise.all(keys.map(storage.load));
  if (hash !== rom?.hash) return;
  post('states', {
    states: states.filter(Boolean).sort((a, b) => b.date - a.date)
      .map(({ id, name, date, screen }) => ({ id, name, date, screen })),
  });
}

async function keepState(name, screen) {
  const snapshot = machine?.snapshot();
  const files = snapshot && machine.files();
  if (!files) {
    throw new Error('The Psion’s state can’t be saved while it’s starting or after it has crashed. If it’s starting, try again in a few seconds.');
  }
  const id = crypto.randomUUID();
  const key = `${rom.hash}-${id}`;
  try {
    await saveCompressed(
      { [`kept-state-${key}`]: snapshot.state, [`kept-memory-${key}`]: files.memory },
      { [`kept-${key}`]: { id, name, date: Date.now(), screen, details: snapshot.details } });
  } catch (error) {
    throw new Error(`The state couldn’t be saved. ${error.message}`);
  }
  await showStates();
}

function stopMachine() {
  if (quietFrames <= FRAMES_TO_KEEP_SPEAKER) post('sound', { isOn: false });
  quietFrames = Infinity;
  if (isRecording) post('recording', { isOn: false });
  isRecording = false;
  link = null;
  machine?.destroy();
  machine = null;
}

/** Restarts EPOC. Files stay, but changes in open documents are lost. */
async function restart() {
  await saveOrThrow({ withState: false });
  await start(rom);
}

/** Saves, or says why the Psion shouldn't be replaced yet. */
async function saveOrThrow(options = {}) {
  if (!(await save({ always: true, ...options }))) {
    throw new Error('The Psion is still running, because it couldn’t be saved.');
  }
}

const requests = {
  async keepState({ name, screen }) {
    await keepState(name, screen);
    post('kept', { name });
  },
  /** Goes back to a state. The memory card's files stay as they are now. */
  async restoreState({ id, keepsCurrent, screen }) {
    const key = `${rom.hash}-${id}`;
    const kept = await storage.load(`kept-${key}`);
    if (!kept) throw new Error('That state isn’t there any more.');
    if (machine?.isCardBusy) throw new Error('The Psion is using its memory card. Try again in a few seconds.');
    if (keepsCurrent) await keepState(`Before “${kept.name}”`, screen);
    // The Psion as it is now may have crashed, and then what was saved last is all there is.
    if (machine) await saveOrThrow();
    const files = machine?.hasCard ? machine.files() : null;
    const [state, memory, savedCard] = await Promise.all([
      loadCompressed(`kept-state-${key}`).catch(() => null), loadCompressed(`kept-memory-${key}`),
      loadCompressed(`card-${rom.model.id}`),
    ]);
    const { isExact } = await start(rom, {
      snapshot: state && { details: kept.details, state }, memory, card: files?.card ?? savedCard, hasNewerCard: true,
    });
    if (!isExact) {
      post('problem', { message: `“${kept.name}” couldn’t be restored exactly, which can happen after an update. The Psion restarted with the files it had then, but without changes that weren’t saved in open documents.` });
    }
  },
  async renameState({ id, name }) {
    const key = `${keptPrefix()}${id}`;
    const kept = await storage.load(key);
    if (kept) await storage.save({ [key]: { ...kept, name } });
    await showStates();
  },
  async deleteState({ id }) {
    const key = `${rom.hash}-${id}`;
    await storage.save({ [`kept-${key}`]: null, [`kept-state-${key}`]: null, [`kept-memory-${key}`]: null });
    await showStates();
  },
  async load({ model }) {
    await storage.update();
    const ids = [model, ...Object.keys(models)];
    for (const id of ids) {
      const data = await storage.load(`rom-${id}`);
      if (!data) continue;
      await start(await identify(data));
      return;
    }
    post('needsROM');
  },
  async importROM({ data }) {
    const newROM = await identify(data);
    await saveOrThrow();
    await storage.save({ [`rom-${newROM.model.id}`]: data });
    await start(newROM);
  },
  /** Changes to another machine. Both carry on from where they were. */
  async change({ model }) {
    if (model === rom?.model.id) return;
    const data = await storage.load(`rom-${model}`);
    if (!data) return;
    const newROM = await identify(data);
    await saveOrThrow();
    await start(newROM);
  },
  restart,
  async prepareToUpdate() {
    if (machine) await saveOrThrow();
    post('readyToUpdate');
  },
  async erase() {
    await saving;
    await storage.save({
      ...noState(rom.hash), [`memory-${rom.hash}`]: null, [`memory-number-${rom.hash}`]: null });
    await start(rom);
  },
};

// PsiWin

let link = null;
let copying = null;

/** For a machine without PDALink: what's on its memory card. */
const cardRequests = {
  cardFiles: () => (machine?.hasCard
    ? new CardVolume(machine.cardImage()).items().filter(({ isFolder }) => !isFolder) : []),
  cardFile: ({ path }) => new CardVolume(machine.cardImage()).contents(path),
};

/** The page asks for these by name, and gets an answer with the same number. */
const linkRequests = {
  async connect() {
    if (!machine?.model.hasSerialLink) throw new Error('The Psion isn’t running, or has no link.');
    link ??= new PsionLink(machine);
    const { cardDisk } = machine.model;
    await link.connect();
    // A Series 5mx also lists disks it hasn't got.
    return (await link.disks()).filter((disk) => disk === 'C' || disk === cardDisk);
  },
  async disconnect() { link?.disconnect(); },
  contents: ({ path }) => link.contents(path),
  write: ({ path, data }) => link.write(new Uint8Array(data), path, copyOptions()),
  read: ({ path, size, kind }) => link.releasing(path, kind, () => link.read(path, { size, ...copyOptions() })),
  delete: ({ path }) => link.releasing(path, null, () => link.delete(path)),
  install: ({ path }) => link.install(path),
  async open({ path, kind, mayBeOpen }) {
    // Opening it twice would start a second program on the same file.
    if (mayBeOpen) await link.closePrograms(path);
    await link.open(path, kind);
  },
  /** Quicker than the cable. Returns the name it got, or null if there was no room. */
  addToCard: ({ name, data }) => new Promise((resolve) => {
    machine.addFiles([{ name, data: new Uint8Array(data), onAdded: resolve }]);
  }),
};

function copyOptions() {
  copying = new Cancellation();
  return { cancellation: copying, progress: (progress) => post('linkProgress', { progress }) };
}

async function answerLink({ id, name, details }) {
  try {
    if (Object.hasOwn(cardRequests, name)) {
      post('linkAnswer', { id, value: cardRequests[name](details) });
      return;
    }
    if (name !== 'connect' && name !== 'disconnect' && !link) throw Object.assign(new Error(), { reason: 'off' });
    const value = await linkRequests[name](details);
    // Looking at a folder every few seconds isn't something to save.
    if (name !== 'contents') noteChange();
    post('linkAnswer', { id, value });
  } catch (error) {
    post('linkAnswer', { id, problem: { reason: error.reason ?? null, message: error.message } });
  }
}

const signals = {
  key({ key, isDown }) {
    if (isDown && isReady) machine?.keys.press(key); else machine?.keys.release(key);
    noteChange();
  },
  type({ strokes }) {
    if (!isReady) return;
    for (const stroke of strokes) machine?.keys.type(stroke);
    noteChange();
  },
  pen({ x, y }) {
    if (!isReady || !machine?.model.hasPen) return;
    machine.pen.move(x, y);
    noteChange();
  },
  liftPen() { machine?.pen.lift(); },
  releaseKeys() { machine?.keys.releaseAll(); },
  addFiles({ files }) {
    machine?.addFiles(files.map(({ name, data }) => ({ name, data: new Uint8Array(data) })));
  },
  // One from the last machine may be the wrong size for this one.
  buffer({ buffer }) { if (buffer.byteLength === machine?.screenBytes) freeBuffers.push(buffer); },
  speaker({ port }) {
    speaker = port;
    speaker.onmessage = ({ data }) => machine?.microphone.add(data);
  },
  clicks({ isOn }) {
    hasClicks = isOn;
    if (machine) machine.hasClicks = isOn;
  },
  link: answerLink,
  cancelCopy() { copying?.cancel(); },
  hide() {
    if (!isVisible) return;
    // iOS may close the app at any time from now on.
    machine?.keys.releaseAll();
    machine?.pen.lift();
    save({ always: true });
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
  handle(() => requests[message.type](message));
};

function handle(request) {
  lastRequest = lastRequest.then(async () => {
    try {
      await request();
    } catch (error) {
      post(machine ? 'problem' : 'failed', { message: error?.message ?? String(error) });
    }
  });
}
