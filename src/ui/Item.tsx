import { useMemo, useState } from 'react';
import type * as Y from 'yjs';
import { cycleDiscuss, deleteItem, getItemYText, ItemView, toggleVote } from '../crdt/items';
import { useYTextInput } from '../hooks/useYTextInput';

function discussState(item: ItemView): 'active' | 'done' | 'none' {
  if (item.isBeingDiscussed) return 'active';
  if (item.hasBeenDiscussed) return 'done';
  return 'none';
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

  return (
    <li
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
            <button
              type="button"
              className="item-button"
              aria-label="Edit item"
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
            <button
              type="button"
              className="item-button item-button-danger"
              aria-label="Delete item"
              onClick={() => deleteItem(doc, item.id)}
            >
              Delete
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
