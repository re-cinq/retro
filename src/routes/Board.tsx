import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  BoardSession,
  OpenError,
  closeSession,
  exposeTestHooks,
  openSession,
} from '../board/session';
import { endRetro } from '../crdt/retros';
import { getOrCreateUserId } from '../identity';
import { ArchiveDrawer } from '../ui/ArchiveDrawer';
import { BackupControls } from '../ui/BackupControls';
import { Column } from '../ui/Column';
import { ConnectionStatus } from '../ui/ConnectionStatus';
import { PasswordPrompt } from '../ui/PasswordPrompt';
import { ViewerCount } from '../ui/ViewerCount';

const COLUMNS = [
  { id: 'happy', label: 'Happy' },
  { id: 'idea', label: 'Idea' },
  { id: 'sad', label: 'Sad' },
  { id: 'action', label: 'Action' },
] as const;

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

  // When the browser reports offline, explicitly disconnect webrtc.
  // Playwright's context.setOffline, and real-world OS network drops, do not
  // always tear down already-established WebRTC DataChannels — without this
  // the app would keep broadcasting over the stale channel.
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
      <header className="board-header">
        <h1>Retro</h1>
        <span className="slug" data-testid="slug">
          {safeSlug}
        </span>
        {state.kind === 'open' && (
          <>
            <ConnectionStatus />
            <button
              type="button"
              className="end-retro-button"
              onClick={() => endRetro(state.session.doc)}
            >
              End retro
            </button>
            <button
              type="button"
              className="archive-toggle"
              onClick={() => setArchiveOpen((v) => !v)}
              aria-expanded={archiveOpen}
            >
              {archiveOpen ? 'Back to board' : 'Archived retros'}
            </button>
            <BackupControls session={state.session} />
            <span className="viewer-count-wrap" aria-label="Viewers online">
              <ViewerCount awareness={state.session.webrtc.awareness} />
              <span className="viewer-count-label"> online</span>
            </span>
          </>
        )}
      </header>
      {state.kind === 'open' ? (
        archiveOpen ? (
          <ArchiveDrawer
            doc={state.session.doc}
            userId={userId}
            onClose={() => setArchiveOpen(false)}
          />
        ) : (
          <div className="columns" data-testid="columns">
            {COLUMNS.map((c) => (
              <Column
                key={c.id}
                doc={state.session.doc}
                id={c.id}
                label={c.label}
                userId={userId}
              />
            ))}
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
