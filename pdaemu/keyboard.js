// The Psion's own keyboard, on screen: the keys of a UK machine, where they are on it.
import { TouchKeys } from './input.js';
import { Key, strokeTyping } from './keys.js';

/** `leadingSpace` is an empty space before it. Sizes are in number keys. */
const named = (legend, key, name, details = {}) =>
  ({ legend, key, name, width: 1, height: 1, leadingSpace: 0, ...details });

/** A key for each character. A space in the other legends means that key hasn't got one. */
function characters(text, { shifted = '', numLock = '', fn = '', width = 1, leadingSpace = 0, model } = {}) {
  const legend = (legends, index) => (legends[index] ?? ' ').trim() || undefined;
  return Array.from(text, (character, index) => named(
    character.toUpperCase(), strokeTyping(character, model).key, character,
    { shifted: legend(shifted, index), numLock: legend(numLock, index), fn: legend(fn, index), width, leadingSpace }));
}

// Labels for what does nothing here, such as Off, are left out.
// Enter is two rows tall, so the third row stops short of it.
const series7 = [
  [
    named('Esc', Key.escape, 'Escape'),
    ...characters('1234567890-', { shifted: '!"£$%^&*()_', numLock: '      789÷', fn: '   €`´{}[]#' }),
    named('Delete', Key.backspace, 'Delete', { width: 1.5 }),
  ], [
    named('Tab', Key.tab, 'Tab', { fn: 'Caps', width: 0.75 }),
    ...characters('qwertyuiop', { numLock: '      456×', width: 1.07 }),
    ...characters('=', { shifted: '+', width: 1.05 }),
    named('Enter', Key.enter, 'Enter', { height: 2 }),
  ], [
    ...characters('\\', { shifted: '~', fn: '|', width: 0.95 }),
    ...characters('asdfghjkl', { numLock: '      123', width: 1.05 }),
    ...characters(";'", { shifted: ':@', numLock: '−', width: 1.05 }),
  ], [
    named('Shift', Key.shift, 'Shift', { width: 1.37 }),
    ...characters('zxcvbnm', { numLock: '      0', width: 1.07 }),
    ...characters(',.', { shifted: '<>', numLock: '.+', width: 1.07 }),
    named('▲', Key.up, 'Up', { fn: 'Pg Up', width: 1.2 }),
    named('Shift', Key.shift, 'Right Shift', { width: 1.3 }),
  ], [
    named('Ctrl', Key.control, 'Control', { width: 1.37 }),
    named('Menu', Key.menu, 'Menu', { numLock: 'Num Lock', width: 1.07 }),
    named('Fn', Key.function, 'Function', { width: 1.07 }),
    named('', Key.space, 'Space', { width: 5.35 }),
    named('/', Key.slash, '/', { shifted: '?', fn: 'Help', width: 1.07 }),
    named('◀', Key.left, 'Left', { fn: 'Home', width: 1.07 }),
    named('▼', Key.down, 'Down', { fn: 'Pg Dn', width: 1.2 }),
    named('▶', Key.right, 'Right', { fn: 'End', width: 1.3 }),
  ],
];

const series5mx = [
  [
    named('Esc', Key.escape, 'Escape'),
    ...characters('1234567890', { shifted: '!"£$%^&*()', fn: '_#\\@<>[]{}' }),
    named('Del', Key.backspace, 'Delete'),
  ], [
    ...characters('q', { width: 1.05, leadingSpace: 0.4 }),
    ...characters('wertyuiop', { fn: ' €  ×÷+−=', width: 1.05 }),
    named('Enter', Key.enter, 'Enter', { width: 1.1, height: 2 }),
  ], [
    named('Tab', Key.tab, 'Tab', { fn: 'Caps', width: 0.9 }),
    ...characters('asdfghjkl', { fn: '        ;' }),
    ...characters("'", { shifted: '~', fn: ':' }),
  ], [
    named('Shift', Key.shift, 'Shift', { width: 1.2 }),
    ...characters('zxcvbnm', { width: 1.05 }),
    ...characters('.', { shifted: '?', width: 1.1 }),
    named('▲', Key.up, 'Up', { fn: 'Pg Up', width: 1.15 }),
    named('Shift', Key.shift, 'Right Shift', { width: 1.2 }),
  ], [
    named('Ctrl', Key.control, 'Control', { width: 1.1 }),
    named('Fn', Key.function, 'Function', { width: 1.1 }),
    named('Menu', Key.menu, 'Menu', { width: 1.1 }),
    named('', Key.space, 'Space', { width: 4.15 }),
    named(',', Key.comma, ',', { shifted: '/', fn: 'Help', width: 1.1 }),
    named('◀', Key.left, 'Left', { fn: 'Home', width: 1.1 }),
    named('▼', Key.down, 'Down', { fn: 'Pg Dn', width: 1.15 }),
    named('▶', Key.right, 'Right', { fn: 'End', width: 1.2 }),
  ],
];

