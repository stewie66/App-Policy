// The files on a CompactFlash card image: one FAT16 partition with long file names, laid out the
// way EPOC formats its own cards. A Series 3mx's RAM pack is simpler: it has no partitions, and only
// short names. Paths use "/" between names and ignore case, as EPOC does.

const SECTOR = 512;
const ENTRY = 32;
const END_OF_CHAIN = 0xffff;
/** Where a long name's 13 characters are in its entry. */
const NAME_UNITS = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30];

/** `reason` is unreadable, full, notFound or nameTaken. */
export class CardError extends Error {
  constructor(reason) {
    super(`The memory card is ${reason}`);
    this.reason = reason;
  }
}

const bytesOf = (text) => new TextEncoder().encode(text);
/** How a pack that a Series 3mx formatted starts. */
const PACK_START = [0xeb, 0xfe, 0x90, ...bytesOf('PSION1.0')];
const checksum = (short) =>
  short.reduce((sum, byte) => (((sum >> 1) | (sum << 7)) + byte) & 0xff, 0);

export class CardVolume {
  /** Reads and changes `image` itself, a Uint8Array. */
  constructor(image) {
    this.image = image;
    this.view = new DataView(image.buffer, image.byteOffset, image.byteLength);
    const unreadable = () => new CardError('unreadable');
    if (image.length <= 64 * SECTOR) throw unreadable();
    this.hasShortNames = PACK_START.every((byte, index) => image[index] === byte);
    let partition = 0;
    if (!this.hasShortNames) {
      if (image[510] !== 0x55 || image[511] !== 0xaa
        || ![0x04, 0x06, 0x0e].includes(image[0x1be + 4])) throw unreadable();
      partition = this.#u32(0x1be + 8) * SECTOR;
    }
    if (partition + SECTOR > image.length || this.#u16(partition + 11) !== SECTOR) throw unreadable();
    const sectorsPerCluster = image[partition + 13];
    const sectors = this.#u16(partition + 19) || this.#u32(partition + 32);
    this.bytesPerCluster = sectorsPerCluster * SECTOR;
    this.fatOffset = partition + this.#u16(partition + 14) * SECTOR;
    this.fatCount = image[partition + 16];
    this.fatSize = this.#u16(partition + 22) * SECTOR;
    this.rootOffset = this.fatOffset + this.fatCount * this.fatSize;
    this.rootSize = this.#u16(partition + 17) * ENTRY;
    this.dataOffset = this.rootOffset + this.rootSize;
    const end = partition + sectors * SECTOR;
    if (!sectorsPerCluster || !this.fatCount || !this.fatSize || !this.rootSize
      || end > image.length || this.dataOffset >= end) throw unreadable();
    this.clusterCount = Math.min(
      Math.floor((end - this.dataOffset) / this.bytesPerCluster), this.fatSize / 2 - 2);
    // A smaller disk has a FAT with entries of 12 bits.
    if (this.clusterCount < 4085) throw unreadable();
  }

  /** An empty 32 MB card. */
  static formatted() {
    const sectors = 65536, start = 32, sectorsPerFAT = 64, boot = start * SECTOR;
    const image = new Uint8Array(sectors * SECTOR);
    const view = new DataView(image.buffer);

    // Partition table.
    image.set([0x80, 1, 1, 0, 0x04, 1, 0xa0, 0x62], 0x1be);
    view.setUint32(0x1be + 8, start, true);
    view.setUint32(0x1be + 12, sectors - start, true);
    image.set([0x55, 0xaa], 510);

    // Boot sector.
    image.set([0xe9, 0x00, 0x90, ...bytesOf('EPOC\0\0\0\0')], boot);
    view.setUint16(boot + 11, SECTOR, true);
    image[boot + 13] = 4;
    view.setUint16(boot + 14, 1, true);
    image[boot + 16] = 2;
    view.setUint16(boot + 17, 512, true);
    view.setUint16(boot + 19, sectors - start, true);
    image[boot + 21] = 0xf8;
    view.setUint16(boot + 22, sectorsPerFAT, true);
    view.setUint16(boot + 24, 32, true);
    view.setUint16(boot + 26, 2, true);
    view.setUint32(boot + 28, start, true);
    image.set([0x80, 0, 0x29], boot + 36);
    view.setUint32(boot + 39, crypto.getRandomValues(new Uint32Array(1))[0] || 1, true);
    image.set(bytesOf('FILES      FAT16   '), boot + 43);
    image.set([0x55, 0xaa], boot + 510);
    for (const copy of [0, 1]) {
      image.set([0xf8, 0xff, 0xff, 0xff], boot + (1 + copy * sectorsPerFAT) * SECTOR);
    }
    const volume = new CardVolume(image);
    volume.#tagSectors(volume.rootOffset, volume.rootSize);
    return volume;
  }

  /** An empty 8 MB RAM pack, the biggest there is. */
  static formattedPack() {
    const sectors = 16384;
    const image = new Uint8Array(sectors * SECTOR);
    const view = new DataView(image.buffer);
    image.set(PACK_START);
    view.setUint16(11, SECTOR, true);
    image[13] = 1; // Sectors in a cluster.
    view.setUint16(14, 1, true);
    image[16] = 1; // Copies of the FAT.
    view.setUint16(17, 512, true);
    view.setUint16(19, sectors, true);
    image[21] = 0xfe;
    view.setUint16(22, 64, true);
    image[38] = 0x29;
    view.setUint32(39, crypto.getRandomValues(new Uint32Array(1))[0] || 1, true);
    image.set([0xfe, 0xff, 0xff, 0xff], SECTOR);
    return new CardVolume(image);
  }

  // Reading

  /** Everything on the card, with each folder before what's in it. */
  items() {
    const result = [];
    const visited = new Set();
    const collect = (folder, prefix) => {
      for (const { name, isFolder, size, cluster } of this.#entries(folder)) {
        const path = prefix + name;
        result.push({ path, isFolder, size });
        if (!isFolder) continue;
        // A damaged card could have a folder inside itself.
        if (visited.has(cluster)) throw new CardError('unreadable');
        visited.add(cluster);
        collect(cluster, `${path}/`);
      }
    };
    collect(0, '');
    return result;
  }

  contents(path) {
    const entry = this.#find(path);
    if (!entry || entry.isFolder) throw new CardError('notFound');
    const data = new Uint8Array(entry.size);
    if (entry.size === 0) return data;
    let position = 0;
    for (const cluster of this.#chain(entry.cluster)) {
      const count = Math.min(this.bytesPerCluster, entry.size - position);
      if (count <= 0) break;
      const start = this.#offset(cluster);
      data.set(this.image.subarray(start, start + count), position);
      position += count;
    }
    if (position !== entry.size) throw new CardError('unreadable');
    return data;
  }

  get freeBytes() { return this.#freeClusters(Infinity).length * this.bytesPerCluster; }

  // Changing

  /**
   * Adds a file to a folder at the top of the card, which is made if it isn't there, or to the top
   * itself. If its name is taken it gets a number, or with `isOnce` the one that's there stays as it
   * is. Returns the name it got.
   */
  add(fileName, data, { folder = '', isOnce = false, date = new Date() } = {}) {
    const wanted = this.hasShortNames ? usableShortName(fileName) : usableName(fileName);
    const cluster = folder ? this.#folder(folder, date) : 0;
    const taken = new Set(this.#entries(cluster).map((entry) => entry.name.toLowerCase()));
    if (isOnce && taken.has(wanted.toLowerCase())) return wanted;
    let name = wanted;
    for (let number = 2; taken.has(name.toLowerCase()); number++) {
      name = (this.hasShortNames ? numberedShortName : numberedName)(wanted, number);
    }
    const first = this.#store(data)[0] ?? 0;
    try {
      this.#addEntry(cluster, name, { attributes: 0x20, cluster: first, size: data.length, date });
    } catch (error) {
      this.#release(first);
      throw error;
    }
    return name;
  }

  /** The first cluster of a folder at the top of the card, which is made if it isn't there. */
  #folder(name, date) {
    const existing = this.#find(name);
    if (existing?.isFolder) return existing.cluster;
    if (existing) throw new CardError('nameTaken');
    const [cluster] = this.#store(new Uint8Array(this.bytesPerCluster));
    this.#tagSectors(this.#offset(cluster), this.bytesPerCluster);
    ['.', '..'].forEach((link, index) => {
      const entry = this.#offset(cluster) + index * ENTRY;
      this.image.set(bytesOf(link.padEnd(11)), entry);
      this.image[entry + 11] = 0x10;
      // The top of the card is 0.
      this.view.setUint16(entry + 26, index === 0 ? cluster : 0, true);
      this.#setDate(date, entry);
    });
    try {
      this.#addEntry(0, name, { attributes: 0x10, cluster, size: 0, date });
    } catch (error) {
      this.#release(cluster);
      throw error;
    }
    return cluster;
  }

  // Clusters

  #u16(offset) { return this.view.getUint16(offset, true); }
  #u32(offset) { return this.view.getUint32(offset, true); }
  #offset(cluster) { return this.dataOffset + (cluster - 2) * this.bytesPerCluster; }
  #next(cluster) { return this.#u16(this.fatOffset + cluster * 2); }

  #setNext(cluster, value) {
    for (let copy = 0; copy < this.fatCount; copy++) {
      this.view.setUint16(this.fatOffset + copy * this.fatSize + cluster * 2, value, true);
    }
  }

  /** Frees a chain. An empty file has none, and starts at 0. */
  #release(first) {
    if (first) for (const cluster of this.#chain(first)) this.#setNext(cluster, 0);
  }

  #chain(first) {
    const clusters = [];
    for (let cluster = first; cluster < 0xfff8; cluster = this.#next(cluster)) {
      if (cluster < 2 || cluster >= this.clusterCount + 2 || clusters.length >= this.clusterCount) {
        throw new CardError('unreadable');
      }
      clusters.push(cluster);
    }
    return clusters;
  }

