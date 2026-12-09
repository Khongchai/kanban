import { LAYOUT, newBoardRects, planBoard, type Update } from "./layout";
import type { Board, Card, Column, Rect } from "./model";

const BOARD_ORIGIN = { x: 1000, y: 500 };
const COLUMN_COUNT = 3;
const STICKY_HEIGHT_PX = 120;
const TALL_STICKY_HEIGHT_PX = 400;
const IMAGE_SIZE_PX = { width: 400, height: 200 };
const OFF_GRID_NUDGE_PX = 37;

function createTidyBoardWithEmptyColumns(): Board {
    const rects = newBoardRects(BOARD_ORIGIN, COLUMN_COUNT);
    return {
        id: "board",
        rect: rects.board,
        columns: rects.columns.map((rect, i) => ({
            id: `column-${i}`,
            rect,
            cards: [],
        })),
    };
}

function createStickyAt(id: string, x: number, y: number): Card {
    return {
        id,
        rect: { x, y, width: 200, height: STICKY_HEIGHT_PX },
        fit: "fill-width",
    };
}

function applyUpdatesToBoard(board: Board, updates: Update[]): Board {
    const byId = new Map(updates.map((x) => [x.drawdyElementId, x.properties]));
    const moved = (id: string, rect: Rect): Rect => {
        const p = byId.get(id);
        if (!p) return rect;
        return {
            x: p.transform?.x ?? rect.x,
            y: p.transform?.y ?? rect.y,
            width: p.width ?? rect.width,
            height: p.height ?? rect.height,
        };
    };
    return {
        id: board.id,
        rect: moved(board.id, board.rect),
        columns: board.columns.map((column): Column => ({
            id: column.id,
            rect: moved(column.id, column.rect),
            cards: column.cards.map((card) => ({
                ...card,
                rect: moved(card.id, card.rect),
            })),
        })),
    };
}

function putCardsInColumn(
    board: Board,
    columnIndex: number,
    cards: Card[]
): Board {
    return {
        ...board,
        columns: board.columns.map((column, i) =>
            i === columnIndex
                ? { ...column, cards: [...column.cards, ...cards] }
                : column
        ),
    };
}

function applyPlannedLayoutToBoard(board: Board): Board {
    return applyUpdatesToBoard(board, planBoard(board).updates);
}

const sortUpdatesById = (updates: Update[]) =>
    [...updates].sort((a, b) =>
        a.drawdyElementId < b.drawdyElementId ? -1 : 1
    );

const cardTopsIn = (board: Board, columnIndex: number) =>
    [...board.columns[columnIndex].cards]
        .sort((a, b) => a.rect.y - b.rect.y)
        .map((x) => x.id);

