import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  BoardSession,
  OpenError,
  closeSession,
  exposeTestHooks,
  openSession,
} from '../board/session';
import { sortByVotes } from '../crdt/items';
import { endRetro } from '../crdt/retros';
import { getOrCreateUserId } from '../identity';
import { ArchiveDrawer } from '../ui/ArchiveDrawer';
import { BackupControls } from '../ui/BackupControls';
import { Column } from '../ui/Column';
import { Confetti } from '../ui/Confetti';
import { ConnectionStatus } from '../ui/ConnectionStatus';
import { PasswordPrompt } from '../ui/PasswordPrompt';
import { ViewerCount } from '../ui/ViewerCount';

const MAIN_COLUMNS = [
  { id: 'happy', label: 'Happy', prompt: "We're glad that…" },
  { id: 'idea', label: 'Idea', prompt: "We're wondering about…" },
  { id: 'sad', label: 'Sad', prompt: "It wasn't so great that…" },
] as const;

const ACTION_COLUMN = {
  id: 'action',
  label: 'Action',
  prompt: 'Add an action item…',
} as const;

const SIGNALING: string[] = [
  import.meta.env.VITE_SIGNALING_URL ?? 'wss://signaling.yjs.dev',
];

const CANARY_TIMEOUT_MS = import.meta.env.VITE_CANARY_TIMEOUT_MS
  ? parseInt(import.meta.env.VITE_CANARY_TIMEOUT_MS, 10)
  : undefined;

type UiState =
  | { kind: 'prompting' }
  | { kind: 'opening' }
  | { kind: 'error'; reason: OpenError }
  | { kind: 'open'; session: BoardSession };

export function Board() {
  const { slug } = useParams();
  const safeSlug = slug ?? 'unknown';
  const [state, setState] = useState<UiState>({ kind: 'prompting' });
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [confettiNonce, setConfettiNonce] = useState<number | null>(null);
  const userId = useMemo(() => getOrCreateUserId(safeSlug), [safeSlug]);
  const sessionRef = useRef<BoardSession | null>(null);

  useEffect(() => {
    return () => {
      if (sessionRef.current) {
        closeSession(sessionRef.current);
        sessionRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (state.kind !== 'open') return;
    const { webrtc } = state.session;
    const onOffline = () => {
      try {
        webrtc.disconnect();
      } catch {
        // provider may already be disconnecting
      }
    };
    const onOnline = () => {
      try {
        webrtc.connect();
      } catch {
        // provider may already be connecting
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [state]);

  const submit = useCallback(
    async (password: string) => {
      setState({ kind: 'opening' });
      const result = await openSession({
        slug: safeSlug,
        password,
        signaling: SIGNALING,
        canaryTimeoutMs: CANARY_TIMEOUT_MS,
      });
      if (result.ok) {
        sessionRef.current = result.session;
        exposeTestHooks(result.session);
        setState({ kind: 'open', session: result.session });
      } else {
        setState({ kind: 'error', reason: result.reason });
      }
    },
    [safeSlug],
  );

  return (
    <div className="board">
      {confettiNonce !== null && (
        <Confetti key={confettiNonce} onDone={() => setConfettiNonce(null)} />
      )}
      <header className="board-header">
        <div className="board-header-brand">
          <h1>Retro</h1>
          <span className="slug" data-testid="slug">
            {safeSlug}
          </span>
        </div>
        <div className="board-header-actions">
          {state.kind === 'open' && (
            <>
              <ConnectionStatus />
              <span className="viewer-count-wrap" aria-label="Viewers online">
                <ViewerCount awareness={state.session.webrtc.awareness} />
                <span className="viewer-count-label"> online</span>
              </span>
              <button
                type="button"
                className="header-button"
                onClick={() => sortByVotes(state.session.doc)}
              >
                Sort
              </button>
              <button
                type="button"
                className="header-button"
                onClick={() => setArchiveOpen((v) => !v)}
                aria-expanded={archiveOpen}
              >
                {archiveOpen ? 'Back to board' : 'Archived retros'}
              </button>
              <button
                type="button"
                className="header-button"
                onClick={() => {
                  setConfettiNonce(Date.now());
                  endRetro(state.session.doc);
                }}
              >
                End
              </button>
              <BackupControls session={state.session} />
            </>
          )}
        </div>
      </header>
      {state.kind === 'open' ? (
        archiveOpen ? (
          <ArchiveDrawer
            doc={state.session.doc}
            userId={userId}
            onClose={() => setArchiveOpen(false)}
          />
        ) : (
          <div className="board-body" data-testid="columns">
            <div className="columns-main">
              {MAIN_COLUMNS.map((c) => (
                <Column
                  key={c.id}
                  doc={state.session.doc}
                  id={c.id}
                  label={c.label}
                  prompt={c.prompt}
                  userId={userId}
                  variant="main"
                />
              ))}
            </div>
            <div className="columns-action">
              <Column
                doc={state.session.doc}
                id={ACTION_COLUMN.id}
                label={ACTION_COLUMN.label}
                prompt={ACTION_COLUMN.prompt}
                userId={userId}
                variant="action"
              />
            </div>
          </div>
        )
      ) : (
        <PasswordPrompt
          busy={state.kind === 'opening'}
          error={state.kind === 'error' ? state.reason : null}
          onSubmit={submit}
        />
      )}
    </div>
  );
}
