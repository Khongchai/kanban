# Kanban

A board is a frame tagged `meta.kanban.role = "board"`. Its columns are the frames nested in it, and a card is any element whose `frameId` is a column. The editor already handles frame membership, so dragging a card into a column, moving a column with its cards, and moving the whole board all work for everyone on the board, with or without the extension installed.

The extension adds snapping:

- Cards stack from the top of their column with a fixed gap, ordered by where they sit vertically. Stickies, rectangles and text stretch to the column width; images and iframes keep their aspect ratio.
- A card dropped between columns joins the nearer column. A card dropped off the board leaves it.
- Columns are packed left to right in the order of their horizontal position, so dragging a column past another reorders them.
- All columns share the height of the tallest, and the board frame grows to fit.
- Deleting a column deletes the cards in it, and deleting the board deletes its columns and cards. The editor on its own keeps a deleted frame's children, so the extension removes them. Locked cards and cards moved to another column stay.
- `+ Add card` under each column and `+` beside the board are preview elements: they are drawn only on your screen and never saved.

## Why two people with the extension don't fight

1. Only your own gestures cause writes: a drop, a pointer release, committing a text edit, deleting, or clicking the extension's buttons. A column removal counts as yours only when the column was in your selection. Changes that arrive from other people only redraw your preview buttons.
2. The layout is a pure function of what is on the board (frames, `frameId`, positions, sizes). Ties are broken by element id, so two clients that see the same board compute the same positions.
3. Only differences are written. Laying out a board that is already tidy writes nothing.

Nothing is kept per client: no ranks, timestamps or owners in `meta`. So there is nothing that two clients could disagree about.

## Run

```sh
npm install
npm run dev
```

Open a local board, press ⌘K, run **Add extension dev server** and enter `http://localhost:5173`.

`npm test` runs the layout, membership and removal tests. `npm run build` writes `dist/khongchai-kanban.drawdyx`.
