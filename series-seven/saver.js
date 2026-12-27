// Compresses and saves away from the Psion, which would pause for it otherwise.
import * as storage from './storage.js';

// One at a time, so an older save never replaces a newer one.
let last = Promise.resolve();
self.onmessage = ({ data }) => { last = last.then(() => save(data)); };

async function save({ id, items }) {
  try {
    const compressed = await Promise.all(
      Object.entries(items).map(async ([key, bytes]) => [key, await storage.compress(bytes)]));
    await storage.save(Object.fromEntries(compressed));
    self.postMessage({ id });
  } catch (error) {
    self.postMessage({ id, problem: error?.message ?? String(error) });
  }

}