  #freeClusters(limit) {
    const free = [];
    for (let cluster = 2; cluster < this.clusterCount + 2 && free.length < limit; cluster++) {
      if (this.#next(cluster) === 0) free.push(cluster);
    }
    return free;
  }

  /** Writes data to free clusters and links them. If there's no room, nothing changes. */
  #store(data) {
    const needed = Math.ceil(data.length / this.bytesPerCluster);
    const clusters = this.#freeClusters(needed);
    if (clusters.length < needed) throw new CardError('full');
    clusters.forEach((cluster, index) => {
      const part = data.subarray(index * this.bytesPerCluster, (index + 1) * this.bytesPerCluster);
      const start = this.#offset(cluster);
      this.image.set(part, start);
      this.image.fill(0, start + part.length, start + this.bytesPerCluster);
      this.#setNext(cluster, clusters[index + 1] ?? END_OF_CHAIN);
    });
    return clusters;
  }

  // Folders. The root is 0, and any other is its first cluster.

  #slots(folder) {
    const slots = [];
    const add = (start, size) => {
      for (let slot = start; slot < start + size; slot += ENTRY) slots.push(slot);
    };
    if (folder === 0) add(this.rootOffset, this.rootSize);
    else for (const cluster of this.#chain(folder)) add(this.#offset(cluster), this.bytesPerCluster);
    return slots;
  }

  #entries(folder) {
    const result = [];
    let longName = [];
    let sum = 0;
    for (const slot of this.#slots(folder)) {
      const first = this.image[slot];
      if (first === 0) break;
      const attributes = this.image[slot + 11];
      if (first === 0xe5) { longName = []; continue; }
      if (attributes === 0x0f) {
        if (first & 0x40 || this.image[slot + 13] !== sum) longName = [];
        sum = this.image[slot + 13];
        longName = [...NAME_UNITS.map((unit) => this.#u16(slot + unit)), ...longName];
        continue;
      }
      const units = longName;
      longName = [];
      // Volume labels, and the links to a folder itself and its parent.
      if (attributes & 0x08 || first === 0x2e) continue;

      const short = this.image.slice(slot, slot + 11);
      const hasLongName = units.length > 0 && sum === checksum(short);
      if (short[0] === 0x05) short[0] = 0xe5;
      const end = units.indexOf(0);
      const name = hasLongName
        ? String.fromCharCode(...(end < 0 ? units : units.slice(0, end)))
        : displayName(short, this.image[slot + 12], this.hasShortNames);
      const isFolder = (attributes & 0x10) !== 0;
      const cluster = this.#u16(slot + 26);
      if (!name || name.includes('/') || (isFolder && cluster < 2)) throw new CardError('unreadable');
      result.push({ name, short, isFolder, cluster, size: isFolder ? 0 : this.#u32(slot + 28) });
    }
    return result;
  }

  #find(path) {
    let folder = 0;
    const names = path.split('/').filter(Boolean);
    for (const [index, name] of names.entries()) {
      const match = this.#entries(folder).find((e) => e.name.toLowerCase() === name.toLowerCase());
      if (!match || index === names.length - 1) return match ?? null;
      if (!match.isFolder) return null;
      folder = match.cluster;
    }
    return null;
  }

  #addEntry(folder, name, { attributes, cluster, size, date }) {
    const short = this.hasShortNames ? exactShortName(name)
      : shortName(name, new Set(this.#entries(folder).map((entry) => entry.short.join())));
    const length = this.hasShortNames ? 0 : name.length;
    const units = Array.from({ length }, (_, index) => name.charCodeAt(index));
    const nameSlots = Math.ceil(units.length / 13);
    if (units.length % 13) units.push(0);
    while (units.length % 13) units.push(0xffff);

    const slots = this.#freeSlots(folder, nameSlots + 1);
    for (let index = 0; index < nameSlots; index++) {
      const slot = slots[index];
      const part = nameSlots - index;
      this.image.fill(0, slot, slot + ENTRY);
      this.image[slot] = part | (index === 0 ? 0x40 : 0);
      this.image[slot + 11] = 0x0f;
      this.image[slot + 13] = checksum(short);
      NAME_UNITS.forEach((unit, position) => {
        this.view.setUint16(slot + unit, units[(part - 1) * 13 + position], true);
      });
    }
    const slot = slots[nameSlots];
    this.image.fill(0, slot, slot + ENTRY);
    this.image.set(short, slot);
    this.image[slot + 11] = attributes;
    this.view.setUint16(slot + 26, cluster, true);
    this.view.setUint32(slot + 28, size, true);
    this.#setDate(date, slot);
  }

  #setDate(date, slot) {
    const year = Math.min(Math.max(date.getFullYear() - 1980, 0), 127);
    const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    this.view.setUint16(slot + 22, time, true);
    this.view.setUint16(slot + 24, (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate(), true);
  }

  /** Finds unused entries in a row, in a longer folder if need be. The top of the card can't grow. */
  #freeSlots(folder, count) {
    let run = [];
    for (const slot of this.#slots(folder)) {
      if (this.image[slot] !== 0 && this.image[slot] !== 0xe5) { run = []; continue; }
      run.push(slot);
      if (run.length === count) return run;
    }
    if (folder === 0) throw new CardError('full');
    const last = this.#chain(folder).at(-1);
    const [added] = this.#store(new Uint8Array(this.bytesPerCluster));
    this.#tagSectors(this.#offset(added), this.bytesPerCluster);
    this.#setNext(last, added);
    return this.#freeSlots(folder, count);
  }

  /**
   * Makes each sector of unused entries different, by numbering it in its last entry.
   *
   * EPOC keeps folders in memory, and when the card changes the core finds each old sector there
   * by its contents. It can't tell blank ones apart, so files added to them wouldn't show.
   * Nothing reads the number: an entry that starts with 0 is unused.
   *
   * EPOC reads a pack again when its door has been opened, so a pack doesn't need it.
   */
  #tagSectors(offset, count) {
    if (this.hasShortNames) return;
    for (let sector = offset; sector < offset + count; sector += SECTOR) {
      this.view.setUint32(sector + SECTOR - 4, sector / SECTOR, true);
    }
  }
}

