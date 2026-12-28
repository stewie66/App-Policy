// The Psion's keys by EPOC scan code, and the strokes that type each character on a UK machine.

export const Key = {
  backspace: 1, tab: 2, enter: 3, escape: 4, space: 5,
  left: 14, right: 15, up: 16, down: 17,
  // Function is Fn, or the Psion key on a Series 3mx, which has the same place and use.
  shift: 18, control: 22, function: 24, menu: 148,
  // Only on a Series 3mx. Diamond goes round a program's views.
  diamond: 26, help: 159,
  comma: 121, fullStop: 122, slash: 123, backslash: 124, semicolon: 125, quote: 126,
  minus: 130, equals: 131,
};

/** EPOC numbers letters and digits by their uppercase ASCII code. */
const ascii = (character) => character.toUpperCase().charCodeAt(0);

export const isModifier = (key) =>
  key === Key.shift || key === Key.control || key === Key.function;

export const stroke = (key, modifier = null) => ({ key, modifier });

const plain = {
  ' ': Key.space, '\n': Key.enter, '\r': Key.enter, '\t': Key.tab,
  '-': Key.minus, '=': Key.equals, ';': Key.semicolon, "'": Key.quote, ',': Key.comma,
  '.': Key.fullStop, '\\': Key.backslash, '/': Key.slash,
  // Phone keyboards type curly quotes and long dashes.
  '‘': Key.quote, '’': Key.quote, '–': Key.minus, '—': Key.minus,
};
const shifted = {
  '!': ascii('1'), '"': ascii('2'), '£': ascii('3'), $: ascii('4'), '%': ascii('5'),
  '^': ascii('6'), '&': ascii('7'), '*': ascii('8'), '(': ascii('9'), ')': ascii('0'),
  _: Key.minus, '+': Key.equals, ':': Key.semicolon, '@': Key.quote, '<': Key.comma,
  '>': Key.fullStop, '~': Key.backslash, '?': Key.slash, '“': ascii('2'), '”': ascii('2'),
};
const withFunction = {
  '{': ascii('7'), '}': ascii('8'), '[': ascii('9'), ']': ascii('0'), '#': Key.minus,
  '€': ascii('4'),
};

const series7 = { plain, shifted, withFunction };

/** A Series 5mx has fewer keys. Checked by typing every key into Word on ROM 1.05(260). */
const series5mx = {
  plain: {
    ' ': Key.space, '\n': Key.enter, '\r': Key.enter, '\t': Key.tab, "'": Key.quote, ',': Key.comma,
    '.': Key.fullStop, '‘': Key.quote, '’': Key.quote,
  },
  shifted: {
    '!': ascii('1'), '"': ascii('2'), '£': ascii('3'), $: ascii('4'), '%': ascii('5'),
    '^': ascii('6'), '&': ascii('7'), '*': ascii('8'), '(': ascii('9'), ')': ascii('0'),
    '~': Key.quote, '?': Key.fullStop, '/': Key.comma, '“': ascii('2'), '”': ascii('2'),
  },
  withFunction: {
    _: ascii('1'), '#': ascii('2'), '\\': ascii('3'), '@': ascii('4'), '<': ascii('5'),
    '>': ascii('6'), '[': ascii('7'), ']': ascii('8'), '{': ascii('9'), '}': ascii('0'),
    '€': ascii('E'), '×': ascii('Y'), '÷': ascii('U'), '+': ascii('I'), '-': ascii('O'),
    '=': ascii('P'), ';': ascii('L'), ':': Key.quote, '–': ascii('O'), '—': ascii('O'),
  },
};

/** Checked the same way, on ROM 6.16f. Its symbol keys have the codes of their characters. */
const series3mx = {
  plain: {
    ' ': Key.space, '\n': Key.enter, '\r': Key.enter, '\t': Key.tab, ',': Key.comma, '.': Key.fullStop,
    '/': ascii('/'), '-': ascii('-'), '+': ascii('+'), '*': ascii('*'), '–': ascii('-'), '—': ascii('-'),
  },
  shifted: {
    '!': ascii('1'), '"': ascii('2'), '£': ascii('3'), $: ascii('4'), '%': ascii('5'),
    '^': ascii('6'), '&': ascii('7'), '?': ascii('8'), '(': ascii('9'), ')': ascii('0'),
    _: ascii('-'), '=': ascii('+'), ':': ascii('*'), ';': ascii('/'), '<': Key.comma,
    '>': Key.fullStop, '“': ascii('2'), '”': ascii('2'),
  },
  withFunction: {
    '#': ascii('2'), '\\': ascii('3'), '~': ascii('4'), "'": ascii('5'), '@': ascii('6'),
    '{': ascii('7'), '}': ascii('8'), '[': ascii('9'), ']': ascii('0'),
    '‘': ascii('5'), '’': ascii('5'),
  },
};

