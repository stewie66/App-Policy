// The Series 7's keys by EPOC scan code, and the strokes that type each character on a UK machine.

export const Key = {
  backspace: 1, tab: 2, enter: 3, escape: 4, space: 5,
  left: 14, right: 15, up: 16, down: 17,
  shift: 18, control: 22, function: 24, menu: 148,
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

/** The stroke that types a character, or null if a Series 7 can't. */
export function strokeTyping(character) {
  if (/^[a-z0-9]$/.test(character)) return stroke(ascii(character));
  if (/^[A-Z]$/.test(character)) return stroke(ascii(character), Key.shift);
  if (Object.hasOwn(plain, character)) return stroke(plain[character]);
  if (Object.hasOwn(shifted, character)) return stroke(shifted[character], Key.shift);
  if (Object.hasOwn(withFunction, character)) return stroke(withFunction[character], Key.function);
  return null;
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
export function hardwareKey({ key, code = '', ctrlKey, altKey, metaKey }, isShiftHeld) {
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
  const found = strokeTyping(character);
  if (!found) return null;
  return isShortcut ? { hold: found.key } : { type: found };
}
