import type * as Y from 'yjs';
import { readItems } from '../crdt/items';
import { readArchives } from '../crdt/retros';
import { useY } from '../hooks/useY';

const COLUMN_LABELS: Record<string, string> = {
  happy: 'Happy',
  idea: 'Idea',
  sad: 'Sad',
  action: 'Action',
};

export function ArchiveDrawer({
  doc,
  userId,
  onClose,
}: {
  doc: Y.Doc;
  userId: string;
  onClose: () => void;
}) {
  const { archives, itemsByRetro } = useY(doc, () => {
    const list = readArchives(doc);
    const all = readItems(doc, userId, { allRetros: true });
    const grouped = new Map<string, typeof all>();
    for (const item of all) {
      const bucket = grouped.get(item.retroId) ?? [];
      bucket.push(item);
      grouped.set(item.retroId, bucket);
    }
    return { archives: list, itemsByRetro: grouped };
  });

  return (
    <div className="archive-drawer" data-testid="archive-drawer">
      <header className="archive-drawer-header">
        <h2>Archived retros</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </header>
      {archives.length === 0 && (
        <p className="archive-drawer-empty" data-testid="archive-drawer-empty">
          No archived retros yet.
        </p>
      )}
      {archives.map((arch) => {
        const items = itemsByRetro.get(arch.retroId) ?? [];
        return (
          <section
            className="archive-entry"
            key={arch.retroId}
            data-testid={`archive-${arch.retroId}`}
          >
            <h3>
              Ended {new Date(arch.endedAt).toLocaleString()}
              {arch.name ? ` — ${arch.name}` : ''}
            </h3>
            {items.length === 0 ? (
              <p className="archive-entry-empty">No items in this retro.</p>
            ) : (
              <ul className="archive-items">
                {items.map((item) => (
                  <li key={item.id} className="archive-item">
                    <span className="archive-item-column">
                      {COLUMN_LABELS[item.column] ?? item.column}
                    </span>
                    <span className="archive-item-text">{item.text}</span>
                    <span className="archive-item-votes">
                      {item.voteCount} {item.voteCount === 1 ? 'vote' : 'votes'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