/** The stroke that types a character, or null if that machine's keyboard can't. */
export function strokeTyping(character, model = 'series7') {
  if (/^[a-z0-9]$/.test(character)) return stroke(ascii(character));
  if (/^[A-Z]$/.test(character)) return stroke(ascii(character), Key.shift);
  const symbols = { series5mx, series3mx }[model] ?? series7;
  if (Object.hasOwn(symbols.plain, character)) return stroke(symbols.plain[character]);
  if (Object.hasOwn(symbols.shifted, character)) return stroke(symbols.shifted[character], Key.shift);
  if (Object.hasOwn(symbols.withFunction, character)) return stroke(symbols.withFunction[character], Key.function);
  return null;
}

/**
 * The strokes that type `text`, and the characters in it that the machine's keyboard can't type.
 *
 * Line breaks at the end are left out, because they often come along with copied text, and Enter
 * would close the dialog it's for.
 */
export function strokesTyping(text, model) {
  const strokes = [];
  const missing = new Set();
  const tidy = text.normalize('NFC').replace(/\r\n/g, '\n').replace(/[\r\n]+$/, '')
    .replaceAll('\u00a0', ' ').replaceAll('…', '...');
  for (const character of tidy) {
    const found = strokeTyping(character, model);
    if (found) strokes.push(found); else missing.add(character);
  }
  return { strokes, missing: [...missing] };
}

const held = {
  Shift: Key.shift, Control: Key.control, Alt: Key.menu, AltGraph: Key.menu, Meta: Key.function,
  Enter: Key.enter, Escape: Key.escape, Backspace: Key.backspace, Tab: Key.tab, ' ': Key.space,
  ArrowLeft: Key.left, ArrowRight: Key.right, ArrowUp: Key.up, ArrowDown: Key.down,
};
const typed = {
  Delete: stroke(Key.backspace, Key.shift),
  Home: stroke(Key.left, Key.function), End: stroke(Key.right, Key.function),
  PageUp: stroke(Key.up, Key.function), PageDown: stroke(Key.down, Key.function),
};

/**
 * What a key on the user's keyboard does on the Psion: `{ hold: key }` goes down and up with it,
 * `{ type: stroke }` is for characters that are elsewhere on a Psion. Null leaves it to the browser.
 */
export function hardwareKey({ key, code = '', ctrlKey, altKey, metaKey }, isShiftHeld, model) {
  if (Object.hasOwn(held, key)) return { hold: held[key] };
  if (Object.hasOwn(typed, key)) return { type: typed[key] };
  // Some iPad keyboards have no Escape key, and a Psion can't type `.
  if (code === 'Backquote' && key !== '~') return { hold: Key.escape };

  const isShortcut = ctrlKey || altKey || metaKey;
  let character = key;
  if (isShortcut && !/^[ -~]$/.test(key)) {
    // Option changes what a key types, but the Psion wants the key itself.
    character = /^(?:Key|Digit)(.)$/.exec(code)?.[1].toLowerCase() ?? '';
  }
  // Fn does nothing with letters, so these stay the browser's: Command-R and so on.
  if (metaKey && /^[a-z]$/i.test(character)) return null;
  if (/^[a-z]$/i.test(character)) {
    const letter = strokeTyping(character.toLowerCase());
    const isCapital = character !== character.toLowerCase();
    // Caps Lock, or a phone's own keyboard. A held Shift is already down on the Psion.
    if (isCapital && !isShiftHeld && !isShortcut) return { type: stroke(letter.key, Key.shift) };
    return { hold: letter.key };
  }
  const found = strokeTyping(character, model);
  if (!found) return null;
  return isShortcut ? { hold: found.key } : { type: found };
}
