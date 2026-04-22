import { useEffect, useReducer } from 'react';
import type * as Y from 'yjs';

type Observable = Y.Map<unknown> | Y.Array<unknown> | Y.Text | Y.Doc;

// Re-runs `select` whenever anything inside `source` changes. observeDeep is
// coarse but correct; optimize later if a hot path shows up.
export function useY<T>(source: Observable, select: () => T): T {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    const handler = () => bump();
    // Y.Doc exposes `on('update', ...)`; Y shared types expose observeDeep.
    if ('observeDeep' in source) {
      (source as Exclude<Observable, Y.Doc>).observeDeep(handler);
      return () => (source as Exclude<Observable, Y.Doc>).unobserveDeep(handler);
    }
    source.on('update', handler);
    return () => source.off('update', handler);
  }, [source]);
  return select();
}
