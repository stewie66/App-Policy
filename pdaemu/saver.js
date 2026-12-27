// Compresses and saves away from the Psion, which would pause for it otherwise.
import * as storage from './storage.js';

// One at a time, so an older save never replaces a newer one.
let last = Promise.resolve();
self.onmessage = ({ data }) => { last = last.then(() => save(data)); };

/** `bytes` are compressed, and saved together with `values`. */
async function save({ id, bytes, values }) {
  try {
    const compressed = await Promise.all(
      Object.entries(bytes).map(async ([key, item]) => [key, await storage.compress(item)]));
    await storage.save({ ...Object.fromEntries(compressed), ...values });
    self.postMessage({ id });
  } catch (error) {
    self.postMessage({ id, problem: error?.message ?? String(error) });
  }
}
