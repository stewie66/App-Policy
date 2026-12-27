// The page: shows the Psion that worker.js runs, and passes on touches and typing.
import { icon } from './icons.js';
import { buildKeyboard, extraKeys, fullKeyboard } from './keyboard.js';
import { hardwareKey, isModifier, Key, stroke, strokeTyping } from './keys.js';

const $ = (id) => document.getElementById(id);
const SCREEN_WIDTH = 640;
const SCREEN_HEIGHT = 480;
const CARD_BYTES = 32 * 1024 * 1024;

const worker = new Worker('worker.js', { type: 'module' });
const send = (type, details = {}, transfer = []) => worker.postMessage({ type, ...details }, transfer);

// Pages and messages

function showPage(id) {
  for (const page of ['loading', 'install', 'needs-rom', 'emulator']) $(page).hidden = page !== id;
}

let noticeTimer;
function notify(text) {
  $('notice').textContent = text;
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 4000);
}

let answer = null;
/** Shows a message, and returns whether the user agreed. Without `action`, there's only OK. */
async function ask(title, message, action = null, { isDestructive = true } = {}) {
  while (answer) await answer.promise;
  $('alert-title').textContent = title;
  $('alert-message').textContent = message;
  $('alert-cancel').hidden = !action;
  $('alert-confirm').textContent = action ?? 'OK';
  $('alert-confirm').classList.toggle('destructive', Boolean(action) && isDestructive);
  let resolve;
  answer = { promise: new Promise((done) => { resolve = done; }) };
  answer.finish = (value) => {
    answer = null;
    $('alert').close();
    resolve(value);
  };
  releaseEverything();
  $('alert').showModal();
  return answer.promise;
}
$('alert-confirm').onclick = () => answer?.finish(true);
$('alert-cancel').onclick = () => answer?.finish(false);
$('alert').oncancel = (event) => { event.preventDefault(); answer?.finish(false); };

// The Psion's screen

const canvas = $('screen');
const context = canvas.getContext('2d', { alpha: false });

const events = {
  needsROM() { showPage('needs-rom'); },
  started({ version }) {
    showPage('emulator');
    $('rom-version').textContent = version ?? 'Not recognised';
    $('starting').hidden = false;
    context.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
    navigator.storage?.persist?.().then(showStorage, () => {});
  },
  screen({ buffer }) {
    $('starting').hidden = true;
    context.putImageData(
      new ImageData(new Uint8ClampedArray(buffer), SCREEN_WIDTH, SCREEN_HEIGHT), 0, 0);
    send('buffer', { buffer }, [buffer]);
  },
  performance({ speed, load }) {
    const percent = (value) => `${Math.round(value * 100)}%`;
    $('speed').textContent = percent(speed);
    $('load').textContent = percent(load);
  },
  saved() {
    $('last-saved').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  },
  files({ added, withoutRoom, isUnreadable }) {
    if (isUnreadable) {
      ask('Couldn’t Add the Files', 'The Psion’s memory card can’t be read. EPOC may be formatting it.');
    } else if (withoutRoom.length > 0) {
      ask('Not Enough Room', `The Psion’s memory card holds 32 MB. These files aren’t on it: ${withoutRoom.join(', ')}`);
    }
    if (added.length > 0) {
      notify(added.length === 1 ? `“${added[0]}” is on disk E.` : `${added.length} files are on disk E.`);
    }
  },
  problem({ message }) { ask('Something Went Wrong', message); },
  async failed({ message }) {
    if (!$('needs-rom').hidden) return ask('Something Went Wrong', message);
    await ask('The Psion Couldn’t Start', message);
    showPage('needs-rom');
  },
  async stopped() {
    await ask('The Psion Stopped', 'It will start again with what was last saved.');
    location.reload();
  },
};
worker.onmessage = ({ data }) => events[data.type](data);
worker.onerror = () => {
  $('loading').firstElementChild.textContent =
    'Series Seven can’t run here. It needs an up-to-date browser, with Lockdown Mode off for this site.';
};

