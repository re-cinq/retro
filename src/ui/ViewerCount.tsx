import { useEffect, useState } from 'react';
import type { Awareness } from 'y-protocols/awareness';

export function ViewerCount({ awareness }: { awareness: Awareness }) {
  const [count, setCount] = useState(() => awareness.getStates().size);

  useEffect(() => {
    const update = () => setCount(awareness.getStates().size);
    awareness.on('change', update);
    update();
    return () => awareness.off('change', update);
  }, [awareness]);

  return (
    <span className="viewer-count" data-testid="viewer-count" aria-label="Viewer count">
      {count}
    </span>
  );
}
