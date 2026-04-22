import { useState } from 'react';
import type * as Y from 'yjs';
import { Column as ColumnId } from '../crdt/doc';
import { addItem, readItems } from '../crdt/items';
import { useY } from '../hooks/useY';
import { Item } from './Item';

export function Column({
  doc,
  id,
  label,
  userId,
}: {
  doc: Y.Doc;
  id: ColumnId;
  label: string;
  userId: string;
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
    <section className="column" data-column={id}>
      <h2>{label}</h2>
      <ul className="items" data-testid={`items-${id}`}>
        {items.map((item) => (
          <Item key={item.id} doc={doc} userId={userId} item={item} />
        ))}
      </ul>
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
          placeholder={`Add to ${label}...`}
        />
        <button type="submit" data-testid={`add-button-${id}`}>
          Add
        </button>
      </form>
    </section>
  );
}
