import { test, expect, openBoard } from './fixtures';

// Visual-contract check (not tied to a feature ID): item action buttons and
// the column's add button render as single-glyph icons. Accessible names
// remain intact so screen readers and other tests still match by role.
test('icons: add/edit/delete buttons render as single-glyph icons', async ({
  context,
  board,
}) => {
  const page = await openBoard(context, board);
  const addBtn = page.getByTestId('add-button-happy');
  await expect(addBtn).toHaveText('+');
  await expect(addBtn).toHaveAccessibleName('Add item to Happy');

  await page.getByTestId('add-input-happy').fill('topic');
  await addBtn.click();

  const item = page.getByTestId('items-happy').locator('li.item').first();
  await expect(item.getByRole('button', { name: 'Edit item' })).toHaveText('✏️');
  await expect(item.getByRole('button', { name: 'Delete item' })).toHaveText('✕');
});
