import { FormEvent, useState } from 'react';
import type { OpenError } from '../board/session';

export function PasswordPrompt({
  busy,
  error,
  onSubmit,
}: {
  busy: boolean;
  error: OpenError | null;
  onSubmit: (password: string) => void;
}) {
  const [password, setPassword] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!password) return;
    onSubmit(password);
  };

  return (
    <div className="password-prompt" data-testid="password-prompt">
      <form onSubmit={submit}>
        <label>
          <span>Password</span>
          <input
            type="password"
            aria-label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            disabled={busy}
          />
        </label>
        <button type="submit" disabled={busy || !password}>
          {busy ? 'Opening…' : 'Open board'}
        </button>
        {error && (
          <p className="password-error" data-testid="password-error" role="alert">
            {error === 'wrong-password'
              ? 'Wrong password for this board.'
              : 'Could not open the board. Try again.'}
          </p>
        )}
      </form>
    </div>
  );
}
