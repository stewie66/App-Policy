// The states the user keeps of a Psion, to go back to. A port of SavedStatesView.
import { $, element, fileRow, showActions } from './sheets.js';

const PICTURE_WIDTH = 240;

/** `send(type, details)` goes to the worker, and `canChange()` is whether nothing is in the way. */
export function createStates({ send, ask, notify, canChange, setBusy }) {
  let states = [];
  let model = null;

  /** A small picture of the Psion's screen. */
  async function picture() {
    const screen = $('screen');
    const small = document.createElement('canvas');
    small.width = PICTURE_WIDTH;
    small.height = Math.round((PICTURE_WIDTH * screen.height) / screen.width);
    const context = small.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(screen, 0, 0, small.width, small.height);
    const image = await new Promise((done) => { small.toBlob(done, 'image/png'); });
    return image ? image.arrayBuffer() : null;
  }

  /** A name for the next state that isn't in use. */
  function nextName() {
    const taken = new Set(states.map(({ name }) => name));
    let number = 1;
    while (taken.has(`State ${number}`)) number += 1;
    return `State ${number}`;
  }

  /** Changing the state would spoil a file that's being copied. */
  function check() {
    if (canChange()) return true;
    ask('PDALink Is Busy', 'Wait until it has finished copying, then try again.');
    return false;
  }

  async function keep() {
    if (!check()) return;
    const suggested = nextName();
    const name = await ask('Save State', `Keeps everything the ${model.name} is doing, so you can go back to it.`,
      'Save', { isDestructive: false, text: suggested });
    if (name === false) return;
    notify('Saving the state…');
    send('keepState', { name: name || suggested, screen: await picture() });
  }

  async function restore({ id, name }) {
    if (!check()) return;
    const choice = await ask(`Restore “${name}”?`,
      `The ${model.name}’s internal disk and open programs go back to how they were. Unless you save the current state, anything newer there is lost. Files on the memory card stay as they are now.`,
      'Save Current and Restore', { isDestructive: false, other: 'Restore Without Saving' });
    if (!choice) return;
    $('states').close();
    setBusy(true, 'Restoring…');
    send('restoreState', { id, keepsCurrent: choice !== 'other', screen: await picture() });
  }

  async function rename({ id, name }) {
    const newName = await ask('Rename State', '', 'Rename', { isDestructive: false, text: name });
    if (newName) send('renameState', { id, name: newName });
  }

  async function remove({ id, name }) {
    if (await ask(`Delete “${name}”?`, `You can’t undo this. What the ${model.name} is doing now isn’t affected.`, 'Delete')) {
      send('deleteState', { id });
    }
  }

  function row(state) {
    const image = element('canvas', 'state-picture');
    image.setAttribute('aria-hidden', 'true');
    if (state.screen) {
      createImageBitmap(new Blob([state.screen], { type: 'image/png' })).then((bitmap) => {
        image.width = bitmap.width;
        image.height = bitmap.height;
        image.getContext('2d').drawImage(bitmap, 0, 0);
      }, () => {});
    }
    const date = new Date(state.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    const item = element('li');
    item.append(fileRow({ name: state.name, details: date, mark: '⋯', picture: image }, () =>
      showActions(state.name, date, [
        ['Restore…', () => restore(state)],
        ['Rename…', () => rename(state)],
        ['Delete…', () => remove(state), true],
      ])));
    return item;
  }

  function show() {
    $('state-list').replaceChildren(...states.map(row));
    $('state-list').hidden = states.length === 0;
    $('states-footer').textContent = states.length === 0
      ? `Save what the ${model.name} is doing, with its open programs and files, and go back to it whenever you like.`
      : 'Files on the memory card aren’t changed when you go back to a state.';
  }

  $('keep-state').onclick = keep;
  return {
    /** A Psion has started, which may be a different one. */
    start(newModel) {
      model = newModel;
      states = [];
      show();
    },
    update(latest) {
      states = latest;
      show();
    },
  };
}