describe("planBoard", () => {
    test("A board the extension just created is already laid out, so planning it writes nothing", () => {
        expect(planBoard(createTidyBoardWithEmptyColumns()).updates).toEqual(
            []
        );
    });

    test("Laying out a messy board once leaves nothing for a second pass to write", () => {
        let board = createTidyBoardWithEmptyColumns();
        const column = board.columns[1].rect;
        board = putCardsInColumn(board, 1, [
            createStickyAt("a", column.x + OFF_GRID_NUDGE_PX, column.y + 300),
            createStickyAt("b", column.x - OFF_GRID_NUDGE_PX, column.y + 10),
            {
                id: "image",
                rect: { x: column.x, y: column.y + 900, ...IMAGE_SIZE_PX },
                fit: "keep-aspect",
            },
        ]);

        const laidOut = applyPlannedLayoutToBoard(board);

        expect(planBoard(laidOut).updates).toEqual([]);
    });

    test("Two clients that list the same board's elements in different orders write the same updates", () => {
        let board = createTidyBoardWithEmptyColumns();
        const column = board.columns[0].rect;
        board = putCardsInColumn(board, 0, [
            createStickyAt("a", column.x, column.y + 200),
            createStickyAt("b", column.x, column.y + 200),
            createStickyAt("c", column.x, column.y + 50),
        ]);
        const reordered: Board = {
            ...board,
            columns: [...board.columns]
                .reverse()
                .map((x) => ({ ...x, cards: [...x.cards].reverse() })),
        };

        expect(sortUpdatesById(planBoard(reordered).updates)).toEqual(
            sortUpdatesById(planBoard(board).updates)
        );
    });

    test("A card dropped between two cards slots in between them, and cards with the same height keep a stable order by id", () => {
        let board = createTidyBoardWithEmptyColumns();
        const column = board.columns[0].rect;
        board = applyPlannedLayoutToBoard(
            putCardsInColumn(board, 0, [
                createStickyAt("first", column.x, column.y),
                createStickyAt("second", column.x, column.y + 500),
            ])
        );
        const [first, second] = board.columns[0].cards.map((x) => x.rect);
        const betweenThemY = (first.y + second.y) / 2;

        board = applyPlannedLayoutToBoard(
            putCardsInColumn(board, 0, [
                createStickyAt("dropped", column.x, betweenThemY),
            ])
        );

        expect(cardTopsIn(board, 0)).toEqual(["first", "dropped", "second"]);
    });

    test("Cards stack from the column top with a fixed gap and stretch to the column's inner width", () => {
        let board = createTidyBoardWithEmptyColumns();
        const column = board.columns[2].rect;
        board = applyPlannedLayoutToBoard(
            putCardsInColumn(board, 2, [
                createStickyAt("a", column.x + 50, column.y + 300),
                createStickyAt("b", column.x + 50, column.y + 600),
            ])
        );

        const [a, b] = board.columns[2].cards.map((x) => x.rect);
        const innerWidth = LAYOUT.columnWidth - 2 * LAYOUT.columnPadding;
        expect(a).toEqual({
            x: column.x + LAYOUT.columnPadding,
            y: column.y + LAYOUT.columnPadding,
            width: innerWidth,
            height: STICKY_HEIGHT_PX,
        });
        expect(b.y).toBe(a.y + STICKY_HEIGHT_PX + LAYOUT.cardGap);
    });

    test("Every column grows to the tallest column's content, and the board grows around them", () => {
        let board = createTidyBoardWithEmptyColumns();
        const column = board.columns[0].rect;
        const tallCards = ["a", "b"].map((id, i) => ({
            ...createStickyAt(id, column.x, column.y + i * 10),
            rect: {
                x: column.x,
                y: column.y + i * 10,
                width: 200,
                height: TALL_STICKY_HEIGHT_PX,
            },
        }));

        board = applyPlannedLayoutToBoard(putCardsInColumn(board, 0, tallCards));

        const expectedColumnHeight =
            LAYOUT.columnPadding +
            2 * (TALL_STICKY_HEIGHT_PX + LAYOUT.cardGap) +
            LAYOUT.addCardHeight +
            LAYOUT.columnPadding;
        expect(board.columns.map((x) => x.rect.height)).toEqual([
            expectedColumnHeight,
            expectedColumnHeight,
            expectedColumnHeight,
        ]);
        expect(board.rect.height).toBe(
            LAYOUT.boardTop + expectedColumnHeight + LAYOUT.boardPadding
        );
    });

    test("A column dragged past its neighbour swaps places with it, and its cards move with it", () => {
        let board = createTidyBoardWithEmptyColumns();
        board = applyPlannedLayoutToBoard(
            putCardsInColumn(board, 0, [
                createStickyAt(
                    "card",
                    board.columns[0].rect.x,
                    board.columns[0].rect.y
                ),
            ])
        );
        const [first, second] = board.columns;
        const draggedPastSecond: Board = {
            ...board,
            columns: board.columns.map((column) =>
                column.id === first.id
                    ? {
                          ...column,
                          rect: { ...column.rect, x: second.rect.x + 50 },
                      }
                    : column
            ),
        };

        const laidOut = applyPlannedLayoutToBoard(draggedPastSecond);

        const xOf = (id: string) =>
            laidOut.columns.find((x) => x.id === id)!.rect.x;
        expect(xOf(second.id)).toBe(first.rect.x);
        expect(xOf(first.id)).toBe(second.rect.x);
        expect(
            laidOut.columns.find((x) => x.id === first.id)!.cards[0].rect.x
        ).toBe(second.rect.x + LAYOUT.columnPadding);
    });

    test("An image card keeps its aspect ratio when it is fitted to the column width", () => {
        let board = createTidyBoardWithEmptyColumns();
        const column = board.columns[0].rect;
        board = applyPlannedLayoutToBoard(
            putCardsInColumn(board, 0, [
                {
                    id: "image",
                    rect: { x: column.x, y: column.y, ...IMAGE_SIZE_PX },
                    fit: "keep-aspect",
                },
            ])
        );

        const { width, height } = board.columns[0].cards[0].rect;
        expect(width / height).toBeCloseTo(
            IMAGE_SIZE_PX.width / IMAGE_SIZE_PX.height
        );
    });

    test("The add-card slot sits where the next card will go, below the last card", () => {
        let board = createTidyBoardWithEmptyColumns();
        const column = board.columns[0].rect;
        board = applyPlannedLayoutToBoard(
            putCardsInColumn(board, 0, [
                createStickyAt("a", column.x, column.y),
            ])
        );

        const [slot] = planBoard(board).addCardSlots;
        const card = board.columns[0].cards[0].rect;
        expect(slot.rect.y).toBe(card.y + card.height + LAYOUT.cardGap);
    });
});
