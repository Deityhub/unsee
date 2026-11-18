import { pickerShortcut } from './shared.js';

// Show the user's real shortcut (they may have changed or removed it) and the right undo key.
const shortcut = await pickerShortcut();
for (const el of document.querySelectorAll('.shortcut')) el.textContent = shortcut;
if (!shortcut) for (const el of document.querySelectorAll('.press')) el.remove();
if (/Mac|iPhone|iPad/.test(navigator.platform)) {
  for (const el of document.querySelectorAll('.undo-key')) el.textContent = '⌘Z';
}
