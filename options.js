import { bindSettings, hiddenRows, isSiteKey, pickerShortcut, saveHidden } from './shared.js';

const $ = s => document.querySelector(s);

bindSettings($('#enabled'), $('#color'));
pickerShortcut().then(s => ($('#shortcut').textContent = s || 'Not set'));

async function render() {
  const all = await chrome.storage.local.get(null);
  const hosts = Object.keys(all).filter(isSiteKey).sort();

  $('#sites').replaceChildren(...hosts.map(host => {
    const site = document.createElement('div');
    site.className = 'site';

    const head = document.createElement('div');
    head.className = 'row';
    const name = document.createElement('h3');
    name.textContent = host || 'Local files';
    const showAll = document.createElement('button');
    showAll.className = 'link';
    showAll.textContent = 'Show all';
    showAll.setAttribute('aria-label', `Show all ${all[host].length} hidden on ${name.textContent}`);
    showAll.onclick = () => saveHidden(host, []);
    head.append(name, showAll);

    const list = document.createElement('ul');
    list.className = 'hidden-list';
    list.append(...hiddenRows(host, all[host]));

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

chrome.storage.onChanged.addListener(render);
render();
