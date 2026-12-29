import { useState, type FormEvent } from 'react';
import { listProfiles } from '../../sim/profiles.ts';
import { MIN_PASSWORD } from '../../sync/account.ts';
import type { Progress } from '../../sync/engine.ts';
import { matchRiders } from '../../sync/match.ts';
import { formatCode } from '../../sync/seal.ts';
import { sync, type Found } from '../../sync/service.ts';
import { useSync } from '../hooks.ts';

export type AccountMode = 'create' | 'login' | 'forgot';

export function progressText(p: Progress | null): string | null {
  return p && `${p.phase === 'down' ? 'Getting' : 'Sending'} ${p.done} of ${p.total}…`;
}

export function RecoveryCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formatCode(code));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* not allowed: the code is on screen to select */
    }
  };
  return (
    <div className="recovery-code">
      <output aria-label="Recovery code">{formatCode(code)}</output>
      <button type="button" className="btn ghost small" onClick={() => void copy()}>
        {copied ? 'Copied' : 'Copy'}
      </button>
      <p className="muted small">
        Keep it somewhere safe. If you forget your password and no device is logged in, this code is the only way back to your
        rides: nobody else can open them, so nobody can reset the password for you.
      </p>
    </div>
  );
}

export function PrivacyLink() {
  return (
    <p className="small account-privacy">
      <a className="link" href="https://rideserpentine.com/privacy" target="_blank" rel="noreferrer">
        Privacy
      </a>
    </p>
  );
}

const TITLES: Record<AccountMode, string> = { create: 'Create your account', login: 'Log in', forgot: 'New password' };

interface Props {
  mode: AccountMode;
  /** First start: nobody has ridden here yet, so there is nobody to match with the riders in the account. */
  fresh: boolean;
  /** `empty`: the account had no riders yet. */
  onDone: (empty: boolean) => void;
  onCancel: () => void;
}

/** Create an account or log in. Whatever is on this device goes along both times. */
export function AccountForm({ mode: first, fresh, onDone, onCancel }: Props) {
  const view = useSync();
  const [mode, setMode] = useState(first);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [who, setWho] = useState<Record<string, string | null>>({});
  const [created, setCreated] = useState(false);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const here = listProfiles();

  const merge = async (f: Found, map: Record<string, string | null>) => {
    setBusy('Bringing your rides together…');
    await sync.merge(f, map);
    onDone(!f.riders.length);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(mode === 'create' ? 'Creating your account…' : 'Logging in…');
    try {
      if (mode === 'create') {
        await sync.createAccount(email, password);
        setCreated(true);
      } else {
        const count = (n: number) => n && setBusy(`Looking for your rides… ${n}`);
        const f = mode === 'login' ? await sync.login(email, password, count) : await sync.recover(email, code, password, count);
        if (fresh) return await merge(f, Object.fromEntries(here.map((p, i) => [p.id, f.riders[i]?.id ?? null])));
        const m = matchRiders(here, f.riders);
        if (m.sure) return await merge(f, m.who);
        setWho(m.who);
        setFound(f);
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  };

  if (busy) {
    return (
      <p className="account-busy" role="status">
        {(view.on && progressText(view.progress)) || busy}
      </p>
    );
  }

  if (created && view.recovery) {
    return (
      <div className="account-form">
        <p>
          Your account is ready. You log in with <b>{view.email}</b>. This is your recovery code:
        </p>
        <RecoveryCode code={view.recovery} />
        <div className="row">
          <button className="btn small" onClick={() => onDone(true)}>
            I've saved it
          </button>
        </div>
      </div>
    );
  }

  if (found) {
    return (
      <form
        className="account-form"
        onSubmit={(e) => {
          e.preventDefault();
          void merge(found, who);
        }}
      >
        <p>Who is riding here?</p>
        {here.map((p) => (
          <label key={p.id} className="account-who">
            <span>{p.name} on this device is</span>
            <select value={who[p.id] ?? ''} onChange={(e) => setWho({ ...who, [p.id]: e.target.value || null })}>
              {found.riders.map((r) => (
                <option key={r.id} value={r.id} disabled={here.some((q) => q.id !== p.id && who[q.id] === r.id)}>
                  {r.name}
                </option>
              ))}
              <option value="">someone new</option>
            </select>
          </label>
        ))}
        <p className="muted small">All rides are kept, from here and from the account. Weight, FTP and plan come from the account.</p>
        <div className="row">
          <button className="btn small">Continue</button>
          <button type="button" className="btn ghost small" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <form className="account-form" onSubmit={(e) => void submit(e)}>
      {fresh && <h2 id="welcome-title">{TITLES[mode]}</h2>}
      <label className="text-field">
        <span>Email</span>
        <input autoFocus required type="email" name="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {mode === 'forgot' && (
        <label className="text-field">
          <span>Recovery code</span>
          <input
            required
            className="code-input"
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
            value={code}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
      )}
      <label className="text-field">
        <span>{mode === 'forgot' ? 'New password' : 'Password'}</span>
        <input
          required
          type={shown ? 'text' : 'password'}
          name="password"
          minLength={mode === 'login' ? undefined : MIN_PASSWORD}
          placeholder={mode === 'login' ? '' : `at least ${MIN_PASSWORD} characters`}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <button type="button" className="link show-password" aria-pressed={shown} onClick={() => setShown(!shown)}>
        {shown ? 'Hide password' : 'Show password'}
      </button>
      {mode === 'create' && (
        <>
          <p className="muted small">
            Your email is only your login: no mail, no newsletter. Your rides, with weight and heart rate, are encrypted before
            they leave this device and stored in the EU. By creating the account you agree to that. You can delete it any
            time under Settings.
          </p>
          <PrivacyLink />
        </>
      )}
      {mode === 'forgot' && (
        <p className="muted small">
          Still logged in on another device? Then set a new password there instead: Settings, Account, Change password.
        </p>
      )}
      {error && (
        <p className="account-error small" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button className="btn small">{mode === 'create' ? 'Create account' : mode === 'login' ? 'Log in' : 'Set password and log in'}</button>
        <button type="button" className="btn ghost small" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            setError(null);
            setMode(mode === 'login' ? 'forgot' : 'login');
          }}
        >
          {mode === 'login' ? 'Forgot your password?' : 'Log in instead'}
        </button>
      </div>
    </form>
  );
}
