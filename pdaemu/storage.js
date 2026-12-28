// Keeps each ROM, and each Psion's memory and memory card, on this device, in IndexedDB.
//
// rom-<model>            A ROM
// state-<ROM's hash>     Everything that Psion was doing, compressed
// details-<hash>         When that was, as in Machine.snapshot(), and its save number
// trying-<hash>          There while a Psion carries on from its state but hasn't worked yet
// memory-<hash>          Its memory, compressed, to restart from if the state can't be used
// memory-number-<hash>   The save number of that
// card-<model>           The memory card, compressed, and card-number-<model>
// samples-<model>        There once its memory card has had the sample files
// kept-<hash>-<id>       A state the user saved: its name, date and a picture of its screen, with
// kept-state-<hash>-<id> and kept-memory-<hash>-<id>, as in state-<hash> and memory-<hash>
//
// Save numbers go up, so they tell which of these is the latest.

// The app's old name, kept so that nothing saved under it is lost.
const DATABASE = 'series-seven';
const STORE = 'items';

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Safari can drop a connection while the app is in the background, so each use opens its own.
async function transact(mode, use) {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = use(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error ?? new Error('Saving was interrupted'));
    });
  } finally {
    database.close();
  }
}

export const load = (key) => transact('readonly', (store) => store.get(key));

export const keys = () => transact('readonly', (store) => store.getAllKeys());

/** Saves all the items or, if anything goes wrong, none of them. Null removes one. */
export const save = (items) => transact('readwrite', (store) => {
  for (const [key, value] of Object.entries(items)) {
    if (value === null) store.delete(key); else store.put(value, key);
  }
});

/**
 * Moves what a version with only the Series 7 saved to where it is now, all at once. Never over
 * anything newer, because that version may still be in use at its old address, and shares this.
 */
export const update = () => transact('readwrite', (store) => {
  for (const [old, now] of [['rom', 'rom-series7'], ['card', 'card-series7']]) {
    const request = store.get(old);
    const newer = store.getKey(now);
    newer.onsuccess = () => {
      if (request.result === undefined || newer.result !== undefined) return;
      store.put(request.result, now);
      store.delete(old);
    };
  }
});

const through = (bytes, stream) =>
  new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();

export const compress = (bytes) => through(bytes, new CompressionStream('gzip'));
export const decompress = async (bytes) =>
  new Uint8Array(await through(bytes, new DecompressionStream('gzip')));
