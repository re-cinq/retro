import { test, expect, openBoard } from './fixtures';

test('smoke: board route renders four column headers', async ({ context, board }) => {
  const page = await openBoard(context, board);
  await expect(page.getByRole('heading', { name: 'Happy' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Idea' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sad' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Action' })).toBeVisible();
  await expect(page.getByTestId('slug')).toHaveText(board.slug);
});
