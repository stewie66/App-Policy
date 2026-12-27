// Keeps the ROM, the Psion's memory and its memory card on this device, in IndexedDB.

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

/** Saves all the items or, if anything goes wrong, none of them. */
export const save = (items) => transact('readwrite', (store) => {
  for (const [key, value] of Object.entries(items)) store.put(value, key);
});

export const remove = (key) => transact('readwrite', (store) => store.delete(key));

const through = (bytes, stream) =>
  new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();

export const compress = (bytes) => through(bytes, new CompressionStream('gzip'));
export const decompress = async (bytes) =>
  new Uint8Array(await through(bytes, new DecompressionStream('gzip')));
