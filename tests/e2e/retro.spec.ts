import { test, expect, openBoard } from './fixtures';

test('R1, R2: ending a retro archives the items and clears the board', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);

  await page.getByTestId('add-input-happy').fill('First-retro item');
  await page.getByTestId('add-button-happy').click();
  await expect(
    page.getByTestId('items-happy').getByText('First-retro item', { exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'End', exact: true }).click();

  // R1: an archive entry was created for the old retro.
  const archiveCount = await page.evaluate(() => {
    const session = (window as unknown as {
      __retroSession: {
        doc: {
          getArray: (
            name: 'archives',
          ) => { length: number };
        };
      };
    }).__retroSession;
    return session.doc.getArray('archives').length;
  });
  expect(archiveCount).toBe(1);

  // R2: active board is empty after ending the retro.
  await expect(
    page.getByTestId('items-happy').getByText('First-retro item', { exact: true }),
  ).toHaveCount(0);

  // And a new item can be added under the new retro.
  await page.getByTestId('add-input-happy').fill('Second-retro item');
  await page.getByTestId('add-button-happy').click();
  await expect(
    page.getByTestId('items-happy').getByText('Second-retro item', { exact: true }),
  ).toBeVisible();
});

test('R4: clicking End plays a celebration animation', async ({ context, board }) => {
  const page = await openBoard(context, board);

  await expect(page.getByTestId('confetti')).toHaveCount(0);
  await page.getByRole('button', { name: 'End', exact: true }).click();

  const overlay = page.getByTestId('confetti');
  await expect(overlay).toBeVisible();
  // The overlay renders many falling pieces — confirm the whole burst, not
  // just the wrapper, actually mounted.
  await expect(overlay.locator('.confetti-piece')).toHaveCount(140);

  // The overlay must also unmount itself so repeat presses retrigger cleanly
  // and the DOM doesn't keep accumulating dead nodes.
  await expect(overlay).toHaveCount(0, { timeout: 10_000 });
});

test('R3: items from previous retros can be viewed in the archive', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);

  await page.getByTestId('add-input-happy').fill('Item to archive');
  await page.getByTestId('add-button-happy').click();
  await page.getByTestId('add-input-sad').fill('Another archived item');
  await page.getByTestId('add-button-sad').click();

  await page.getByRole('button', { name: 'End', exact: true }).click();

  // Active board should be empty now.
  await expect(
    page.getByTestId('items-happy').getByText('Item to archive'),
  ).toHaveCount(0);

  // Open the archive drawer and verify old items appear there.
  await page.getByRole('button', { name: 'Archived', exact: true }).click();
  const drawer = page.getByTestId('archive-drawer');
  await expect(drawer.getByText('Item to archive', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Another archived item', { exact: true })).toBeVisible();
});

// Empty-archive state: first-time visitors see a friendly message before any
// retro has been ended. Without this, a regression could silently render a
// blank drawer.
test('archive: empty state message appears before any retro has ended', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  await page.getByRole('button', { name: 'Archived', exact: true }).click();
  const drawer = page.getByTestId('archive-drawer');
  await expect(drawer).toBeVisible();
  await expect(page.getByTestId('archive-drawer-empty')).toContainText(
    'No archived retros yet',
  );
});
