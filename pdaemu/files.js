// The Psion's files as the link sees them: requests to EPOC's file service, and names.
// A port of FileMessage, PsionFile, LinkProblem and RunningProgram.

/** EPOC's number for each of its programs, and the program's name in `Z:\System\Apps`. */
export const kinds = {
  word: { identifier: 0x1000007f, name: 'Word', program: 'Word' },
  sheet: { identifier: 0x10000088, name: 'Sheet', program: 'Sheet' },
  data: { identifier: 0x10000086, name: 'Data', program: 'Data' },
  agenda: { identifier: 0x10000084, name: 'Agenda', program: 'Agenda' },
  sketch: { identifier: 0x1000007d, name: 'Sketch', program: 'Paint' },
  jotter: { identifier: 0x10000cea, name: 'Jotter', program: 'Jotter' },
  record: { identifier: 0x1000007e, name: 'Record', program: 'Record' },
  program: { identifier: 0x10000c82, name: 'Program', program: null },
};
const kindOf = (identifier) =>
  Object.keys(kinds).find((kind) => kinds[kind].identifier === identifier) ?? null;

/** The program a file belongs to, from its contents, or null. */
export const kindOfContents = (data) => kindOf(integer(data, 8));
/** Whether a file is an app for EPOC's installer, from its contents. */
export const isInstaller = (data) => integer(data, 8) === 0x10000419;

/** What went wrong on the link. `number` is EPOC's own, for `refused`. */
export class LinkError extends Error {
  /**
   * `reason` is noAnswer, off, cancelled, fileInUse, fileMissing, diskFull, badName, notReady (the
   * disk can't be used just now, such as a card that's being changed) or refused.
   */
  constructor(reason, number = 0) {
    super(messages[reason] ?? `The Psion couldn’t do that. Its error number is ${number}.`);
    this.reason = reason;
    this.number = number;
  }

  static from(status) {
    const reasons = {
      '-1': 'fileMissing', '-12': 'fileMissing', '-14': 'fileInUse', '-26': 'diskFull',
      '-4': 'diskFull', '-28': 'badName', '-18': 'notReady',
    };
    return new LinkError(reasons[status] ?? 'refused', status);
  }
}
const messages = {
  noAnswer: 'The Psion stopped answering. Check that the link is on, then try again.',
  off: 'The Psion stopped answering. Check that the link is on, then try again.',
  cancelled: 'It was cancelled.',
  fileInUse: 'The file is open on the Psion, and PDALink couldn’t close it. Close it there, then try again.',
  fileMissing: 'The file isn’t on the Psion any more.',
  diskFull: 'There isn’t enough room on the Psion’s disk. Try the memory card, or delete something.',
  badName: 'The Psion can’t use that name. Try a shorter one with plain letters.',
  notReady: 'The Psion’s disk isn’t ready. Try again in a moment.',
};

// Requests

export const Request = {
  close: 0x01, openFolder: 0x10, readFolder: 0x12, listDisks: 0x13, openFile: 0x16, readFile: 0x18,
  writeFile: 0x19, delete: 0x1b, replaceFile: 0x2a,
};
const REPLY = 0x11;

export const bytes16 = (value) => [value & 0xff, (value >> 8) & 0xff];
export const bytes32 = (value) => [...bytes16(value), ...bytes16(value >>> 16)];
/** Null if it isn't all there. */
export function integer(bytes, offset) {
  if (offset + 4 > bytes.length) return null;
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

export const encodeRequest = (request, number, args = []) => [...bytes16(request), ...bytes16(number), ...args];

/** The reply to request `number` as `{ status, data }`, or null if it's to another. */
export function replyTo(number, message) {
  if (message.length < 8 || (message[0] | (message[1] << 8)) !== REPLY
    || (message[2] | (message[3] << 8)) !== number) return null;
  return { status: integer(message, 4) | 0, data: message.slice(8) };
}

// EPOC's text is in Windows' Latin characters.
const decoder = new TextDecoder('windows-1252');
const encoded = new Map(Array.from({ length: 256 }, (_, byte) => [decoder.decode(new Uint8Array([byte])), byte]));

/** With its length first. */
export function encodeText(text) {
  const bytes = Array.from(text, (character) => encoded.get(character));
  if (bytes.includes(undefined) || bytes.length > 255) throw new LinkError('badName');
  return [...bytes16(bytes.length), ...bytes];
}
export const decodeText = (bytes) => decoder.decode(new Uint8Array(bytes));

/** The files and folders in a `readFolder` reply. */
export function itemsIn(data) {
  const items = [];
  for (let start = 0; start + 36 <= data.length;) {
    const [shortLength, attributes, size] = [0, 4, 8].map((offset) => integer(data, start + offset));
    const longLength = integer(data, start + 32);
    if (longLength > 256 || shortLength > 256 || start + 36 + longLength > data.length) break;
    const isFolder = (attributes & 0x10) !== 0;
    items.push({
      name: decodeText(data.slice(start + 36, start + 36 + longLength)), size, isFolder,
      kind: isFolder ? null : kindOf(integer(data, start + 28)),
    });
    let length = 36 + longLength;
    if (shortLength > 0) length = ((length + 3) & ~3) + shortLength;
    start += (length + 3) & ~3;
  }
  return items;
}

/**
 * The programs running on the Psion, as `{ name, document }`: EPOC's name for it, such as
 * `Word.$07`, and the path of what it has open. The reply has a zero after each.
 */
export function programsIn(reply) {
  const words = decodeText(reply).split('\0').filter(Boolean);
  const programs = [];
  for (let index = 0; index + 1 < words.length; index += 2) {
    programs.push({ name: words[index], document: words[index + 1] });
  }
  return programs;
}
