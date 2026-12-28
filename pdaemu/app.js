// The page: shows the Psion that worker.js runs, and passes on touches and typing.
import { prepareAudio, setPlaysSound, setRecording, setSoundNeeded } from './audio.js';
import { createCardFiles } from './cardfiles.js';
import { icon } from './icons.js';
import { buildKeyboard, extraKeysOf, keysOf } from './keyboard.js';
import { hardwareKey, isModifier, Key, stroke, strokesTyping, strokeTyping } from './keys.js';
import { LARGEST_ROM, models, NOT_A_ROM } from './models.js';
import { createPsiWin } from './psiwin.js';
import { $ } from './sheets.js';
import { createStates } from './states.js';

/** The Psion that's running, or the last one that was. */
let model = models[localStorage.getItem('machine')] ?? models.series7;

const worker = new Worker('worker.js', { type: 'module' });
const send = (type, details = {}, transfer = []) => worker.postMessage({ type, ...details }, transfer);

// Pages and messages

function showPage(id) {
  for (const page of ['loading', 'install', 'needs-rom', 'emulator']) $(page).hidden = page !== id;
}

let noticeTimer;
/** What to go back to after a notice, while something takes a while. */
let lastingNotice = '';
function showNotice(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}
function notify(text) {
  showNotice(text);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => showNotice(lastingNotice), 4000);
}
function notifyUntilDone(text) {
  lastingNotice = text;
  clearTimeout(noticeTimer);
  showNotice(text);
}

let answer = null;
/**
 * Shows a message, and returns whether the user agreed. Without `action`, there's only OK. With
 * `other` there's a second, destructive action, which returns 'other'. With `text` there's a box
 * with that in it, and agreeing returns what's in it.
 */
async function ask(title, message, action = null, { isDestructive = true, other = null, text = null } = {}) {
  while (answer) await answer.promise;
  $('alert-title').textContent = title;
  $('alert-message').textContent = message;
  $('alert-cancel').hidden = !action;
  $('alert-confirm').textContent = action ?? 'OK';
  $('alert-confirm').classList.toggle('destructive', Boolean(action) && isDestructive);
  $('alert-other').hidden = !other;
  $('alert-other').textContent = other ?? '';
  $('alert-text').hidden = text === null;
  $('alert-text').value = text ?? '';
  $('alert-text').setAttribute('aria-label', title);
  let resolve;
  answer = { promise: new Promise((done) => { resolve = done; }) };
  answer.finish = (value) => {
    answer = null;
    $('alert').close();
    resolve(value);
  };
  releaseEverything();
  // It may be answered before this function returns.
  const { promise } = answer;
  $('alert').showModal();
  if (text !== null) $('alert-text').select();
  return promise;
}
$('alert-form').onsubmit = (event) => {
  event.preventDefault();
  answer?.finish($('alert-text').hidden ? true : $('alert-text').value.trim());
};
$('alert-other').onclick = () => answer?.finish('other');
$('alert-cancel').onclick = () => answer?.finish(false);
$('alert').oncancel = (event) => { event.preventDefault(); answer?.finish(false); };

// The Psion's screen

const canvas = $('screen');
const context = canvas.getContext('2d', { alpha: false });

