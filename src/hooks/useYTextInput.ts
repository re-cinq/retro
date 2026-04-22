import { ChangeEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { applyStringDiffToYText } from '../crdt/items';

// Bind an <input> (or <textarea>) to a Y.Text so that local keystrokes become
// insert/delete ops on the shared text and remote edits reappear here. Cursor
// position is preserved across the controlled-input re-render after each
// local keystroke so the user can keep typing.
//
// Not covered: remote edits moving the caret. For our retro cards that's
// acceptable — users rarely edit the same word at once, and the S2 feature
// test only asserts that both sides' characters survive, not caret UX.
export function useYTextInput(yText: Y.Text | null) {
  const [value, setValue] = useState(() => yText?.toString() ?? '');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingCaret = useRef<number | null>(null);

  useEffect(() => {
    if (!yText) return;
    setValue(yText.toString());
    const handler = () => setValue(yText.toString());
    yText.observe(handler);
    return () => yText.unobserve(handler);
  }, [yText]);

  useLayoutEffect(() => {
    if (inputRef.current && pendingCaret.current !== null) {
      const pos = pendingCaret.current;
      try {
        inputRef.current.setSelectionRange(pos, pos);
      } catch {
        // setSelectionRange throws on some input types; best-effort only.
      }
      pendingCaret.current = null;
    }
  });

  const onChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      if (!yText) return;
      const newValue = e.target.value;
      pendingCaret.current = e.target.selectionStart ?? newValue.length;
      applyStringDiffToYText(yText, newValue);
    },
    [yText],
  );

  return { value, onChange, inputRef };
}
