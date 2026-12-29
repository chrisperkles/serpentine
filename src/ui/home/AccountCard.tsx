import { useState } from 'react';
import { MIN_PASSWORD } from '../../sync/account.ts';
import { canSync } from '../../sync/seal.ts';
import { sync } from '../../sync/service.ts';
import { useSync } from '../hooks.ts';
import { AccountForm, PrivacyLink, RecoveryCode, progressText, type AccountMode } from './AccountForm.tsx';

function when(t: number): string {
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `today at ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${time}`;
}

export function AccountCard() {
  const view = useSync();
  const [form, setForm] = useState<AccountMode | null>(null);
  const [open, setOpen] = useState<'recovery' | 'password' | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const attempt = async (fn: () => Promise<void>) => {
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  const failed = error ?? view.problem;
  const message = failed && (
    <p className="account-error small" role="alert">
      {failed}
    </p>
  );

  const said = done && (
    <p className="small" role="status">
      {done}
    </p>
  );

  if (!view.on || form) {
    return (
      <section className="account-card">
        <h2>Account</h2>
        {!form && said}
        {form ? (
          <AccountForm mode={form} fresh={false} onDone={() => setForm(null)} onCancel={() => setForm(null)} />
        ) : (
          <>
            <p className="muted small">
              You ride without an account: everything stays on this device. With a free account your riders, rides, plans,
              workouts and routes are the same on every device, and what you have here goes along.
            </p>
            {message}
            <PrivacyLink />
            {canSync() ? (
              <div className="row">
                <button className="btn small" onClick={() => setForm('create')}>
                  Create account
                </button>
                <button className="btn ghost small" onClick={() => setForm('login')}>
                  Log in
                </button>
              </div>
            ) : (
              <p className="muted small">An account needs a newer system: iOS 16.4 or later on iPhone and iPad.</p>
            )}
          </>
        )}
      </section>
    );
  }

  return (
    <section className="account-card">
      <h2>Account</h2>
      <p className="account-state" role="status">
        <span className={`dot${view.problem ? '' : ' ok'}`} aria-hidden />
        <span>
          <b>{view.email}</b>
          <small>{view.running ? (progressText(view.progress) ?? 'Syncing…') : view.last ? `Synced ${when(view.last)}` : 'Not synced yet'}</small>
        </span>
      </p>
      {message}
      {said}
      {open === 'recovery' && <RecoveryCode code={view.recovery!} />}
      {open === 'password' && (
        <form
          className="account-form"
          onSubmit={(e) => {
            e.preventDefault();
            void attempt(async () => {
              await sync.changePassword(password);
              setPassword('');
              setOpen(null);
              setDone('Password changed. Your other devices stay logged in.');
            });
          }}
        >
          <input type="email" name="email" autoComplete="username" value={view.email ?? ''} readOnly hidden />
          <label className="text-field">
            <span>New password</span>
            <input
              autoFocus
              required
              type="password"
              name="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD}
              placeholder={`at least ${MIN_PASSWORD} characters`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="row">
            <button className="btn small" disabled={busy}>
              Save password
            </button>
          </div>
        </form>
      )}
      <div className="row">
        <button className="btn ghost small" disabled={view.running} onClick={() => sync.request(0)}>
          Sync now
        </button>
        <button
          className="btn ghost small"
          onClick={() => {
            if (confirm('Log out on this device? Everything stays here, but no longer syncs.')) sync.logout();
          }}
        >
          Log out
        </button>
      </div>
      <div className="row account-more">
        <button className="link" onClick={() => setOpen(open === 'recovery' ? null : 'recovery')}>
          {open === 'recovery' ? 'Hide recovery code' : 'Recovery code'}
        </button>
        <button className="link" onClick={() => setOpen(open === 'password' ? null : 'password')}>
          Change password
        </button>
        <button
          className="link danger"
          disabled={busy}
          onClick={() => {
            if (!confirm('Delete your account and everything it holds online? This can’t be undone. Your devices keep what they have, but no longer sync.')) return;
            void attempt(async () => {
              await sync.deleteAccount();
              setOpen(null);
              setDone('Your account and everything it held online are deleted. Your rides are still on this device.');
            });
          }}
        >
          Delete account
        </button>
      </div>
      <PrivacyLink />
    </section>
  );
}
