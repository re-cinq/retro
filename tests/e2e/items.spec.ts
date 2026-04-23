import { test, expect, freshBoard, openBoard } from './fixtures';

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

test('I6, I14: clicking an item cycles it through discussion states', async ({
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
  // I14: a done item re-clicked goes straight back to active, not to none.
  await item.locator('.item-text').click();
  await expect(item).toHaveAttribute('data-discuss-state', 'active');
});

test('I14: reactivating a done item restarts its countdown and pushes the previously-active item to done', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  const t0 = new Date('2026-04-23T10:00:00Z');
  await context.clock.install({ time: t0 });
  await context.clock.pauseAt(t0);

  await page.getByTestId('add-input-happy').fill('First');
  await page.getByTestId('add-button-happy').click();
  await page.getByTestId('add-input-happy').fill('Second');
  await page.getByTestId('add-button-happy').click();
  const col = page.getByTestId('items-happy');
  const first = col.locator('li.item').filter({ hasText: 'First' });
  const second = col.locator('li.item').filter({ hasText: 'Second' });

  // First: none → active → done.
  await first.locator('.item-text').click();
  await first.locator('.item-text').click();
  await expect(first).toHaveAttribute('data-discuss-state', 'done');

  // Spend a minute of wall time, then start a discussion on Second to exercise
  // the "previously-active" path below.
  await context.clock.fastForward(60_000);
  await second.locator('.item-text').click();
  await expect(second.getByTestId('discussion-timer')).toHaveText('5:00');

  // Re-click First (done) — it should become active with a fresh timer, and
  // Second should roll forward to done.
  await first.locator('.item-text').click();
  await expect(first).toHaveAttribute('data-discuss-state', 'active');
  await expect(second).toHaveAttribute('data-discuss-state', 'done');
  await expect(first.getByTestId('discussion-timer')).toHaveText('5:00');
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

  await page.getByRole('button', { name: 'Sort', exact: true }).click();

  // Highest-voted item leads each column; equal-vote items keep their prior relative order.
  await expect(happy.locator('li.item')).toHaveText([/H-three/, /H-one/, /H-two/]);
  await expect(sad.locator('li.item')).toHaveText([/S-two/, /S-one/]);
});

test('I9: a 5-minute countdown appears when an item becomes the one being discussed', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  // Install and pause the clock after boot — the board's providers rely on
  // real timers during startup.
  const t0 = new Date('2026-04-23T10:00:00Z');
  await context.clock.install({ time: t0 });
  await context.clock.pauseAt(t0);
  await page.getByTestId('add-input-happy').fill('Topic');
  await page.getByTestId('add-button-happy').click();
  const col = page.getByTestId('items-happy');
  const item = col.locator('li.item').filter({ hasText: 'Topic' });

  await expect(item.getByTestId('discussion-timer')).toHaveCount(0);
  await item.locator('.item-text').click();
  await expect(item.getByTestId('discussion-timer')).toHaveText('5:00');
  await context.clock.fastForward(60_000);
  await expect(item.getByTestId('discussion-timer')).toHaveText('4:00');
});

test('I10: the countdown stops when the discussion marker is cleared or moved', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  const t0 = new Date('2026-04-23T10:00:00Z');
  await context.clock.install({ time: t0 });
  await context.clock.pauseAt(t0);
  await page.getByTestId('add-input-happy').fill('First');
  await page.getByTestId('add-button-happy').click();
  await page.getByTestId('add-input-happy').fill('Second');
  await page.getByTestId('add-button-happy').click();
  const col = page.getByTestId('items-happy');
  const first = col.locator('li.item').filter({ hasText: 'First' });
  const second = col.locator('li.item').filter({ hasText: 'Second' });

  // Marker moves from First to Second: timer follows, First no longer shows one.
  await first.locator('.item-text').click();
  await expect(first.getByTestId('discussion-timer')).toBeVisible();
  await second.locator('.item-text').click();
  await expect(first.getByTestId('discussion-timer')).toHaveCount(0);
  await expect(second.getByTestId('discussion-timer')).toBeVisible();

  // Cycling Second past active (to done) clears the timer entirely.
  await second.locator('.item-text').click();
  await expect(second).toHaveAttribute('data-discuss-state', 'done');
  await expect(second.getByTestId('discussion-timer')).toHaveCount(0);
});