let penPointer = null;
function movePen(event) {
  const bounds = canvas.getBoundingClientRect();
  const clamp = (value, limit) => Math.min(Math.max(Math.floor(value), 0), limit - 1);
  send('pen', {
    x: clamp(((event.clientX - bounds.left) / bounds.width) * SCREEN_WIDTH, SCREEN_WIDTH),
    y: clamp(((event.clientY - bounds.top) / bounds.height) * SCREEN_HEIGHT, SCREEN_HEIGHT),
  });
}
canvas.addEventListener('pointerdown', (event) => {
  if (penPointer !== null || event.button !== 0) return;
  penPointer = event.pointerId;
  canvas.setPointerCapture(penPointer);
  movePen(event);
});
canvas.addEventListener('pointermove', (event) => { if (event.pointerId === penPointer) movePen(event); });
for (const type of ['pointerup', 'pointercancel']) {
  canvas.addEventListener(type, (event) => {
    if (event.pointerId !== penPointer) return;
    penPointer = null;
    send('liftPen');
  });
}

/** The icons printed either side of the screen, which are part of its touch panel. */
const strips = {
  'left-strip': [
    ['menu', 'Menu', 30], ['clipboard', 'Clipboard', 90], ['zoomIn', 'Zoom In', 150],
    ['zoomOut', 'Zoom Out', 210], ['system', 'System', 450],
  ],
  'right-strip': [
    ['email', 'Email', 30], ['web', 'Web', 90], ['sheet', 'Sheet', 150], ['contacts', 'Contacts', 210],
    ['agenda', 'Agenda', 270], ['time', 'Time', 330], ['jotter', 'Jotter', 390], ['extras', 'Extras', 450],
  ],
};
for (const [id, icons] of Object.entries(strips)) {
  for (const [name, title, y] of icons) {
    const button = document.createElement('button');
    const label = document.createElement('span');
    label.textContent = title;
    button.type = 'button';
    button.setAttribute('aria-label', title);
    button.append(icon(name), label);
    button.onclick = () => {
      send('pen', { x: id === 'left-strip' ? -35 : 675, y });
      send('liftPen');
    };
    $(id).append(button);
  }
}

// Typing on a hardware keyboard

const sendKey = (key, isDown) => send('key', { key, isDown });
const psionKeyboard = buildKeyboard($('keyboard'), fullKeyboard, sendKey);
/** Ctrl, Menu and so on, above the phone's own keyboard. */
const phoneExtras = buildKeyboard($('extra-keys'), extraKeys, sendKey);

/** Types a stroke, with Ctrl or Fn if that was tapped above the phone's keyboard. */
function typeStroke(typed) {
  if (phoneExtras.hasModifier) phoneExtras.type(typed);
  else send('type', { stroke: typed });
}

const heldKeys = new Map();
const isTypingToPsion = () => !$('emulator').hidden && !document.querySelector('dialog[open]');

addEventListener('keydown', (event) => {
  if (!isTypingToPsion() || event.isComposing) return;
  // The phone's own keyboard doesn't say which key it is, and arrives as text below.
  if (event.key === 'Unidentified' || event.key === 'Process') return;
  const input = hardwareKey(event, [...heldKeys.values()].includes(Key.shift));
  if (!input) return;
  event.preventDefault();
  if (event.repeat) return;
  if (input.type || (phoneExtras.hasModifier && !isModifier(input.hold))) {
    typeStroke(input.type ?? stroke(input.hold));
  } else if (event.metaKey && input.hold !== Key.function) {
    // Browsers don't say when a key comes up while Command is held.
    send('key', { key: input.hold, isDown: true });
    send('key', { key: input.hold, isDown: false });
  } else {
    heldKeys.set(event.code || event.key, input.hold);
    send('key', { key: input.hold, isDown: true });
  }
});
addEventListener('keyup', (event) => {
  const id = event.code || event.key;
  if (!heldKeys.has(id)) return;
  send('key', { key: heldKeys.get(id), isDown: false });
  heldKeys.delete(id);
});

// Typing on the phone's own keyboard

