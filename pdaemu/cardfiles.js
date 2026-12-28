// The files on the memory card of a machine without PDALink, to copy both ways.
import { $, badge, describeSize, element, fileRow, saveToDevice } from './sheets.js';

/** A Series 3mx's files are known by their endings. */
const kinds = {
  WRD: 'word', SPR: 'sheet', DBF: 'data', AGN: 'agenda', JOT: 'jotter', WVE: 'record', PIC: 'sketch',
  APP: 'program', OPA: 'program', OPO: 'program', IMG: 'program',
};
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** `request(name, details)` asks the worker. */
export function createCardFiles({ request, ask, notify }) {
  async function show() {
    let files;
    try {
      files = await request('cardFiles');
    } catch {
      ask('Couldn’t Show the Files', 'The Psion’s memory card can’t be read. EPOC may be formatting it.');
      return;
    }
    files.sort((a, b) => collator.compare(a.path, b.path));
    $('card-files').replaceChildren(...files.map(({ path, size }) => {
      const parts = path.split('/');
      const name = parts.pop();
      const item = element('li');
      item.append(fileRow({
        name, details: [...parts, describeSize(size)].join(' · '), mark: '↓',
        picture: badge(kinds[name.split('.').at(-1).toUpperCase()] ?? 'file'),
      }, () => save(path, name)));
      return item;
    }));
    if (files.length === 0) $('card-files').append(element('li', 'empty', 'No files'));
    if (!$('card').open) $('card').showModal();
  }

  async function save(path, name) {
    try {
      await saveToDevice(name, await request('cardFile', { path }), { ask, notify });
    } catch (error) {
      ask(`Couldn’t Save “${name}”`, error.message);
    }
  }

  return {
    show,
    /** Shows a file that has just been added, if the list is open. */
    refresh() { if ($('card').open) show(); },
  };
}