// Names

/** EPOC's characters from 128 on a Series 3mx, IBM code page 850. Browsers can't decode it. */
const PACK_LETTERS = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';

function displayName(short, caseFlags, isOnPack) {
  const decoder = new TextDecoder('windows-1252');
  const decode = (bytes) => (isOnPack
    ? Array.from(bytes, (byte) => (byte < 128 ? String.fromCharCode(byte) : PACK_LETTERS[byte - 128])).join('')
    : decoder.decode(bytes));
  const text = (from, to, isLower) => {
    const trimmed = decode(short.slice(from, to)).trim();
    return isLower ? trimmed.toLowerCase() : trimmed;
  };
  const base = text(0, 8, caseFlags & 0x08);
  const ending = text(8, 11, caseFlags & 0x10);
  return ending ? `${base}.${ending}` : base;
}

function shortName(name, used) {
  const clean = (text) => text.toUpperCase().replace(/[ .]/g, '').replace(/[^A-Z0-9-]/g, '_');
  const dot = name.lastIndexOf('.');
  const base = clean(dot > 0 ? name.slice(0, dot) : name);
  const ending = clean(dot > 0 ? name.slice(dot + 1) : '').slice(0, 3).padEnd(3);
  for (let number = 1; ; number++) {
    const suffix = `~${number}`;
    const short = bytesOf((base.slice(0, 8 - suffix.length) + suffix).padEnd(8) + ending);
    if (!used.has(short.join())) return short;
  }
}

