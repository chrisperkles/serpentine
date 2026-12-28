import { host } from '../native/host.ts';

export function download(data: Uint8Array | string, name: string, type = 'application/octet-stream') {
  if (host.saveFile) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    void host.saveFile(bytes, name).catch((e: unknown) => alert(`Could not share ${name}: ${(e as Error).message}`));
    return;
  }
  const url = URL.createObjectURL(new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
