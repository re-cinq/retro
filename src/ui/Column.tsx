import { useState } from 'react';
import type * as Y from 'yjs';
import { Column as ColumnId } from '../crdt/doc';
import { addItem, readItems } from '../crdt/items';
import { useY } from '../hooks/useY';
import { Item } from './Item';

export type ColumnVariant = 'main' | 'action';

export function Column({
  doc,
  id,
  label,
  prompt,
  userId,
  variant = 'main',
}: {
  doc: Y.Doc;
  id: ColumnId;
  label: string;
  prompt?: string;
  userId: string;
  variant?: ColumnVariant;
}) {
  const items = useY(doc, () => readItems(doc, userId).filter((i) => i.column === id));
  const [text, setText] = useState('');

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    addItem(doc, { column: id, text: trimmed });
    setText('');
  };

  return (
    <section
      className={`column column-${id} column-variant-${variant}`}
      data-column={id}
    >
      <header className="column-header">
        <h2>{label}</h2>
        {prompt && <span className="column-prompt">{prompt}</span>}
      </header>
      <div className="column-body">
        <form
          className="add-item"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            data-testid={`add-input-${id}`}
            aria-label={`Add item to ${label}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={prompt ?? 'Add a card…'}
          />
          <button
            type="submit"
            data-testid={`add-button-${id}`}
            aria-label={`Add item to ${label}`}
          >
            +
          </button>
        </form>
        <ul className="items" data-testid={`items-${id}`}>
          {items.map((item) => (
            <Item key={item.id} doc={doc} userId={userId} item={item} />
          ))}
        </ul>
      </div>
    </section>
  );
}
