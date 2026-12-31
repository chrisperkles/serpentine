import { useEffect, useRef } from 'react';
import { DevicesPanel } from './home/shared.tsx';

/** The devices, over the ride. The ride goes on behind it. */
export function DevicesDialog({ started, onClose }: { started: boolean; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const done = useRef(onClose);
  done.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && done.current();
    window.addEventListener('keydown', k);
    return () => {
      window.removeEventListener('keydown', k);
      if (before?.isConnected) before.focus();
    };
  }, []);
  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="devices-dialog" role="dialog" aria-modal="true" aria-labelledby="devices-title">
        <header>
          <h2 id="devices-title">Devices</h2>
          <button ref={close} className="btn ghost" onClick={onClose}>
            {started ? 'Back to the ride' : 'Close'}
          </button>
        </header>
        <DevicesPanel riding={started} />
      </div>
    </div>
  );
}
