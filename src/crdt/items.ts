import * as Y from 'yjs';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { Column, getItems, getMeta } from './doc';
import { currentRetroId, ensureCurrentRetroId } from './retros';

export type ItemView = {
  id: string;
  column: Column;
  order: string;
  text: string;
  createdAt: number;
  retroId: string;
  voteCount: number;
  votedByMe: boolean;
  isBeingDiscussed: boolean;
  hasBeenDiscussed: boolean;
  discussionStartedAt?: number;
};

// plain → being-discussed → has-been-discussed → plain. Only one item can be
// being-discussed at a time; if a plain item is clicked while another is being
// discussed, that other item rolls forward to has-been-discussed so the
// progress isn't lost.
export function cycleDiscuss(doc: Y.Doc, itemId: string): void {
  const items = getItems(doc);
  const item = items.get(itemId);
  if (!item) return;
  const meta = getMeta(doc);
  const current = meta.get('currentlyDiscussedItemId') as string | null | undefined;
  const hasBeen = (item.get('discussed') as boolean | undefined) ?? false;

  doc.transact(() => {
    if (current === itemId) {
      meta.set('currentlyDiscussedItemId', null);
      meta.set('discussionStartedAt', null);
      item.set('discussed', true);
    } else if (hasBeen) {
      item.set('discussed', false);
    } else {
      if (current) {
        const prev = items.get(current);
        if (prev) prev.set('discussed', true);
      }
      meta.set('currentlyDiscussedItemId', itemId);
      meta.set('discussionStartedAt', Date.now());
      item.set('discussed', false);
    }
  });
}

export const DISCUSSION_DURATION_MS = 5 * 60 * 1000;

export function addItem(doc: Y.Doc, { column, text }: { column: Column; text: string }): string {
  const items = getItems(doc);
  const itemId = crypto.randomUUID();

  const lastOrder = lastOrderInColumn(items, column);
  const order = generateKeyBetween(lastOrder, null);

  const item = new Y.Map<unknown>();
  doc.transact(() => {
    item.set('retroId', ensureCurrentRetroId(doc));
    item.set('column', column);
    item.set('order', order);
    item.set('text', new Y.Text(text));
    item.set('votes', new Y.Map<boolean>());
    item.set('createdAt', Date.now());
    items.set(itemId, item);
  });

  return itemId;
}

export function editItemText(doc: Y.Doc, itemId: string, text: string): void {
  const items = getItems(doc);
  const item = items.get(itemId);
  if (!item) return;
  const yText = item.get('text') as Y.Text | undefined;
  if (!yText) return;
  doc.transact(() => {
    if (yText.length > 0) yText.delete(0, yText.length);
    yText.insert(0, text);
  });
}

export function getItemYText(doc: Y.Doc, itemId: string): Y.Text | null {
  const item = getItems(doc).get(itemId);
  if (!item) return null;
  return (item.get('text') as Y.Text | undefined) ?? null;
}

// Smallest diff that turns `oldValue` into `newValue`, applied to a Y.Text.
// Handles single-char insertions, deletions, and block replacements from
// paste/fill. Each local keystroke produces one insert or delete op, which is
// what Yjs needs for intent-preserving concurrent merge.
export function applyStringDiffToYText(yText: Y.Text, newValue: string): void {
  const oldValue = yText.toString();
  if (oldValue === newValue) return;

  let start = 0;
  const minLen = Math.min(oldValue.length, newValue.length);
  while (start < minLen && oldValue[start] === newValue[start]) start++;

  let endOld = oldValue.length;
  let endNew = newValue.length;
  while (endOld > start && endNew > start && oldValue[endOld - 1] === newValue[endNew - 1]) {
    endOld--;
    endNew--;
  }

  const deleteLength = endOld - start;
  const insertText = newValue.slice(start, endNew);

  const doc = yText.doc;
  const run = () => {
    if (deleteLength > 0) yText.delete(start, deleteLength);
    if (insertText.length > 0) yText.insert(start, insertText);
  };
  if (doc) doc.transact(run);
  else run();
}

export function deleteItem(doc: Y.Doc, itemId: string): void {
  getItems(doc).delete(itemId);
}