const series3mx = [
  [
    named('Esc', Key.escape, 'Escape'),
    ...characters('1234567890+', { shifted: '!"£$%^&?()=', fn: ' #\\~\'@{}[]', model: 'series3mx' }),
    named('Del', Key.backspace, 'Delete', { width: 1.7 }),
  ], [
    named('Tab', Key.tab, 'Tab', { width: 1.5 }),
    ...characters('qwertyuiop-', { shifted: '          _', model: 'series3mx' }),
    named('Enter', Key.enter, 'Enter', { width: 1.2, height: 2 }),
  ], [
    named('Ctrl', Key.control, 'Control', { width: 1.7 }),
    ...characters('asdfghjkl*', { shifted: '         :', model: 'series3mx' }),
    ...characters('/', { shifted: ';', width: 0.8, model: 'series3mx' }),
  ], [
    named('Shift', Key.shift, 'Shift', { width: 2.2 }),
    ...characters('zxcvbnm,.', { shifted: '       <>', model: 'series3mx' }),
    named('▲', Key.up, 'Up', { fn: 'Pg Up' }),
    named('Shift', Key.shift, 'Right Shift', { width: 1.5 }),
  ], [
    named('Psion', Key.function, 'Psion', { width: 1.7, leadingSpace: 0.5 }),
    named('Menu', Key.menu, 'Menu'),
    named('◆', Key.diamond, 'Diamond', { fn: 'Caps' }),
    named('', Key.space, 'Space', { width: 5 }),
    named('Help', Key.help, 'Help', { fn: 'Dial' }),
    named('◀', Key.left, 'Left', { fn: 'Home' }),
    named('▼', Key.down, 'Down', { fn: 'Pg Dn' }),
    named('▶', Key.right, 'Right', { fn: 'End' }),
  ],
];

/** The Series 7 and netBook have the same keys. */
export const keysOf = (model) => ({ series5mx, series3mx })[model] ?? series7;

/**
 * What a phone's own keyboard hasn't got, to go above it. Shift is for selecting with the arrows.
 * As they're printed on the machine, but all the same size and without Num Lock.
 */
export function extraKeysOf(model) {
  const all = keysOf(model).flat();
  return [[
    Key.tab, Key.shift, Key.control, Key.function, Key.menu, Key.diamond, Key.left, Key.up, Key.down, Key.right,
  ].flatMap((wanted) => all.find(({ key }) => key === wanted) ?? [])
    .map((key) => ({ ...key, width: 1, height: 1, leadingSpace: 0, numLock: undefined }))];
}

const element = (tag, className, text) => {
  const result = document.createElement(tag);
  result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
};

function keyCap({ legend, shifted, numLock, fn }) {
  const cap = element('span', 'cap');
  cap.append(element('span', legend.length > 1 ? 'legend word' : 'legend', legend));
  if (shifted) cap.append(element('span', 'shifted', shifted));
  if (numLock) cap.append(element('span', numLock.length > 1 ? 'num-lock word' : 'num-lock', numLock));
  if (fn) cap.append(element('span', fn.length > 1 ? 'fn word' : 'fn', fn));
  return cap;
}

/** Fills `container` with the keys in `layout`, which call `send(key, isDown)`, in place of any others. */
export function buildKeyboard(container, layout, send) {
  const rowWidth = layout[0].reduce((total, { width }) => total + width, 0);
  const keys = new TouchKeys();
  const buttons = [];
  container.replaceChildren();
  container.style.setProperty('--row-width', rowWidth);

  const apply = (changes) => {
    for (const { key, isDown } of changes) send(key, isDown);
    for (const { button, key } of buttons) {
      button.classList.toggle('down', keys.isDown(key));
      if (key === Key.shift || key === Key.control || key === Key.function) {
        button.setAttribute('aria-pressed', keys.isDown(key));
      }
    }
  };

  layout.forEach((row, y) => {
    let x = 0;
    for (const details of row) {
      const { key, name, width, height } = details;
      x += details.leadingSpace;
      const button = element('button', 'key');
      button.type = 'button';
      button.tabIndex = -1;
      button.setAttribute('aria-label', name);
      button.style.left = `${(x / rowWidth) * 100}%`;
      button.style.top = `${(y / layout.length) * 100}%`;
      button.style.width = `${(width / rowWidth) * 100}%`;
      button.style.height = `${(height / layout.length) * 100}%`;
      button.append(keyCap(details));
      x += width;

      let pointer = null;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (pointer !== null) return;
        pointer = event.pointerId;
        button.setPointerCapture(pointer);
        apply(keys.touch(key));
      });
      const lift = (event) => {
        if (event.pointerId !== pointer) return;
        pointer = null;
        apply(keys.lift(key));
      };
      button.addEventListener('pointerup', lift);
      button.addEventListener('pointercancel', lift);
      // VoiceOver clicks without a pointer.
      button.addEventListener('click', (event) => {
        if (event.detail === 0) apply([...keys.touch(key), ...keys.lift(key)]);
      });
      container.append(button);
      buttons.push({ button, key });
    }
  });
  return {
    releaseAll() { apply(keys.releaseAll()); },
    get hasModifier() { return keys.hasModifier; },
    /** Types a stroke from another keyboard with the modifiers that are down on this one. */
    type({ key, modifier }) {
      const isAdded = modifier !== null && !keys.isDown(modifier);
      if (isAdded) send(modifier, true);
      apply([...keys.touch(key), ...keys.lift(key)]);
      if (isAdded) send(modifier, false);
    },
  };
}
