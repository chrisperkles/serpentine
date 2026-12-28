// The device list shown while scanning: the iOS counterpart of the Mac app's chooser (electron/preload.ts),
// with the same words. Styles are in chooser.css.

import type { Chooser } from './bluetooth.ts';
import './chooser.css';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export const domChooser: Chooser = {
  open(onPick, onCancel) {
    const scrim = el('div', 'bt-scrim');
    const panel = el('div', 'bt-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Choose a Bluetooth device');
    const status = el('div', 'bt-status');
    status.append(el('span', 'bt-dot'), el('span', '', 'Searching nearby…'));
    const list = el('div', 'bt-list');
    const hint = el('p', 'bt-hint', 'Not listed? Pedal to wake the trainer, and quit Zwift and Zwift Companion: a trainer talks to one app at a time.');
    const cancel = el('button', 'btn ghost bt-cancel', 'Cancel');
    cancel.addEventListener('click', onCancel);
    panel.append(el('h2', '', 'Choose a device'), status, list, hint, cancel);
    scrim.append(panel);
    scrim.addEventListener('click', (e) => e.target === scrim && onCancel());
    document.body.append(scrim);
    const rows = new Map<string, HTMLElement>();
    return {
      add(d) {
        let name = rows.get(d.id);
        if (!name) {
          const row = el('button', 'bt-device');
          name = el('span', '');
          row.append(name);
          if (d.lastUsed) row.append(el('span', 'bt-tag', 'Last used'));
          row.addEventListener('click', () => onPick(d.id));
          rows.set(d.id, name);
          list.append(row);
        }
        name.textContent = d.name;
      },
      close: () => scrim.remove(),
    };
  },
};