/** Gets a hardware keyboard's keys. It never brings up the phone's own keyboard. */
const typing = $('typing');
/** Brings up the phone's own keyboard. A box of its own, because iOS ignores a change of inputMode. */
const phoneTyping = $('phone-typing');
/** Something to delete, or iOS wouldn't report the Delete key. */
const resetTyping = (box) => {
  box.value = '  ';
  box.setSelectionRange(1, 1);
};
const typeText = (text) => {
  for (const character of text) {
    const found = strokeTyping(character);
    if (found) typeStroke(found);
  }
};
for (const box of [typing, phoneTyping]) {
  box.addEventListener('beforeinput', (event) => {
    if (event.inputType.startsWith('delete')) typeStroke(stroke(Key.backspace));
    else if (event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph') typeText('\n');
    else if (event.inputType !== 'insertCompositionText') {
      typeText(event.data ?? event.dataTransfer?.getData('text/plain') ?? '');
    }
    if (event.cancelable) event.preventDefault();
  });
  box.addEventListener('compositionend', (event) => typeText(event.data));
  box.addEventListener('input', (event) => { if (!event.isComposing) resetTyping(box); });
  box.addEventListener('focus', () => resetTyping(box));
}
phoneTyping.addEventListener('blur', () => {
  // The user put the phone's keyboard away.
  showsKeyboard = false;
  releaseKeyboard();
  updateKeyboard();
});

// The keyboard button: the Psion's keyboard where there's room, or else the phone's own

// Not from `screen`: on an unfolded iPhone Duo that's still the size of its outer display.
const hasRoomForKeyboard = () => innerWidth >= 600 && innerHeight >= 500;
let showsKeyboard = false;

function releaseKeyboard() {
  psionKeyboard.releaseAll();
  phoneExtras.releaseAll();
}

function updateKeyboard() {
  $('keyboard-area').hidden = !showsKeyboard || !hasRoomForKeyboard();
  $('extra-keys').hidden = !showsKeyboard || hasRoomForKeyboard();
  $('keyboard-toggle').setAttribute('aria-pressed', showsKeyboard);
}

function showKeyboard(shows) {
  showsKeyboard = shows;
  releaseKeyboard();
  updateKeyboard();
  const isPsions = hasRoomForKeyboard();
  if (isPsions) localStorage.setItem('showsKeyboard', shows);
  focusTyping(shows && !isPsions);
}

/**
 * iPadOS only passes on a hardware keyboard's keys while something is focused, so a typing box
 * always is. Without `showsPhoneKeyboard` that doesn't bring up the phone's own keyboard.
 */
function focusTyping(showsPhoneKeyboard) {
  (showsPhoneKeyboard ? phoneTyping : typing).focus({ preventScroll: true });
}
/** iPadOS ignores focus that isn't from a tap, though the page can't tell, and may drop it later. */
let isFocusFromTap = false;
document.addEventListener('click', () => {
  if (!isTypingToPsion() || document.activeElement === phoneTyping) return;
  if (isFocusFromTap && document.activeElement === typing) return;
  typing.blur();
  focusTyping(false);
  isFocusFromTap = true;
});
// Taking focus from the typing box would close the phone's keyboard.
$('emulator').addEventListener('mousedown', (event) => event.preventDefault());
$('keyboard-toggle').onclick = () => showKeyboard(!showsKeyboard);

function fitVisibleArea() {
  const viewport = window.visualViewport;
  const isCovered = viewport && innerHeight - viewport.height > 100;
  document.body.classList.toggle('covered', Boolean(isCovered));
  if (isCovered) document.body.style.setProperty('--visible-height', `${viewport.height}px`);
  else document.body.style.removeProperty('--visible-height');
  scrollTo(0, 0);
}
window.visualViewport?.addEventListener('resize', fitVisibleArea);
addEventListener('resize', updateKeyboard);

function releaseEverything() {
  heldKeys.clear();
  penPointer = null;
  releaseKeyboard();
  send('releaseKeys');
  send('liftPen');
}
addEventListener('blur', releaseEverything);

// Leaving and coming back

document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseEverything();
  isFocusFromTap = false;
  send(document.hidden ? 'hide' : 'show');
});
addEventListener('pagehide', () => send('hide'));
addEventListener('pageshow', (event) => { if (event.persisted) send('show'); });

// Files

async function chosenFiles(input) {
  const files = [...input.files];
  // So choosing the same file again counts as a change.
  input.value = '';
  return files;
}
$('rom-input').onchange = async ({ target }) => {
  const [file] = await chosenFiles(target);
  if (!file) return;
  if (file.size !== 16 * 1024 * 1024) {
    ask('Something Went Wrong', 'This isn’t a Series 7 ROM. Choose a 16 MB Series 7 ROM file.');
    return;
  }
  try {
    const data = await file.arrayBuffer();
    send('importROM', { data }, [data]);
    notify('Adding the ROM…');
  } catch (error) {
    ask('Couldn’t Open the File', error.message);
  }
};
$('files-input').onchange = async ({ target }) => {
  const files = [];
  const tooBig = [];
  try {
    for (const file of await chosenFiles(target)) {
      if (file.size > CARD_BYTES) tooBig.push(file.name);
      else files.push({ name: file.name, data: await file.arrayBuffer() });
    }
  } catch (error) {
    ask('Couldn’t Open the File', error.message);
    return;
  }
  if (files.length > 0) {
    notify('Copying to disk E…');
    send('addFiles', { files }, files.map((file) => file.data));
  }
  if (tooBig.length > 0) events.files({ added: [], withoutRoom: tooBig });
};