const splitName = (name) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
};

/** `name` with a number, for when the name is taken: "Letter 2.txt". */
export function numberedName(name, number) {
  const [base, ending] = splitName(name);
  return `${base} ${number}${ending}`;
}

/** The nearest name EPOC can show and open. It uses Windows' Latin characters. */
export function usableName(name) {
  let result = Array.from(name.normalize('NFC'), (character) => {
    if (character === '‘' || character === '’') return "'";
    if (character === '–' || character === '—') return '-';
    if (/\s/.test(character)) return ' ';
    return /^[ -~\u00a0-\u00ff]$/.test(character) && !'\\/:*?"<>|'.includes(character)
      ? character : '_';
  }).join('');
  if (result.length > 120) {
    const [base, ending] = splitName(result);
    const suffix = ending.length > 11 ? '' : ending;
    result = (suffix ? base : result).slice(0, 120 - suffix.length) + suffix;
  }
  return result.replace(/[ .]+$/, '') || '_';
}

// Short names, for a Series 3mx: up to eight characters, then a full stop and up to three more

/** The character's uppercase form as it's stored in a short name, or null if it can't be. */
function shortNameByte(character) {
  const upper = character.toUpperCase();
  const stored = upper.length === 1 ? upper : character;
  if (/^[ -~]$/.test(stored)) return stored.charCodeAt(0);
  const index = PACK_LETTERS.indexOf(stored);
  return index < 0 ? null : index + 128;
}

