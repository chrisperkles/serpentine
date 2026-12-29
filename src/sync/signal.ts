// The thin line between the app's storage and the sync: storage says that something changed or was deleted
// here, the sync says that something came in. Loads nothing, and does nothing while sync is off.

export const STATE_KEY = 'serpentine.sync';
const DELETED_KEY = 'serpentine.sync.deleted';

const changes = new Set<() => void>();
const arrivals = new Set<() => void>();

function readDeleted(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DELETED_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

function writeDeleted(list: string[]) {
  try {
    if (list.length) localStorage.setItem(DELETED_KEY, JSON.stringify(list));
    else localStorage.removeItem(DELETED_KEY);
  } catch {
    /* storage blocked */
  }
}

export function syncIsOn(): boolean {
  try {
    return localStorage.getItem(STATE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Something on this device changed: a sync follows shortly. */
export function localChange() {
  for (const fn of changes) fn();
}

export function onLocalChange(fn: () => void): () => void {
  changes.add(fn);
  return () => void changes.delete(fn);
}

/** Deleted on purpose, so it goes on every device. Anything that is merely missing comes back instead. */
export function noteDeleted(key: string) {
  if (!syncIsOn()) return;
  writeDeleted([...new Set([...readDeleted(), key])]);
  localChange();
}

/** Saved, perhaps again after it was deleted (the same GPX file imported twice). */
export function noteSaved(key: string) {
  const list = readDeleted();
  if (list.includes(key)) writeDeleted(list.filter((k) => k !== key));
  localChange();
}

export const deletions = {
  list: readDeleted,
  forget(keys: string[]) {
    writeDeleted(readDeleted().filter((k) => !keys.includes(k)));
  },
};

/** The sync changed something on this device: screens read their data again. */
export function arrived() {
  for (const fn of arrivals) fn();
}

export function onArrival(fn: () => void): () => void {
  arrivals.add(fn);
  return () => void arrivals.delete(fn);
}