// Rewrites `order` on every item in the current retro so columns are sorted by
// vote count descending. Ties fall back to existing order, keeping equal-vote
// items stable. Items from previous retros are untouched.
export function sortByVotes(doc: Y.Doc): void {
  const items = getItems(doc);
  const activeRetroId = currentRetroId(doc);
  const byColumn = new Map<
    Column,
    Array<{ item: Y.Map<unknown>; voteCount: number; order: string }>
  >();
  items.forEach((v) => {
    const retroId = v.get('retroId') as string | undefined;
    if (activeRetroId !== undefined && retroId !== activeRetroId) return;
    const column = v.get('column') as Column;
    const votes = v.get('votes') as Y.Map<boolean> | undefined;
    const order = v.get('order') as string;
    const arr = byColumn.get(column) ?? [];
    arr.push({ item: v, voteCount: votes ? votes.size : 0, order });
    byColumn.set(column, arr);
  });

  doc.transact(() => {
    byColumn.forEach((entries) => {
      entries.sort((a, b) => {
        if (a.voteCount !== b.voteCount) return b.voteCount - a.voteCount;
        return a.order < b.order ? -1 : 1;
      });
      const newOrders = generateNKeysBetween(null, null, entries.length);
      entries.forEach((entry, i) => {
        entry.item.set('order', newOrders[i]);
      });
    });
  });
}

export function toggleVote(doc: Y.Doc, itemId: string, userId: string): void {
  const item = getItems(doc).get(itemId);
  if (!item) return;
  const votes = item.get('votes') as Y.Map<boolean> | undefined;
  if (!votes) return;
  doc.transact(() => {
    if (votes.has(userId)) votes.delete(userId);
    else votes.set(userId, true);
  });
}

export function readAllItems(doc: Y.Doc, userId: string): ItemView[] {
  const items = getItems(doc);
  const meta = getMeta(doc);
  const discussingId = meta.get('currentlyDiscussedItemId') as string | null | undefined;
  const discussionStartedAt = meta.get('discussionStartedAt') as number | null | undefined;
  const out: ItemView[] = [];
  items.forEach((v, id) => {
    const text = v.get('text') as Y.Text | undefined;
    const votes = v.get('votes') as Y.Map<boolean> | undefined;
    const isBeingDiscussed = discussingId === id;
    out.push({
      id,
      column: v.get('column') as Column,
      order: v.get('order') as string,
      text: text ? text.toString() : '',
      createdAt: (v.get('createdAt') as number | undefined) ?? 0,
      retroId: (v.get('retroId') as string | undefined) ?? '',
      voteCount: votes ? votes.size : 0,
      votedByMe: votes ? votes.has(userId) : false,
      isBeingDiscussed,
      hasBeenDiscussed: !isBeingDiscussed && ((v.get('discussed') as boolean | undefined) ?? false),
      discussionStartedAt: isBeingDiscussed && typeof discussionStartedAt === 'number' ? discussionStartedAt : undefined,
    });
  });
  return out.sort(compareItems);
}

export function readItems(doc: Y.Doc, userId: string): ItemView[] {
  const items = getItems(doc);
  const meta = getMeta(doc);
  const discussingId = meta.get('currentlyDiscussedItemId') as string | null | undefined;
  const discussionStartedAt = meta.get('discussionStartedAt') as number | null | undefined;
  const activeRetroId = currentRetroId(doc);
  const out: ItemView[] = [];
  items.forEach((v, id) => {
    const retroId = v.get('retroId') as string | undefined;
    // If a currentRetroId is set, hide items from previous retros. If it's
    // not set yet (brand-new doc that hasn't materialized meta), show all.
    if (activeRetroId !== undefined && retroId !== activeRetroId) return;
    const text = v.get('text') as Y.Text | undefined;
    const votes = v.get('votes') as Y.Map<boolean> | undefined;
    const isBeingDiscussed = discussingId === id;
    out.push({
      id,
      column: v.get('column') as Column,
      order: v.get('order') as string,
      text: text ? text.toString() : '',
      createdAt: (v.get('createdAt') as number | undefined) ?? 0,
      retroId: (v.get('retroId') as string | undefined) ?? '',
      voteCount: votes ? votes.size : 0,
      votedByMe: votes ? votes.has(userId) : false,
      isBeingDiscussed,
      hasBeenDiscussed: !isBeingDiscussed && ((v.get('discussed') as boolean | undefined) ?? false),
      discussionStartedAt: isBeingDiscussed && typeof discussionStartedAt === 'number' ? discussionStartedAt : undefined,
    });
  });
  return out.sort(compareItems);
}

function compareItems(a: ItemView, b: ItemView): number {
  if (a.order !== b.order) return a.order < b.order ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

function lastOrderInColumn(items: Y.Map<Y.Map<unknown>>, column: Column): string | null {
  let last: string | null = null;
  items.forEach((v) => {
    if (v.get('column') !== column) return;
    const o = v.get('order') as string;
    if (last === null || o > last) last = o;
  });
  return last;
}
