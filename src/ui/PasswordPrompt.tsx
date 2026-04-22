import { FormEvent, useState } from 'react';
import type { OpenError } from '../board/session';

const ERROR_DETAILS: Record<
  OpenError,
  { testId: string; message: string }
> = {
  'wrong-password': {
    testId: 'password-error',
    message: 'Wrong password for this board.',
  },
  'connection-trouble': {
    testId: 'connection-error',
    message:
      "Couldn't reach other users on this board. Check your network and try again.",
  },
  error: {
    testId: 'open-error',
    message: 'Could not open the board. Try again.',
  },
};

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

  const details = error ? ERROR_DETAILS[error] : null;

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
        {details && (
          <p className="password-error" data-testid={details.testId} role="alert">
            {details.message}
          </p>
        )}
      </form>
    </div>
  );
}
