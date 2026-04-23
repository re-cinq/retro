import { test, expect, openBoard } from './fixtures';

test('I1: a user can add new items to every column', async ({ context, board }) => {
  const page = await openBoard(context, board);

  const cases = [
    { column: 'happy', label: 'Happy', text: 'Pairing went well' },
    { column: 'idea', label: 'Idea', text: 'Rotate retro facilitator' },
    { column: 'sad', label: 'Sad', text: 'Flaky CI all week' },
    { column: 'action', label: 'Action', text: 'Write migration notes' },
  ] as const;

  for (const c of cases) {
    await page.getByTestId(`add-input-${c.column}`).fill(c.text);
    await page.getByTestId(`add-button-${c.column}`).click();
    await expect(
      page.getByTestId(`items-${c.column}`).getByText(c.text, { exact: true }),
    ).toBeVisible();
  }
});

test('I2: a user can edit the text of an existing item', async ({ context, board }) => {
  const page = await openBoard(context, board);
  const col = page.getByTestId('items-happy');
  await page.getByTestId('add-input-happy').fill('Original text');
  await page.getByTestId('add-button-happy').click();

  await expect(col.getByText('Original text', { exact: true })).toBeVisible();
  await col.getByRole('button', { name: 'Edit item' }).click();
  await col.getByRole('textbox', { name: 'Edit item text' }).fill('Updated text');
  await col.getByRole('button', { name: 'Save item' }).click();

  await expect(col.getByText('Updated text', { exact: true })).toBeVisible();
  await expect(col.getByText('Original text', { exact: true })).toHaveCount(0);
});

test('I4, I5: a user can toggle an upvote and the count reflects', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  const col = page.getByTestId('items-happy');
  await page.getByTestId('add-input-happy').fill('Worth a vote');
  await page.getByTestId('add-button-happy').click();

  await expect(col.getByTestId('vote-count')).toHaveText('0');
  await col.getByRole('button', { name: 'Vote' }).click();
  await expect(col.getByTestId('vote-count')).toHaveText('1');
  await col.getByRole('button', { name: 'Remove vote' }).click();
  await expect(col.getByTestId('vote-count')).toHaveText('0');
});

test('I6: clicking an item cycles it through being-discussed → has-been-discussed → plain', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  await page.getByTestId('add-input-happy').fill('Topic');
  await page.getByTestId('add-button-happy').click();
  const col = page.getByTestId('items-happy');
  const item = col.locator('li.item').filter({ hasText: 'Topic' });

  await expect(item).toHaveAttribute('data-discuss-state', 'none');
  await item.locator('.item-text').click();
  await expect(item).toHaveAttribute('data-discuss-state', 'active');
  await item.locator('.item-text').click();
  await expect(item).toHaveAttribute('data-discuss-state', 'done');
  await item.locator('.item-text').click();
  await expect(item).toHaveAttribute('data-discuss-state', 'none');
});

test('I7: starting a new discussion rolls the previous one forward to has-been-discussed', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  await page.getByTestId('add-input-happy').fill('First');
  await page.getByTestId('add-button-happy').click();
  await page.getByTestId('add-input-happy').fill('Second');
  await page.getByTestId('add-button-happy').click();

  const col = page.getByTestId('items-happy');
  const first = col.locator('li.item').filter({ hasText: 'First' });
  const second = col.locator('li.item').filter({ hasText: 'Second' });

  await first.locator('.item-text').click();
  await expect(first).toHaveAttribute('data-discuss-state', 'active');
  await expect(second).toHaveAttribute('data-discuss-state', 'none');

  await second.locator('.item-text').click();
  await expect(first).toHaveAttribute('data-discuss-state', 'done');
  await expect(second).toHaveAttribute('data-discuss-state', 'active');
});

test('I6, I7: clicking an item button does not advance the discussion state', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  await page.getByTestId('add-input-happy').fill('Topic');
  await page.getByTestId('add-button-happy').click();
  const col = page.getByTestId('items-happy');
  const item = col.locator('li.item').filter({ hasText: 'Topic' });

  await expect(item).toHaveAttribute('data-discuss-state', 'none');
  await item.getByRole('button', { name: 'Vote' }).click();
  await expect(item).toHaveAttribute('data-discuss-state', 'none');
});

test('I8: the Sort button reorders each column by upvote count, highest first', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);

  for (const text of ['H-one', 'H-two', 'H-three']) {
    await page.getByTestId('add-input-happy').fill(text);
    await page.getByTestId('add-button-happy').click();
  }
  for (const text of ['S-one', 'S-two']) {
    await page.getByTestId('add-input-sad').fill(text);
    await page.getByTestId('add-button-sad').click();
  }

  const happy = page.getByTestId('items-happy');
  const sad = page.getByTestId('items-sad');

  // Vote once per targeted item. Single user can only vote once per item, so we
  // differentiate counts by which items receive a vote at all.
  await happy.locator('li.item').filter({ hasText: 'H-three' }).getByRole('button', { name: 'Vote' }).click();
  await sad.locator('li.item').filter({ hasText: 'S-two' }).getByRole('button', { name: 'Vote' }).click();

  await expect(happy.locator('li.item')).toHaveText([/H-one/, /H-two/, /H-three/]);
  await expect(sad.locator('li.item')).toHaveText([/S-one/, /S-two/]);

  await page.getByRole('button', { name: 'Sort by votes' }).click();

  // Highest-voted item leads each column; equal-vote items keep their prior relative order.
  await expect(happy.locator('li.item')).toHaveText([/H-three/, /H-one/, /H-two/]);
  await expect(sad.locator('li.item')).toHaveText([/S-two/, /S-one/]);
});

test('I3: a user can delete an existing item', async ({ context, board }) => {
  const page = await openBoard(context, board);
  const col = page.getByTestId('items-idea');
  await page.getByTestId('add-input-idea').fill('Will be deleted');
  await page.getByTestId('add-button-idea').click();

  await expect(col.getByText('Will be deleted', { exact: true })).toBeVisible();
  await col.getByRole('button', { name: 'Delete item' }).click();

  await expect(col.getByText('Will be deleted', { exact: true })).toHaveCount(0);
});