const isShortNameCharacter = (character) => (/^[ -~]$/.test(character)
  ? /[A-Za-z0-9_\-!#$%&'()@^{}~]/.test(character)
  : /^\p{L}$/u.test(character) && shortNameByte(character) !== null);

const joinShortName = (base, ending) => (ending ? `${base}.${ending}` : base);

/** The base and the ending, without their full stop. */
function shortNameParts(name) {
  const [base, ending] = splitName(name);
  return [base, ending.slice(1)];
}

/** The nearest name a Series 3mx can show and open. */
export function usableShortName(name) {
  const [base, ending] = shortNameParts(name.normalize('NFC'));
  const clean = (text, length) => Array.from(text.replace(/\s/g, ''), (character) => {
    if (character === '‘' || character === '’') return "'";
    if (character === '–' || character === '—') return '-';
    return isShortNameCharacter(character) ? character : '_';
  }).slice(0, length).join('');
  return joinShortName(clean(base, 8) || '_', clean(ending, 3));
}

/** `name` with a number, for when the name is taken: "Letter2.wrd". */
export function numberedShortName(name, number) {
  const [base, ending] = shortNameParts(usableShortName(name));
  return joinShortName(base.slice(0, 8 - String(number).length) + number, ending);
}

/** The entry for a name that `usableShortName` has made fit. */
function exactShortName(name) {
  const [base, ending] = shortNameParts(name);
  const short = Uint8Array.from([...base.padEnd(8), ...ending.padEnd(3)], shortNameByte);
  if (short[0] === 0xe5) short[0] = 0x05;
  return short;
}
