import { test, expect, freshBoard, openBoard, tryOpenBoard } from './fixtures';

test('A3: opening with a different password on the same device shows a clear error offline', async ({
  context,
  board,
}) => {
  // First open with the correct password establishes the fingerprint.
  const page1 = await openBoard(context, board);
  await page1.getByTestId('add-input-happy').fill('Only for correct password');
  await page1.getByTestId('add-button-happy').click();
  await expect(
    page1.getByTestId('items-happy').getByText('Only for correct password'),
  ).toBeVisible();
  await page1.evaluate(
    () => (window as unknown as { __retroFlush: () => Promise<void> }).__retroFlush(),
  );
  await page1.close();

  // Now reopen with a wrong password in the SAME browser context — localStorage
  // (and IndexedDB) persist, but no other peers are online.
  const page2 = await tryOpenBoard(context, board, `${board.password}-WRONG`);

  // Fingerprint mismatch fires before the 500ms canary timeout.
  await expect(page2.getByTestId('password-error')).toBeVisible({ timeout: 3_000 });
  await expect(page2.getByTestId('columns')).toHaveCount(0);
  await expect(page2.getByText('Only for correct password')).toHaveCount(0);
});

test('A2: wrong password while other users are online shows a clear error', async ({
  browser,
}) => {
  const board = freshBoard();

  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();

  try {
    // First user creates and opens the board with the correct password.
    const page1 = await openBoard(ctx1, board);
    await page1.getByTestId('add-input-happy').fill('Secret content');
    await page1.getByTestId('add-button-happy').click();
    await expect(
      page1.getByTestId('items-happy').getByText('Secret content'),
    ).toBeVisible();

    // Second user tries to join with the wrong password while page1 is online.
    const page2 = await tryOpenBoard(ctx2, board, `${board.password}-WRONG`);

    // Wait for the canary timeout + error surface.
    await expect(page2.getByTestId('password-error')).toBeVisible({ timeout: 15_000 });
    await expect(page2.getByTestId('columns')).toHaveCount(0);
    await expect(page2.getByText('Secret content')).toHaveCount(0);
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});
