import { useEffect, useMemo, useRef, useState } from 'react';
import type * as Y from 'yjs';
import {
  cycleDiscuss,
  deleteItem,
  DISCUSSION_DURATION_MS,
  getItemYText,
  ItemView,
  toggleVote,
} from '../crdt/items';
import { useYTextInput } from '../hooks/useYTextInput';

function discussState(item: ItemView): 'active' | 'done' | 'none' {
  if (item.isBeingDiscussed) return 'active';
  if (item.hasBeenDiscussed) return 'done';
  return 'none';
}

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function DiscussionTimer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const remaining = DISCUSSION_DURATION_MS - (now - startedAt);
  return (
    <span
      className="item-timer"
      data-testid="discussion-timer"
      aria-label="Discussion time remaining"
    >
      {formatRemaining(remaining)}
    </span>
  );
}

export function Item({
  doc,
  userId,
  item,
}: {
  doc: Y.Doc;
  userId: string;
  item: ItemView;
}) {
  const [editing, setEditing] = useState(false);
  const yText = useMemo(() => getItemYText(doc, item.id), [doc, item.id]);
  const { value, onChange, inputRef } = useYTextInput(yText);
  const liRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (item.isBeingDiscussed) {
      liRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [item.isBeingDiscussed]);

  return (
    <li
      ref={liRef}
      className="item"
      data-item-id={item.id}
      data-discuss-state={discussState(item)}
    >
      {editing ? (
        <form
          className="item-edit"
          onSubmit={(e) => {
            e.preventDefault();
            setEditing(false);
          }}
        >
          <input
            ref={inputRef}
            aria-label="Edit item text"
            value={value}
            onChange={onChange}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false);
            }}
            autoFocus
          />
          <button type="submit" aria-label="Save item" className="item-button item-button-primary">
            Save
          </button>
        </form>
      ) : (
        <div
          className="item-view"
          onClick={(e) => {
            if ((e.target as Element).closest('button')) return;
            cycleDiscuss(doc, item.id);
          }}
        >
          <button
            type="button"
            className="item-vote"
            aria-label={item.votedByMe ? 'Remove vote' : 'Vote'}
            onClick={() => toggleVote(doc, item.id, userId)}
            data-voted={item.votedByMe ? 'true' : 'false'}
          >
            <span className="item-vote-icon" aria-hidden="true">
              ▲
            </span>
            <span
              className="vote-count"
              data-testid="vote-count"
              aria-label="Vote count"
            >
              {item.voteCount}
            </span>
          </button>
          <span className="item-text">{item.text}</span>
          <div className="item-actions">
            {item.isBeingDiscussed && item.discussionStartedAt !== undefined && (
              <DiscussionTimer startedAt={item.discussionStartedAt} />
            )}
            <button
              type="button"
              className="item-button"
              aria-label="Edit item"
              onClick={() => setEditing(true)}
            >
              <span aria-hidden="true">✏️</span>
            </button>
            <button
              type="button"
              className="item-button item-button-danger"
              aria-label="Delete item"
              onClick={() => deleteItem(doc, item.id)}
            >
              <span aria-hidden="true">✕</span>
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
