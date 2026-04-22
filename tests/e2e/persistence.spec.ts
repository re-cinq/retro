import { test, expect, freshBoard, openBoard } from './fixtures';

test('P2: offline users keep editing; changes sync when they reconnect', async ({
  browser,
}) => {
  const board = freshBoard();
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();

  try {
    const page1 = await openBoard(ctx1, board);
    const page2 = await openBoard(ctx2, board);

    // Baseline: sync works before going offline.
    await page1.getByTestId('add-input-happy').fill('Before offline');
    await page1.getByTestId('add-button-happy').click();
    await expect(
      page2.getByTestId('items-happy').getByText('Before offline'),
    ).toBeVisible({ timeout: 10_000 });

    // ctx2 drops off the network.
    await ctx2.setOffline(true);
    await expect(page2.getByTestId('offline-indicator')).toBeVisible({ timeout: 5_000 });

    // ctx2 can still add items locally while offline.
    await page2.getByTestId('add-input-sad').fill('Offline note');
    await page2.getByTestId('add-button-sad').click();
    await expect(
      page2.getByTestId('items-sad').getByText('Offline note'),
    ).toBeVisible();

    // ctx1 must not see ctx2's offline write yet.
    await expect(
      page1.getByTestId('items-sad').getByText('Offline note'),
    ).toHaveCount(0);

    // Reconnect and the offline write propagates.
    await ctx2.setOffline(false);
    await expect(
      page1.getByTestId('items-sad').getByText('Offline note'),
    ).toBeVisible({ timeout: 30_000 });
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

test('P1: a previously-visited board is restored after reopening', async ({
  context,
  board,
}) => {
  const page1 = await openBoard(context, board);
  await page1.getByTestId('add-input-happy').fill('Persist me');
  await page1.getByTestId('add-button-happy').click();
  await expect(
    page1.getByTestId('items-happy').getByText('Persist me', { exact: true }),
  ).toBeVisible();

  // Barrier: wait until IndexedDB has committed the write before closing the page.
  await page1.evaluate(
    () =>
      (
        window as unknown as { __retroFlush: () => Promise<void> }
      ).__retroFlush(),
  );
  await page1.close();

  const page2 = await openBoard(context, board);
  await expect(
    page2.getByTestId('items-happy').getByText('Persist me', { exact: true }),
  ).toBeVisible();
});
