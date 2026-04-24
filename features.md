# Features

Each line below is a statement that must be true of the running app, proved by at least one end-to-end acceptance test (see `plans/testing-approach.md`).

## Access

A1: Users who open the same board URL and enter the same secret see and share one board's state.
A2: A user who enters a secret that does not match the one used by other currently-online users of the same URL is shown a clear error and no board content.
A3: A user who previously opened a board on a device with one secret cannot then open it on the same device with a different secret; they see a clear error without needing any other user to be online.

## Items

I1: A user can add new items to any of the happy, idea, sad, or action columns.
I2: A user can edit the text of an existing item.
I3: A user can delete an existing item.
I4: A user can upvote an existing item, and can remove their upvote.
I5: Each item shows its total vote count, visible to all users of the board.
I6: A user can click an item to mark it as currently being discussed, and clicking the same item again clears the marker.
I7: At most one item is marked as currently being discussed at a time; clicking another item while one is marked moves the marker to the newly-clicked item and clears it from the previous one.
I8: A user can click a Sort button at the top of the board to reorder every column's items by upvote count, highest first.
I9: When an item becomes the one currently being discussed, a 5-minute countdown timer starts on that item and is visible to all users on the board.
I10: When an item stops being the one currently being discussed (cleared, or the marker moves to another item), its countdown stops and is no longer shown.
I11: The countdown's remaining time is consistent across users to within a few seconds, including for users who join mid-discussion or reload the page.
I12: When the countdown reaches zero, it stays at zero and the item remains marked as being discussed; nothing changes until a user clicks to clear or move the discussion marker.
I13: When an item becomes the one currently being discussed, every user's view scrolls so that item is visible.
I14: Clicking an item that has already been discussed makes it the currently-discussed item again (with a fresh 5-minute countdown), instead of reverting it to a fresh, undiscussed state.

## Sync

S1: A user on the same board, using the same secret, sees other users' updates immediately without refreshing the page.
S2: Two users editing the same item at the same time end up with both sets of changes merged, not one overwriting the other.
S3: A user can see the number of users currently viewing the same board.

## Persistence

P1: After closing and reopening the browser, a previously-visited board is restored even if no other users are online.
P2: A user who loses network access can keep using the board; their changes sync to others once they reconnect.

## Backup

B1: A user can export a backup file of a board.
B2: A user can import a backup file on another device with the same secret and see the board restored.
B3: Importing a backup with the wrong secret fails with a clear error and leaves the current state unchanged.

## Retro lifecycle

R1: A user can end the current retro, archiving its items.
R2: After ending a retro, the board is empty and ready for new items.
R3: A user can view items from previous retros.
R4: When a user clicks End, a brief celebration animation plays for that user.

## Layout

L1: On portrait-orientation viewports (such as phones held upright), the happy/idea/sad columns are stacked vertically rather than shown side-by-side.
