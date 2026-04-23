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
