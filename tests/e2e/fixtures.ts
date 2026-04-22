import { test as base, BrowserContext, Page, expect } from '@playwright/test';

export type FreshBoard = { slug: string; url: string; password: string };

export function freshBoard(): FreshBoard {
  const rand = Math.random().toString(36).slice(2, 10);
  const slug = `t-${rand}`;
  return {
    slug,
    url: `/b/${slug}`,
    password: `pw-${rand}`,
  };
}

// Open the board and wait until columns render. Use this when you expect a
// successful open.
export async function openBoard(
  context: BrowserContext,
  board: FreshBoard,
  password?: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(board.url);
  await page.getByLabel('Password').fill(password ?? board.password);
  await page.getByRole('button', { name: 'Open board' }).click();
  await expect(page.getByTestId('columns')).toBeVisible({ timeout: 15_000 });
  return page;
}

// Open the board and return the page immediately, without waiting for
// columns — for tests that expect the open to fail.
export async function tryOpenBoard(
  context: BrowserContext,
  board: FreshBoard,
  password: string,
): Promise<Page> {
  const page = await context.newPage();
  await page.goto(board.url);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Open board' }).click();
  return page;
}

export const test = base.extend<{ board: FreshBoard }>({
  board: async ({}, use) => {
    await use(freshBoard());
  },
});

export { expect } from '@playwright/test';