test('I11: the countdown is consistent across users on the same board', async ({ browser }) => {
  const board = freshBoard();
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  const t0 = new Date('2026-04-23T10:00:00Z');

  try {
    const page1 = await openBoard(ctx1, board);
    const page2 = await openBoard(ctx2, board);
    await ctx1.clock.install({ time: t0 });
    await ctx2.clock.install({ time: t0 });
    await ctx1.clock.pauseAt(t0);
    await ctx2.clock.pauseAt(t0);

    await page1.getByTestId('add-input-happy').fill('Shared');
    await page1.getByTestId('add-button-happy').click();
    const col2 = page2.getByTestId('items-happy');
    await expect(col2.getByText('Shared', { exact: true })).toBeVisible({ timeout: 10_000 });

    const item1 = page1.getByTestId('items-happy').locator('li.item').filter({ hasText: 'Shared' });
    const item2 = col2.locator('li.item').filter({ hasText: 'Shared' });

    await item1.locator('.item-text').click();

    // Both pages compute the remainder locally from the shared start timestamp,
    // so they should agree to within a second even as the clocks tick forward.
    await expect(item2.getByTestId('discussion-timer')).toHaveText('5:00', { timeout: 10_000 });
    await expect(item1.getByTestId('discussion-timer')).toHaveText('5:00');

    await Promise.all([ctx1.clock.fastForward(90_000), ctx2.clock.fastForward(90_000)]);
    await expect(item1.getByTestId('discussion-timer')).toHaveText('3:30');
    await expect(item2.getByTestId('discussion-timer')).toHaveText('3:30');
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});

test('I12: the countdown parks at 0:00 and leaves the discussion marker in place', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  const t0 = new Date('2026-04-23T10:00:00Z');
  await context.clock.install({ time: t0 });
  await context.clock.pauseAt(t0);
  await page.getByTestId('add-input-happy').fill('Timeboxed');
  await page.getByTestId('add-button-happy').click();
  const item = page
    .getByTestId('items-happy')
    .locator('li.item')
    .filter({ hasText: 'Timeboxed' });

  await item.locator('.item-text').click();
  await expect(item.getByTestId('discussion-timer')).toHaveText('5:00');

  await context.clock.fastForward(6 * 60_000);
  await expect(item.getByTestId('discussion-timer')).toHaveText('0:00');
  await expect(item).toHaveAttribute('data-discuss-state', 'active');
});

test('I13: marking an item as being discussed scrolls every viewer to it', async ({
  browser,
}) => {
  const board = freshBoard();
  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 480 } });
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 480 } });

  try {
    const page1 = await openBoard(ctx1, board);
    const page2 = await openBoard(ctx2, board);

    // Add enough items that the last one is well below the fold in both viewers.
    for (let i = 0; i < 30; i++) {
      await page1.getByTestId('add-input-happy').fill(`topic-${i}`);
      await page1.getByTestId('add-button-happy').click();
    }
    const target = 'topic-29';
    const item1 = page1.getByTestId('items-happy').locator('li.item').filter({ hasText: target });
    const item2 = page2.getByTestId('items-happy').locator('li.item').filter({ hasText: target });
    await expect(item2).toHaveCount(1, { timeout: 10_000 });

    // Put both viewers at the very top so the target is off-screen.
    await page1.evaluate(() => window.scrollTo(0, 0));
    await page2.evaluate(() => window.scrollTo(0, 0));
    await expect(item1).not.toBeInViewport();
    await expect(item2).not.toBeInViewport();

    // Set the discussion marker via the CRDT directly rather than a click —
    // Playwright's click would auto-scroll page1 to the target before firing,
    // masking whether our own scroll-into-view ran.
    await page1.evaluate((text) => {
      const doc = (window as unknown as { __retroSession: { doc: any } }).__retroSession.doc;
      const items = doc.getMap('items');
      let found: string | null = null;
      items.forEach((v: any, k: string) => {
        if ((v.get('text') as any).toString() === text) found = k;
      });
      const meta = doc.getMap('meta');
      meta.set('currentlyDiscussedItemId', found);
      meta.set('discussionStartedAt', Date.now());
    }, target);

    await expect(item1).toBeInViewport();
    await expect(item2).toBeInViewport();
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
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
