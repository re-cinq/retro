import { test, expect, openBoard } from './fixtures';

// Layout invariant (not tied to a feature ID): when a column grows past the
// viewport the page scrolls as a whole, and no inner container has its own
// scrollbar. Verified by filling a column with enough items to exceed the
// viewport, then checking that .items fits its content while the document
// root exceeds its client area.
test('layout: overflowing content scrolls the window, not a column', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  await page.setViewportSize({ width: 1280, height: 600 });

  for (let i = 0; i < 40; i++) {
    await page.getByTestId('add-input-happy').fill(`card-${i}`);
    await page.getByTestId('add-button-happy').click();
  }
  await expect(page.getByTestId('items-happy').getByText('card-39')).toBeVisible();

  // The document itself is taller than the viewport → page-level scroll.
  const docScrolls = await page.evaluate(() => {
    const de = document.documentElement;
    return de.scrollHeight > de.clientHeight;
  });
  expect(docScrolls).toBe(true);

  // No inner container (.items in any column, or .archive-drawer/.column-body)
  // has its own scrollable overflow.
  const inner = await page.evaluate(() => {
    const targets = Array.from(
      document.querySelectorAll(
        '.items, .column-body, .archive-drawer, .board-body',
      ),
    );
    return targets
      .map((el) => ({
        cls: el.className,
        scrolls: el.scrollHeight - el.clientHeight,
      }))
      .filter((r) => r.scrolls > 1);
  });
  expect(inner).toEqual([]);
});

// L1: on portrait-orientation viewports, the happy/idea/sad columns stack
// vertically instead of sitting side-by-side. Verified by loading the board
// at a portrait size and checking each main column's top is below the
// previous column's bottom — i.e. they're in a single vertical run, not a
// horizontal row.
test('L1: main columns stack vertically in portrait', async ({
  context,
  board,
}) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 414, height: 896 });
  await page.goto(board.url);
  await page.getByLabel('Password').fill(board.password);
  await page.getByRole('button', { name: 'Open board' }).click();
  await expect(page.getByTestId('columns')).toBeVisible({ timeout: 15_000 });

  // Sanity-check that the media query fired.
  const isPortrait = await page.evaluate(
    () => matchMedia('(orientation: portrait)').matches,
  );
  expect(isPortrait).toBe(true);

  const boxes = await page.evaluate(() => {
    const ids = ['happy', 'idea', 'sad'];
    return ids.map((id) => {
      const el = document.querySelector(`[data-column="${id}"]`);
      const r = (el as HTMLElement).getBoundingClientRect();
      return { id, top: r.top, bottom: r.bottom };
    });
  });

  // Each column's top is at or below the previous column's bottom — a
  // side-by-side layout would have overlapping top values instead.
  expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].bottom - 1);
  expect(boxes[2].top).toBeGreaterThanOrEqual(boxes[1].bottom - 1);
});
