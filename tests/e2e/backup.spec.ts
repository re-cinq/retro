import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, freshBoard, openBoard } from './fixtures';

type ExportResult = { filename: string; bytes: number[] };

async function exportToTempFile(page: import('@playwright/test').Page): Promise<string> {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const result = (await page.evaluate(() =>
    (
      window as unknown as { __retroExport: () => Promise<ExportResult> }
    ).__retroExport(),
  )) as ExportResult;
  const path = join(tmpdir(), `retro-test-${Date.now()}-${result.filename}`);
  writeFileSync(path, Buffer.from(result.bytes));
  return path;
}

test('B1: a user can export a backup file of a board', async ({ context, board }) => {
  const page = await openBoard(context, board);
  await page.getByTestId('add-input-happy').fill('something to back up');
  await page.getByTestId('add-button-happy').click();
  await expect(
    page.getByTestId('items-happy').getByText('something to back up'),
  ).toBeVisible();

  const backupPath = await exportToTempFile(page);

  // The file exists, has a plausible size, and starts with the RETROBAK magic
  // string embedded in the plaintext header.
  const fs = await import('node:fs');
  const bytes = fs.readFileSync(backupPath);
  expect(bytes.length).toBeGreaterThan(40);
  const headerRegion = bytes.toString('utf8', 4, Math.min(bytes.length, 300));
  expect(headerRegion).toContain('RETROBAK');
  expect(headerRegion).toContain(board.slug);
});

test('B2: importing a backup with the same secret restores the board', async ({ browser }) => {
  const board = freshBoard();
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();

  try {
    const page1 = await openBoard(ctx1, board);
    await page1.getByTestId('add-input-happy').fill('cross-device item');
    await page1.getByTestId('add-button-happy').click();
    await expect(
      page1.getByTestId('items-happy').getByText('cross-device item'),
    ).toBeVisible();

    const backupPath = await exportToTempFile(page1);

    // Close ctx1 so ctx2 can't sync via webrtc — the test must prove import
    // brings the state across, not live sync.
    await ctx1.close();

    const page2 = await openBoard(ctx2, board);
    await expect(
      page2.getByTestId('items-happy').getByText('cross-device item'),
    ).toHaveCount(0);

    await page2.getByTestId('import-file-input').setInputFiles(backupPath);
    await expect(
      page2.getByTestId('items-happy').getByText('cross-device item'),
    ).toBeVisible({ timeout: 10_000 });
  } finally {
    await ctx1.close().catch(() => {});
    await ctx2.close();
  }
});

test('B3: importing with the wrong secret fails and state is unchanged', async ({
  browser,
}) => {
  const board = freshBoard();
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();

  try {
    const page1 = await openBoard(ctx1, board);
    await page1.getByTestId('add-input-happy').fill('secret thing');
    await page1.getByTestId('add-button-happy').click();
    await expect(
      page1.getByTestId('items-happy').getByText('secret thing'),
    ).toBeVisible();

    const backupPath = await exportToTempFile(page1);

    await ctx1.close();

    // ctx2 opens a parallel-universe board with a different password.
    const page2 = await openBoard(ctx2, board, `${board.password}-DIFFERENT`);
    await expect(
      page2.getByTestId('items-happy').getByText('secret thing'),
    ).toHaveCount(0);

    await page2.getByTestId('import-file-input').setInputFiles(backupPath);
    await expect(page2.getByTestId('import-error')).toBeVisible({ timeout: 5_000 });
    await expect(
      page2.getByTestId('items-happy').getByText('secret thing'),
    ).toHaveCount(0);
  } finally {
    await ctx1.close().catch(() => {});
    await ctx2.close();
  }
});

// Covers the 'malformed' / 'not-a-backup' ImportError branches — exercised
// when a user picks a file that isn't one of our backups at all.
test('backup: importing an unrelated file shows a clear error and leaves state unchanged', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  await page.getByTestId('add-input-happy').fill('Starting state');
  await page.getByTestId('add-button-happy').click();
  await expect(
    page.getByTestId('items-happy').getByText('Starting state'),
  ).toBeVisible();

  const path = join(tmpdir(), `retro-test-not-a-backup-${Date.now()}.txt`);
  writeFileSync(path, 'this is definitely not a retro backup file');

  await page.getByTestId('import-file-input').setInputFiles(path);

  await expect(page.getByTestId('import-error')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('import-error')).toContainText('not a valid retro backup');
  await expect(
    page.getByTestId('items-happy').getByText('Starting state'),
  ).toBeVisible();
});
