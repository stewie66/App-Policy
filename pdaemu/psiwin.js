// A small PsiWin: the link's switch, and the Psion's files. A port of PsiWinModel and PsiWinView.
import { numberedName, usableName } from './card.js';
import { isInstaller, kindOfContents, kinds } from './files.js';

const $ = (id) => document.getElementById(id);
const DOCUMENTS = 'C:\\Documents\\';
/** Above this, the memory card is much quicker than the cable. */
const LARGEST_FOR_CABLE = 1_000_000;
const STEP_BETWEEN_LOOKS = 3000;

const partsOf = (path) => path.split('\\').filter(Boolean);
/** "C: Documents", or "C:" for the top of a disk. */
const folderName = (path) => {
  const parts = partsOf(path);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)}` : parts[0];
};
const enclosing = (path) => {
  const parts = partsOf(path);
  return parts.length > 1 ? `${parts.slice(0, -1).join('\\')}\\` : null;
};
const isInstallerName = ({ name, isFolder }) => !isFolder && name.toLowerCase().endsWith('.sis');
const kindName = (file) => (isInstallerName(file) ? 'App installer' : kinds[file.kind]?.name ?? 'File');
const describeSize = (size) => (size < 1000 ? `${size} bytes`
  : size < 1_000_000 ? `${Math.round(size / 1000)} KB` : `${(size / 1_000_000).toFixed(1)} MB`);
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const element = (tag, className, text) => {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
};
const button = (className, text, action) => {
  const result = element('button', className, text);
  result.type = 'button';
  result.onclick = action;
  return result;
};

/** `send(type, details, transfer)` goes to the worker, and `ask` shows a message. */
export function createPsiWin({ send, ask, notify }) {
  /** off, connecting, connected or failed */
  let phase = 'off';
  let isShown = false;
  let model = null;
  let disks = [];
  let folder = DOCUMENTS;
  let files = [];
  /** `{ fileName, isToPsion, progress }`, where progress is null if there's no telling. */
  let transfer = null;
  /** `{ fileName, folder, isFinished }` for an app EPOC's installer has been given. */
  let installation = null;
  /** Goes up for each connection, so that answers for an earlier one can be told apart. */
  let connection = 0;
  let isLinkOn = localStorage.getItem('isPsiWinLinkOn') === 'true';

  // Requests to the worker

  const unanswered = new Map();
  let lastRequest = 0;
  function request(name, details = {}, transferred = []) {
    const id = ++lastRequest;
    return new Promise((resolve, reject) => {
      unanswered.set(id, { resolve, reject });
      send('link', { id, name, details }, transferred);
    });
  }
  function answer({ id, value, problem }) {
    const waiting = unanswered.get(id);
    unanswered.delete(id);
    if (problem) waiting?.reject(Object.assign(new Error(problem.message), { reason: problem.reason }));
    else waiting?.resolve(value);
  }
  const contents = (path) => request('contents', { path });

  // Connecting

  async function connect() {
    if (!model || phase === 'connecting' || phase === 'connected') return;
    const mine = ++connection;
    phase = 'connecting';
    show();
    try {
      const found = await request('connect');
      if (mine !== connection) return;
      disks = found;
      // It may have been showing a disk that this machine hasn't got.
      if (!disks.some((disk) => folder.startsWith(disk))) folder = DOCUMENTS;
      phase = 'connected';
      await refresh();
    } catch {
      if (mine === connection) phase = 'failed';
    }
    show();
  }

  function disconnect() {
    connection += 1;
    phase = 'off';
    files = [];
    installation = null;
    send('cancelCopy');
    request('disconnect').catch(() => {});
    show();
  }

  // Looking

  let isLooking = false;
  async function refresh() {
    if (phase !== 'connected' || isLooking) return;
    const mine = connection;
    const path = folder;
    isLooking = true;
    try {
      const items = await contents(path);
      if (installation && !installation.isFinished) {
        // The installer removes the file it was given once it has finished.
        const watched = installation;
        const names = (await contents(watched.folder)).map(({ name }) => name);
        if (!names.includes(watched.fileName)) watched.isFinished = true;
      }
      if (mine !== connection || path !== folder) return;
      files = items.sort((a, b) => b.isFolder - a.isFolder || collator.compare(a.name, b.name));
    } catch (error) {
      if (mine !== connection) return;
      if (error.reason === 'fileMissing' && path === folder && enclosing(path)) folder = enclosing(path);
      else if (error.reason === 'noAnswer') phase = 'failed';
      // Anything else is such as a card being changed. The next look tries again.
    } finally {
      isLooking = false;
      show();
    }
    if (path !== folder) await refresh();
  }
  setInterval(() => { if (isShown && !transfer && !document.hidden) refresh(); }, STEP_BETWEEN_LOOKS);

  function openFolder(path) {
    folder = path;
    files = [];
    show();
    refresh();
  }

  // Working

  /** Does one thing at a time over the cable, showing what it is. */
  async function run(fileName, isToPsion, title, action) {
    if (phase !== 'connected' || transfer) return;
    const mine = connection;
    transfer = { fileName, isToPsion, progress: null };
    show();
    try {
      await action();
    } catch (error) {
      if (mine === connection && error.reason !== 'cancelled') {
        if (error.reason === 'noAnswer') phase = 'failed';
        ask(title, error.message);
      }
    }
    transfer = null;
    show();
    refresh();
  }

  // To the Psion

  /** Copies a file and returns the name it got, which has a number if the name was taken. */
  async function copyTo(path, name, data) {
    const wanted = usableName(name);
    if (path === cardFolder()) {
      const added = await request('addToCard', { name: wanted, data }, [data]);
      if (added === null) throw new Error('There isn’t enough room on the Psion’s disk. Try the memory card, or delete something.');
      // EPOC can't read the card for a moment while it's being changed.
      for (let tries = 0; tries < 60; tries++) {
        const items = await contents(path).catch(() => []);
        if (items.some((item) => item.name === added)) return added;
        await new Promise((done) => { setTimeout(done, 500); });
      }
      throw new Error('The Psion’s disk isn’t ready. Try again in a moment.');
    }
    const taken = new Set((await contents(path)).map((item) => item.name.toLowerCase()));
    let free = wanted;
    for (let number = 2; taken.has(free.toLowerCase()); number++) free = usableName(numberedName(wanted, number));
    await request('write', { path: path + free, data }, [data]);
    return free;
  }
  const cardFolder = () => `${model.cardDisk}:\\`;

  /** A file the user chose, waiting to hear how to copy it. */
  let incoming = null;
  async function choose(file) {
    const data = await file.arrayBuffer();
    const kind = kindOfContents(new Uint8Array(data));
    incoming = { name: file.name, data, kind };
    $('copy-from').textContent = file.name;
    $('copy-name').value = file.name;
    const places = [[DOCUMENTS, folderName(DOCUMENTS)], [cardFolder(), `${model.cardDisk}: Memory card`]];
    // The folder being looked at is a likely place for it too.
    if (!places.some(([path]) => path === folder)) places.unshift([folder, folderName(folder)]);
    $('copy-to').replaceChildren(...places.map(([path, name]) => new Option(name, path)));
    const suitsCard = data.byteLength > LARGEST_FOR_CABLE;
    $('copy-to').value = suitsCard ? cardFolder() : places[0][0];
    $('copy-hint').textContent = `${suitsCard ? 'Big files are quicker on the memory card. ' : ''}${
      kind ? '' : 'It’s copied as it is, so the Psion can only open it if one of its programs can. '}The original stays where it is.`;
    $('copy-opens-row').hidden = !kinds[kind]?.program;
    $('copy-opens').checked = localStorage.getItem('opensCopiedFiles') !== 'false';
    $('copy').showModal();
  }
  $('copy-form').onsubmit = (event) => {
    event.preventDefault();
    const name = $('copy-name').value.trim();
    if (!name || !incoming) return;
    const { name: original, data, kind } = incoming;
    const path = $('copy-to').value;
    const opens = Boolean(kinds[kind]?.program) && $('copy-opens').checked;
    if (kinds[kind]?.program) localStorage.setItem('opensCopiedFiles', opens);
    incoming = null;
    $('copy').close();
    run(original, true, `Couldn’t Copy “${original}”`, async () => {
      const copied = await copyTo(path, name, data);
      if (opens) await request('open', { path: path + copied, kind });
    });
  };

  async function install(file) {
    const data = await file.arrayBuffer();
    if (!isInstaller(new Uint8Array(data))) {
      ask(`“${file.name}” Isn’t a Psion App`, 'Choose a .sis file made for EPOC, such as for the Series 5, Series 7 or netBook.');
      return;
    }
    run(file.name, true, `Couldn’t Install “${file.name}”`, async () => {
      const path = data.byteLength > LARGEST_FOR_CABLE ? cardFolder() : DOCUMENTS;
      await startInstaller(await copyTo(path, file.name, data), path);
    });
  }
  async function startInstaller(name, path) {
    await request('install', { path: path + name });
    installation = { fileName: name, folder: path, isFinished: false };
  }

  for (const [id, use] of [['psiwin-copy-input', choose], ['psiwin-install-input', install]]) {
    $(id).onchange = async ({ target }) => {
      const [file] = target.files;
      if (!file) return;
      if (file.size > 32 * 1024 * 1024) {
        ask('That File Is Too Big', 'The Psion’s memory card holds 32 MB.');
      } else {
        await use(file).catch((error) => ask('Couldn’t Open the File', error.message));
      }
      // So choosing the same file again counts as a change.
      target.value = '';
    };
  }

  // From the Psion

  /** Copies a file from the Psion to keep somewhere on this device. */
  function save(file) {
    const path = folder + file.name;
    run(file.name, false, `Couldn’t Save “${file.name}”`, async () => {
      const data = await request('read', { path, size: file.size, kind: file.kind });
      const saved = new File([data], file.name, { type: 'application/octet-stream' });
      // Sharing needs a tap of its own, because the one that asked for this was too long ago.
      if (navigator.canShare?.({ files: [saved] }) && navigator.maxTouchPoints > 0) {
        if (!(await ask(`“${file.name}” Is Ready`, 'Save it to Files, or share it.', 'Save…', { isDestructive: false }))) return;
        await navigator.share({ files: [saved] }).catch((error) => {
          if (error.name !== 'AbortError') throw error;
        });
      } else {
        const link = element('a');
        link.href = URL.createObjectURL(saved);
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
        notify(`“${file.name}” is in your downloads.`);
      }
    });
  }

  // On the Psion

  function showActions(file) {
    const path = folder + file.name;
    const action = (title, act, className = 'row') => button(className, title, () => {
      $('file-actions').close();
      act();
    });
    const actions = [action('Save to This Device…', () => save(file))];
    if (isInstallerName(file)) {
      actions.push(action('Install', () =>
        run(file.name, true, `Couldn’t Install “${file.name}”`, () => startInstaller(file.name, folder))));
    } else if (kinds[file.kind]?.program) {
      actions.push(action('Open on the Psion', () =>
        run(file.name, true, `Couldn’t Open “${file.name}”`, () =>
          request('open', { path, kind: file.kind, mayBeOpen: true }))));
    }
    actions.push(action('Delete…', async () => {
      if (!(await ask(`Delete “${file.name}” from the Psion?`, 'You can’t undo this.', 'Delete'))) return;
      run(file.name, true, `Couldn’t Delete “${file.name}”`, () => request('delete', { path }));
    }, 'row destructive'));
    $('file-title').textContent = file.name;
    $('file-details').textContent = `${kindName(file)} · ${describeSize(file.size)}`;
    $('file-list-actions').replaceChildren(...actions);
    $('file-actions').showModal();
  }

  // What's shown

  const statuses = { off: 'Off', connecting: 'Connecting…', connected: 'Connected', failed: 'Not connected' };
  let shownFiles = '';

  function show() {
    const isConnected = phase === 'connected';
    $('psiwin-switch').checked = isLinkOn;
    $('psiwin-status').textContent = statuses[phase];
    $('psiwin-status').dataset.phase = phase;
    $('psiwin-retry').hidden = phase !== 'failed';
    $('psiwin-hint').hidden = phase === 'connecting' || isConnected;
    $('psiwin-hint').textContent = phase === 'failed'
      ? 'The Psion didn’t answer. Go to its System screen, press Ctrl+L and set the link to Cable, then try again.'
      : 'Turn on the link to copy files both ways and install apps. It uses the Psion’s serial port, as PsiWin did.';
    $('psiwin-connected').hidden = !isConnected;

    $('psiwin-transfer').hidden = !transfer;
    if (transfer) {
      $('transfer-name').textContent = transfer.fileName;
      if (transfer.progress === null) $('transfer-progress').removeAttribute('value');
      else $('transfer-progress').value = transfer.progress;
    }
    $('psiwin-installation').hidden = !installation;
    if (installation) {
      $('installation-name').textContent = installation.fileName;
      $('installation-status').textContent = installation.isFinished
        ? 'Installed. Tap Extras on the Psion to find it.'
        : 'Answer the installer’s questions on the Psion.';
    }
    for (const id of ['psiwin-copy', 'psiwin-install']) $(id).disabled = Boolean(transfer);
    showFolders();
    showFiles();
  }

  function showFolders() {
    if (!model) return;
    const up = enclosing(folder);
    const options = [
      ...(up ? [[up, `Up to ${folderName(up)}`]] : []),
      ...(up && folder !== DOCUMENTS ? [[folder, folderName(folder)]] : []),
      [DOCUMENTS, folderName(DOCUMENTS)],
      ...disks.map((disk) => [`${disk}:\\`, `${disk}: ${disk === 'C' ? 'Internal disk' : 'Memory card'}`]),
    ];
    const unique = options.filter(([path], index) =>
      path === folder || index === 0 || options.findIndex(([other]) => other === path) === index);
    const wanted = JSON.stringify([unique, folder]);
    if ($('psiwin-folder').dataset.shown === wanted) return;
    $('psiwin-folder').dataset.shown = wanted;
    $('psiwin-folder').replaceChildren(...unique.map(([path, name]) => new Option(name, path)));
    $('psiwin-folder').selectedIndex = unique.findIndex(([path]) => path === folder);
  }

  function showFiles() {
    // Only when they've changed, so that a finger on one isn't interrupted.
    const latest = JSON.stringify([files, Boolean(transfer), folder]);
    if (latest === shownFiles) return;
    shownFiles = latest;
    const count = files.filter(({ isFolder }) => !isFolder).length;
    $('psiwin-count').textContent = `${count} ${count === 1 ? 'file' : 'files'}`;
    $('psiwin-files').replaceChildren(...files.map((file) => {
      const item = element('li');
      const row = button('file-row', undefined, () => {
        if (file.isFolder) openFolder(`${folder}${file.name}\\`); else showActions(file);
      });
      row.disabled = !file.isFolder && Boolean(transfer);
      const badge = element('span', 'badge');
      badge.dataset.kind = file.isFolder ? 'folder' : isInstallerName(file) ? 'installer' : file.kind ?? 'file';
      const text = element('span', 'file-text');
      text.append(element('span', 'file-name', file.name));
      if (!file.isFolder) text.append(element('span', 'file-kind', `${kindName(file)} · ${describeSize(file.size)}`));
      const more = element('span', 'more', file.isFolder ? '›' : '⋯');
      more.setAttribute('aria-hidden', 'true');
      row.append(badge, text, more);
      item.append(row);
      return item;
    }));
    if (files.length === 0) $('psiwin-files').append(element('li', 'empty', 'No files'));
  }

  $('psiwin-switch').onchange = ({ target }) => {
    isLinkOn = target.checked;
    localStorage.setItem('isPsiWinLinkOn', isLinkOn);
    if (isLinkOn) connect(); else disconnect();
  };
  $('psiwin-retry').onclick = connect;
  $('psiwin-copy').onclick = () => $('psiwin-copy-input').click();
  $('psiwin-install').onclick = () => $('psiwin-install-input').click();
  $('psiwin-folder').onchange = ({ target }) => openFolder(target.value);
  $('transfer-cancel').onclick = () => send('cancelCopy');
  $('installation-hide').onclick = () => {
    installation = null;
    show();
  };
  show();

  return {
    answer,
    showProgress(progress) {
      if (!transfer) return;
      transfer.progress = progress;
      $('transfer-progress').value = progress;
    },
    /** A Psion has started, which may be a different one. The link to the last has gone. */
    start(newModel) {
      const waiting = [...unanswered.values()];
      unanswered.clear();
      connection += 1;
      for (const { reject } of waiting) reject(Object.assign(new Error('The Psion restarted.'), { reason: 'off' }));
      model = newModel;
      phase = 'off';
      files = [];
      installation = null;
      show();
      if (isShown && isLinkOn) connect();
    },
    setShown(isVisible) {
      isShown = isVisible;
      if (isShown && isLinkOn) connect();
    },
  };
}