// Buttons

const symbols = { escape: 'escape', files: 'files', 'keyboard-toggle': 'keyboard', 'settings-button': 'settings' };
for (const [id, name] of Object.entries(symbols)) $(id).append(icon(name));
$('escape').onclick = () => send('type', { stroke: stroke(Key.escape) });
$('files').onclick = () => $('files-input').click();
$('add-files').onclick = () => {
  $('settings').close();
  $('files-input').click();
};
$('choose-rom').onclick = () => $('rom-input').click();
$('replace-rom').onclick = () => {
  $('settings').close();
  $('rom-input').click();
};
$('settings-button').onclick = () => {
  releaseEverything();
  showStorage();
  $('settings').showModal();
};
for (const button of document.querySelectorAll('.done')) {
  button.onclick = () => button.closest('dialog').close();
}
$('restart').onclick = async () => {
  if (await ask('Restart the Psion?', 'Your files stay. Changes you haven’t saved in open documents will be lost.', 'Restart')) {
    $('settings').close();
    send('restart');
  }
};
$('erase').onclick = async () => {
  if (await ask('Erase the Psion?', 'Everything on the Psion’s internal disk will be lost. Files on the memory card stay.', 'Erase')) {
    $('settings').close();
    send('erase');
  }
};
for (const button of document.querySelectorAll('.licence')) {
  button.onclick = async () => {
    $('licence-title').textContent = button.textContent;
    $('licence-text').textContent = await (await fetch(`licences/${button.dataset.file}`)).text();
    $('licence').showModal();
    $('licence').scrollTop = 0;
  };
}

async function showStorage() {
  const isKept = await navigator.storage?.persisted?.();
  $('storage').textContent = isKept ? 'Protected' : 'iOS may clear it if space runs out';
}

// Working offline

function showOffline(text) {
  for (const status of document.querySelectorAll('.offline-status')) status.textContent = text;
}

async function prepareOffline() {
  if (!('serviceWorker' in navigator)) {
    showOffline('Not available');
    return;
  }
  const container = navigator.serviceWorker;
  const wasReady = Boolean(container.controller);
  showOffline(wasReady ? 'Ready to use offline' : 'Getting ready to work offline…');
  try {
    const registration = await container.register('sw.js', { updateViaCache: 'none' });
    const offerUpdate = () => { $('update').hidden = !registration.waiting; };
    offerUpdate();
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      installing?.addEventListener('statechange', () => {
        if (container.controller) offerUpdate();
        else if (installing.state === 'redundant') showOffline('Couldn’t prepare for offline use. Reopen the app online.');
      });
    });
    await container.ready;
    showOffline('Ready to use offline');
    // Safari's copy is separate from the one on the Home Screen, which gets its own.
    if (!wasReady && $('install').hidden) notify('Ready to use offline');
    $('update').onclick = async () => {
      if (!(await ask('Update Series Seven?', 'The Psion restarts. Changes you haven’t saved in open documents will be lost.', 'Update'))) return;
      container.addEventListener('controllerchange', () => location.reload(), { once: true });
      events.readyToUpdate = () => registration.waiting?.postMessage('activate');
      send('prepareToUpdate');
    };
  } catch {
    // Offline already, or the server couldn't be reached.
    if (!wasReady) showOffline('Couldn’t prepare for offline use. Reopen the app online.');
  }
}

// Starting

const isOnHomeScreen = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isPhoneOrTablet = 'standalone' in navigator && navigator.maxTouchPoints > 1;

function start() {
  showPage('loading');
  if (localStorage.getItem('showsKeyboard') === 'true' && hasRoomForKeyboard()) showKeyboard(true);
  send('load');
}
$('skip-install').onclick = start;
if (isPhoneOrTablet && !isOnHomeScreen) showPage('install'); else start();
prepareOffline();