const events = {
  needsROM() { showPage('needs-rom'); },
  started({ model: id, version, available }) {
    model = models[id];
    localStorage.setItem('machine', id);
    showPage('emulator');
    showModel(available);
    $('rom-version').textContent = version ?? 'Not recognised';
    for (const id of ['speed', 'load', 'last-saved']) $(id).textContent = '–';
    $('starting').hidden = false;
    setBusy(false);
    notifyUntilDone('Starting EPOC…');
    context.fillRect(0, 0, canvas.width, canvas.height);
    navigator.storage?.persist?.().then(showStorage, () => {});
    psiWin.start(model);
    states.start(model);
    updateKeyboard();
  },
  states({ states: latest }) { states.update(latest); },
  kept({ name }) { notify(`“${name}” is saved.`); },
  ready() { notifyUntilDone(''); },
  screen({ buffer }) {
    if (buffer.byteLength === canvas.width * canvas.height * 4) {
      $('starting').hidden = true;
      context.putImageData(
        new ImageData(new Uint8ClampedArray(buffer), canvas.width, canvas.height), 0, 0);
    }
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
  sound({ isOn }) { setSoundNeeded(isOn); },
  recording({ isOn }) { setRecording(isOn); },
  linkAnswer(answer) { psiWin.answer(answer); },
  linkProgress({ progress }) { psiWin.showProgress(progress); },
  files({ added, withoutRoom, isUnreadable }) {
    if (isUnreadable) {
      ask('Couldn’t Add the Files', 'The Psion’s memory card can’t be read. EPOC may be formatting it.');
    } else if (withoutRoom.length > 0) {
      ask('Not Enough Room', `The Psion’s memory card holds ${model.cardSize} MB. These files aren’t on it: ${withoutRoom.join(', ')}`);
    }
    if (added.length > 0) {
      notify(added.length === 1 ? `“${added[0]}” is on disk ${model.cardDisk}.` : `${added.length} files are on disk ${model.cardDisk}.`);
      cardFiles.refresh();
    }
  },
  problem({ message }) {
    setBusy(false);
    ask('Something Went Wrong', message);
  },
  async failed({ message }) {
    setBusy(false);
    if (!$('needs-rom').hidden) return ask('Something Went Wrong', message);
    await ask('The Psion Couldn’t Start', message);
    showPage('needs-rom');
  },
  async stopped() {
    await ask('The Psion Stopped', 'It will start again with what was last saved.');
    location.reload();
  },
};
const psiWin = createPsiWin({ send, ask, notify });
const cardFiles = createCardFiles({ request: psiWin.request, ask, notify });
const states = createStates({ send, ask, notify, setBusy, canChange: () => !psiWin.isCopying });
worker.onmessage = ({ data }) => events[data.type](data);
worker.onerror = () => {
  $('loading').firstElementChild.textContent =
    'PDAEmu can’t run here. It needs an up-to-date browser, with Lockdown Mode off for this site.';
};

let penPointer = null;
function movePen(event) {
  const bounds = canvas.getBoundingClientRect();
  const clamp = (value, limit) => Math.min(Math.max(Math.floor(value), 0), limit - 1);
  send('pen', {
    x: clamp(((event.clientX - bounds.left) / bounds.width) * canvas.width, canvas.width),
    y: clamp(((event.clientY - bounds.top) / bounds.height) * canvas.height, canvas.height),
  });
}
canvas.addEventListener('pointerdown', (event) => {
  if (!model.hasPen || penPointer !== null || event.button !== 0) return;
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

/** Lays out the page for the machine: its screen, the icons printed around it, and its keyboard. */
function showModel(available) {
  const { icons, screenWidth, screenHeight, sideStripWidth, bottomStripHeight } = model;
  canvas.width = screenWidth;
  canvas.height = screenHeight;
  const columns = [
    ...(icons.left.length > 0 ? [sideStripWidth] : []), screenWidth, ...(icons.right.length > 0 ? [sideStripWidth] : []),
  ];
  const width = columns.reduce((total, column) => total + column, 0);
  const height = screenHeight + bottomStripHeight;
  $('workspace').style.setProperty('--panel-width', width);
  $('workspace').style.setProperty('--panel-height', height);
  const track = (size) => `minmax(0, ${size}fr)`;
  $('panel').style.gridTemplateColumns = columns.map(track).join(' ');
  $('panel').style.gridTemplateRows =
    [screenHeight, ...(bottomStripHeight ? [bottomStripHeight] : [])].map(track).join(' ');
  for (const [side, strip] of Object.entries(icons)) {
    $(`${side}-strip`).hidden = strip.length === 0;
    $(`${side}-strip`).replaceChildren(...strip.map(([name, title, ...place]) => {
      const button = document.createElement('button');
      const label = document.createElement('span');
      label.textContent = title;
      button.type = 'button';
      button.setAttribute('aria-label', title);
      button.append(icon(name), label);
      button.onclick = () => {
        if (!model.hasPen) {
          send('type', { strokes: [stroke(place[0])] });
          return;
        }
        const [x, y] = place;
        send('pen', { x, y });
        send('liftPen');
      };
      return button;
    }));
  }
  psionKeyboard = buildKeyboard($('keyboard'), keysOf(model.id), sendKey);
  phoneExtras = buildKeyboard($('extra-keys'), extraKeysOf(model.id), sendKey);

  for (const name of document.querySelectorAll('.machine-name')) name.textContent = model.name;
  for (const disk of document.querySelectorAll('.card-disk')) disk.textContent = model.cardDisk;
  for (const key of document.querySelectorAll('.function-key')) key.textContent = model.functionKeyName;
  for (const key of document.querySelectorAll('.save-key')) key.textContent = saveKey();
  for (const part of document.querySelectorAll('.with-link')) part.hidden = !model.hasSerialLink;
  for (const part of document.querySelectorAll('.without-link')) part.hidden = model.hasSerialLink;
  $('files').setAttribute('aria-label', model.hasSerialLink ? 'Add Files' : 'Files');
  $('machines').replaceChildren(...available.map((id) => {
    const label = document.createElement('label');
    label.className = 'row choice';
    const choice = document.createElement('input');
    choice.type = 'radio';
    choice.name = 'machine';
    choice.checked = id === model.id;
    choice.onchange = () => {
      $('settings').close();
      setBusy(true, `Changing to ${models[id].name}…`);
      send('change', { model: id });
    };
    label.append(models[id].name, choice);
    return label;
  }));
}

/** The key that saves with S on this machine. */
const saveKey = () => (model.hasPen ? 'Ctrl' : 'Psion');

/** While one Psion takes another's place. */
function setBusy(isBusy, text) {
  $('machines').inert = isBusy;
  if (isBusy) notifyUntilDone(text); else notifyUntilDone('');
}

// Typing on a hardware keyboard

const sendKey = (key, isDown) => send('key', { key, isDown });
let psionKeyboard = buildKeyboard($('keyboard'), keysOf(model.id), sendKey);
/** Shift, Ctrl and so on, above the phone's own keyboard. */
let phoneExtras = buildKeyboard($('extra-keys'), extraKeysOf(model.id), sendKey);

/** Types a stroke, with Ctrl or Fn if that was tapped above the phone's keyboard. */
function typeStroke(typed) {
  if (phoneExtras.hasModifier) phoneExtras.type(typed);
  else send('type', { strokes: [typed] });
}

const heldKeys = new Map();
const isTypingToPsion = () => !$('emulator').hidden && !document.querySelector('dialog[open]');

addEventListener('keydown', (event) => {
  if (!isTypingToPsion() || event.isComposing) return;
  // The phone's own keyboard doesn't say which key it is, and arrives as text below.
  if (event.key === 'Unidentified' || event.key === 'Process') return;
  const input = hardwareKey(event, [...heldKeys.values()].includes(Key.shift), model.id);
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
    const found = strokeTyping(character, model.id);
    if (found) typeStroke(found);
  }
};
/**
 * Types text copied on this device, which works even where EPOC has no Paste, as in its password
 * boxes. Nothing is typed if some of it can't be, as the rest of a password would be no use.
 */
function paste(text) {
  const { strokes, missing } = strokesTyping(text, model.id);
  if (missing.length > 0) {
    ask('Something Went Wrong', `Nothing was pasted, because the Psion’s keyboard can’t type these characters: ${missing.join(', ')}`);
  } else if (strokes.length > 0) {
    send('type', { strokes });
  }
}
for (const box of [typing, phoneTyping]) {
  box.addEventListener('paste', (event) => {
    event.preventDefault();
    paste(event.clipboardData.getData('text/plain'));
  });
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
let showsPsiWin = false;

function releaseKeyboard() {
  psionKeyboard.releaseAll();
  phoneExtras.releaseAll();
}

function updateKeyboard() {
  const hasPsiWin = showsPsiWin && model.hasSerialLink;
  $('psiwin').hidden = !hasPsiWin;
  document.body.classList.toggle('psiwin', hasPsiWin);
  $('psiwin-toggle').setAttribute('aria-pressed', showsPsiWin);
  $('keyboard-area').hidden = !showsKeyboard || !hasRoomForKeyboard();
  $('extra-keys').hidden = !showsKeyboard || hasRoomForKeyboard();
  $('keyboard-toggle').setAttribute('aria-pressed', showsKeyboard);
}

function showKeyboard(shows) {
  showsKeyboard = shows;
  // There's room for one of them beside the Psion's screen.
  if (shows && showsPsiWin) showPsiWin(false);
  releaseKeyboard();
  updateKeyboard();
  const isPsions = hasRoomForKeyboard();
  if (isPsions) localStorage.setItem('showsKeyboard', shows);
  focusTyping(shows && !isPsions);
}

function showPsiWin(shows) {
  showsPsiWin = shows;
  localStorage.setItem('showsPsiWin', shows);
  if (shows && showsKeyboard) showKeyboard(false);
  updateKeyboard();
  psiWin.setShown(shows);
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
document.addEventListener('click', (event) => {
  if (!isTypingToPsion() || document.activeElement === phoneTyping) return;
  if (event.target.closest('#psiwin')) return;
  if (isFocusFromTap && document.activeElement === typing) return;
  typing.blur();
  focusTyping(false);
  isFocusFromTap = true;
});
// Taking focus from the typing box would close the phone's keyboard.
$('emulator').addEventListener('mousedown', (event) => {
  // PsiWin's menu and switch need it to open.
  if (!event.target.closest('#psiwin')) event.preventDefault();
});
$('keyboard-toggle').onclick = () => showKeyboard(!showsKeyboard);
$('psiwin-toggle').onclick = () => showPsiWin(!showsPsiWin);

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
  if (file.size > LARGEST_ROM) {
    ask('Something Went Wrong', NOT_A_ROM);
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
      if (file.size > model.cardSize * 1024 * 1024) tooBig.push(file.name);
      else files.push({ name: file.name, data: await file.arrayBuffer() });
    }
  } catch (error) {
    ask('Couldn’t Open the File', error.message);
    return;
  }
  if (files.length > 0) {
    notify(`Copying to disk ${model.cardDisk}…`);
    send('addFiles', { files }, files.map((file) => file.data));
  }
  if (tooBig.length > 0) events.files({ added: [], withoutRoom: tooBig });
};

// Buttons

const symbols = {
  escape: 'escape', paste: 'paste', files: 'files', 'psiwin-toggle': 'psiwin', 'keyboard-toggle': 'keyboard',
  'settings-button': 'settings',
};
for (const [id, name] of Object.entries(symbols)) $(id).append(icon(name));
$('escape').onclick = () => send('type', { strokes: [stroke(Key.escape)] });
$('paste').onclick = async () => {
  let text;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    // The user didn't agree, or the browser doesn't allow it.
    notify('Nothing was pasted.');
    return;
  }
  if (text) paste(text); else notify('There’s no text to paste.');
};
$('files').onclick = () => {
  if (model.hasSerialLink) {
    $('files-input').click();
  } else {
    releaseEverything();
    cardFiles.show();
  }
};
$('add-to-card').onclick = () => $('files-input').click();
$('show-states').onclick = () => {
  $('settings').close();
  $('states').showModal();
};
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

// Sound

const playsSound = $('plays-sound');
const playsClicks = $('plays-clicks');
playsSound.checked = localStorage.getItem('playsSound') !== 'false';
playsClicks.checked = localStorage.getItem('playsClicks') === 'true';
function updateSound() {
  localStorage.setItem('playsSound', playsSound.checked);
  localStorage.setItem('playsClicks', playsClicks.checked);
  playsClicks.disabled = !playsSound.checked;
  setPlaysSound(playsSound.checked);
  send('clicks', { isOn: playsSound.checked && playsClicks.checked });
}
playsSound.onchange = updateSound;
playsClicks.onchange = updateSound;
prepareAudio({
  connect: (port) => send('speaker', { port }, [port]),
  onNoMicrophone: () => ask('Microphone Not Available',
    'The Psion is recording silence. To record sound, let this app use the microphone.'),
});
updateSound();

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
      if (!(await ask('Update PDAEmu?', `The Psion carries on where it was if it can. Now and then an update can restart it, so save what’s open first with ${saveKey()}+S.`, 'Update', { isDestructive: false }))) return;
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
  if (localStorage.getItem('showsPsiWin') === 'true' && !showsKeyboard) showPsiWin(true);
  send('load', { model: model.id });
}
$('skip-install').onclick = start;
if (isPhoneOrTablet && !isOnHomeScreen) showPage('install'); else start();
prepareOffline();
