// Parts that several sheets share: lists of files, what can be done with something, and saving.

export const $ = (id) => document.getElementById(id);

export const element = (tag, className, text) => {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
};
export const button = (className, text, action) => {
  const result = element('button', className, text);
  result.type = 'button';
  result.onclick = action;
  return result;
};

export const describeSize = (size) => (size < 1000 ? `${size} ${size === 1 ? 'byte' : 'bytes'}`
  : size < 1_000_000 ? `${Math.round(size / 1000)} KB` : `${(size / 1_000_000).toFixed(1)} MB`);

/** A row for a file or something like it. `picture` goes before its name. */
export function fileRow({ name, details, mark, picture }, action) {
  const row = button('file-row', undefined, action);
  const text = element('span', 'file-text');
  text.append(element('span', 'file-name', name));
  if (details) text.append(element('span', 'file-kind', details));
  const more = element('span', 'more', mark);
  more.setAttribute('aria-hidden', 'true');
  row.append(picture, text, more);
  return row;
}

export function badge(kind) {
  const result = element('span', 'badge');
  result.dataset.kind = kind;
  return result;
}

/** Shows what can be done with something. Each action is `[title, act, isDestructive]`. */
export function showActions(title, details, actions) {
  $('file-title').textContent = title;
  $('file-details').textContent = details;
  $('file-list-actions').replaceChildren(...actions.map(([name, act, isDestructive]) =>
    button(isDestructive ? 'row destructive' : 'row', name, () => {
      $('file-actions').close();
      act();
    })));
  $('file-actions').showModal();
}

/** Lets the user keep a file from the Psion somewhere on this device. */
export async function saveToDevice(name, data, { ask, notify }) {
  const saved = new File([data], name, { type: 'application/octet-stream' });
  // Sharing needs a tap of its own, because the one that asked for this was too long ago.
  if (navigator.canShare?.({ files: [saved] }) && navigator.maxTouchPoints > 0) {
    if (!(await ask(`“${name}” Is Ready`, 'Save it to Files, or share it.', 'Save…', { isDestructive: false }))) return;
    await navigator.share({ files: [saved] }).catch((error) => {
      if (error.name !== 'AbortError') throw error;
    });
    return;
  }
  const link = element('a');
  link.href = URL.createObjectURL(saved);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  notify(`“${name}” is in your downloads.`);
}
