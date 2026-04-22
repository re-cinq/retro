import { test, expect, freshBoard, openBoard } from './fixtures';

test('S2: concurrent edits to the same item merge without loss', async ({ browser }) => {
  const board = freshBoard();
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();

  try {
    const page1 = await openBoard(ctx1, board);
    const page2 = await openBoard(ctx2, board);

    await page1.getByTestId('add-input-happy').fill('ABC');
    await page1.getByTestId('add-button-happy').click();

    const col1 = page1.getByTestId('items-happy');
    const col2 = page2.getByTestId('items-happy');
    await expect(col2.getByText('ABC', { exact: true })).toBeVisible({ timeout: 10_000 });

    await col1.getByRole('button', { name: 'Edit item' }).click();
    await col2.getByRole('button', { name: 'Edit item' }).click();

    const input1 = col1.getByRole('textbox', { name: 'Edit item text' });
    const input2 = col2.getByRole('textbox', { name: 'Edit item text' });
    await expect(input1).toHaveValue('ABC');
    await expect(input2).toHaveValue('ABC');

    await input1.focus();
    await page1.keyboard.press('Home');
    await input2.focus();
    await page2.keyboard.press('End');

    // Type each user's fragment in parallel so Yjs actually sees concurrent ops.
    await Promise.all([
      (async () => {
        await input1.focus();
        await page1.keyboard.press('Home');
        await page1.keyboard.type('X-');
      })(),
      (async () => {
        await input2.focus();
        await page2.keyboard.press('End');
        await page2.keyboard.type('-Y');
      })(),
    ]);

    // Wait for both sides to converge to the same merged value containing X, A, B, C, Y in order.
    await expect.poll(
      async () => {
        const v1 = await input1.inputValue();
        const v2 = await input2.inputValue();
        return v1 === v2 ? v1 : null;
      },
      { timeout: 10_000 },
    ).toMatch(/X.*A.*B.*C.*Y/);
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

test('S3: viewer count reflects other users on the board', async ({ browser }) => {
  const board = freshBoard();
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();

  try {
    const page1 = await openBoard(ctx1, board);
    await expect(page1.getByTestId('viewer-count')).toHaveText('1', { timeout: 10_000 });

    const page2 = await openBoard(ctx2, board);
    await expect(page1.getByTestId('viewer-count')).toHaveText('2', { timeout: 10_000 });
    await expect(page2.getByTestId('viewer-count')).toHaveText('2', { timeout: 10_000 });
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

test('A1, S1: users sharing a URL and password see each other\'s items live', async ({
  browser,
}) => {
  const board = freshBoard();

  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();

  try {
    const page1 = await openBoard(ctx1, board);
    const page2 = await openBoard(ctx2, board);

    await page1.getByTestId('add-input-happy').fill('From user 1');
    await page1.getByTestId('add-button-happy').click();
    await expect(
      page2.getByTestId('items-happy').getByText('From user 1', { exact: true }),
    ).toBeVisible({ timeout: 10_000 });

    await page2.getByTestId('add-input-idea').fill('From user 2');
    await page2.getByTestId('add-button-idea').click();
    await expect(
      page1.getByTestId('items-idea').getByText('From user 2', { exact: true }),
    ).toBeVisible({ timeout: 10_000 });
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});
