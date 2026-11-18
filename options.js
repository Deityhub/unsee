import {
  bindSettings, entryOf, exportBackup, hiddenRows, importBackup, isSiteKey, keyName, parseBackup, PAUSED_KEY,
  pickerShortcut, saveHidden, setPaused,
} from './shared.js';

const $ = s => document.querySelector(s);

bindSettings($('#enabled'), $('#color'));
pickerShortcut().then(s => ($('#shortcut').textContent = s || 'Not set'));

async function render() {
  const all = await chrome.storage.local.get(null);
  const hosts = Object.keys(all).filter(isSiteKey).sort();
  const paused = (all[PAUSED_KEY] || []).sort();

  $('#paused-section').hidden = paused.length === 0;
  $('#paused').replaceChildren(...paused.map(host => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = host;
    const resume = document.createElement('button');
    resume.className = 'ghost';
    resume.textContent = 'Resume';
    resume.setAttribute('aria-label', `Resume Unsee on ${host}`);
    resume.onclick = () => setPaused(host, false);
    li.append(name, resume);
    return li;
  }));

  $('#sites').replaceChildren(...hosts.map(host => {
    const site = document.createElement('div');
    site.className = 'site';

    const head = document.createElement('div');
    head.className = 'row';
    const name = document.createElement('h3');
    name.textContent = keyName(host);
    if (paused.includes(host)) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = 'paused';
      name.append(tag);
    }
    const showAll = document.createElement('button');
    showAll.className = 'link';
    showAll.textContent = 'Show all';
    showAll.setAttribute('aria-label', `Show all ${all[host].length} hidden on ${keyName(host)}`);
    showAll.onclick = () => saveHidden(host, []);
    head.append(name, showAll);

    const list = document.createElement('ul');
    list.className = 'hidden-list';
    list.append(...hiddenRows(all[host].map(entry => ({ key: host, entry: entryOf(entry) }))));

    site.append(head, list);
    return site;
  }));

  $('#none').hidden = hosts.length > 0;
  $('#reset').hidden = hosts.length === 0;
  $('#reset').onclick = () => {
    if (confirm(`Show every hidden element on all ${hosts.length} sites? This can't be undone.`)) {
      chrome.storage.local.remove(hosts);
    }
  };
}

// ---- Backup ----------------------------------------------------------------
function backupMessage(text, isError = false) {
  $('#backup-msg').textContent = text;
  $('#backup-msg').className = isError ? 'error' : 'muted';
}

$('#export').onclick = async () => {
  const url = URL.createObjectURL(new Blob([await exportBackup()], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `unsee-backup-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  backupMessage('Backup saved to your downloads.');
};

$('#import').onclick = () => $('#import-file').click();
$('#import-file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = ''; // so choosing the same file again still triggers a change
  if (!file) return;
  try {
    const backup = parseBackup(await file.text());
    const added = await importBackup(backup);
    const skipped = backup.skipped ? ` ${backup.skipped} invalid item${backup.skipped === 1 ? ' was' : 's were'} skipped.` : '';
    backupMessage(`Imported ${added} new hidden item${added === 1 ? '' : 's'}.${skipped}`);
  } catch (err) {
    backupMessage(err.message, true);
  }
};

chrome.storage.onChanged.addListener(render);
render();
