// Files on iOS: the share sheet for what the rider takes away, and a copy of every ride in the app's
// Documents folder, which the Files app shows. The web view's IndexedDB stays the store the app reads.

import { encodeFit, fitFileName } from '../sim/fit.ts';
import { toBase64 } from '../sync/base64.ts';
import type { RideRecord } from '../sim/types.ts';

/** The calls of @capacitor/filesystem we use. */
export interface Disk {
  writeFile(o: { path: string; data: string; directory: string; encoding?: string; recursive?: boolean }): Promise<{ uri: string }>;
  readdir(o: { path: string; directory: string }): Promise<{ files: { name: string }[] }>;
  deleteFile(o: { path: string; directory: string }): Promise<void>;
}

export interface ShareSheet {
  share(o: { title?: string; files?: string[] }): Promise<unknown>;
}

// the values of Directory.Documents, Directory.Cache and Encoding.UTF8
const DOCUMENTS = 'DOCUMENTS';
const CACHE = 'CACHE';
const UTF8 = 'utf8';
const RIDES = 'rides';

/** Date, route and id: two rides of a route on one day must not overwrite each other. */
export function rideBaseName(ride: RideRecord): string {
  return `${fitFileName(ride).replace(/\.fit$/, '')}_${ride.id}`;
}

export function createFiles(disk: Disk, sheet: ShareSheet) {
  return {
    async saveFile(bytes: Uint8Array, name: string) {
      const { uri } = await disk.writeFile({ path: `share/${name}`, data: toBase64(bytes), directory: CACHE, recursive: true });
      try {
        await sheet.share({ title: name, files: [uri] });
      } catch (e) {
        if (!/cancel/i.test((e as Error).message)) throw e;
      }
    },
    rideCopy: {
      async save(ride: RideRecord) {
        const base = `${RIDES}/${rideBaseName(ride)}`;
        await disk.writeFile({ path: `${base}.fit`, data: toBase64(encodeFit(ride)), directory: DOCUMENTS, recursive: true });
        await disk.writeFile({ path: `${base}.json`, data: JSON.stringify(ride), directory: DOCUMENTS, encoding: UTF8, recursive: true });
      },
      async remove(id: string) {
        const { files } = await disk.readdir({ path: RIDES, directory: DOCUMENTS });
        for (const f of files) {
          if (f.name.endsWith(`_${id}.fit`) || f.name.endsWith(`_${id}.json`)) await disk.deleteFile({ path: `${RIDES}/${f.name}`, directory: DOCUMENTS });
        }
      },
    },
  };
}
