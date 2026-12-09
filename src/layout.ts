import type { UpdateableProperties } from "@drawdy/driver-protocol";
import {
    centreOf,
    compareIds,
    type Board,
    type Card,
    type Rect,
} from "./model";

export const LAYOUT = {
    boardPadding: 24,
    boardTop: 64,
    columnGap: 24,
    columnWidth: 280,
    minColumnWidth: 160,
    columnPadding: 12,
    cardGap: 12,
    newCardHeight: 120,
    addCardHeight: 36,
    addColumnSize: 40,
    addColumnGap: 16,
    minColumnHeight: 480,
} as const;

const SAME_POSITION_TOLERANCE_PX = 0.5;

export type Update = {
    drawdyElementId: string;
    properties: UpdateableProperties;
};

export type BoardPlan = {
    boardId: string;
    updates: Update[];
    addCardSlots: { columnId: string; rect: Rect }[];
    addColumnSlot: Rect;
    nextColumnRect: Rect;
};

const byCentre =
    (axis: 0 | 1) =>
    <T extends { id: string; rect: Rect }>(a: T, b: T): number =>
        centreOf(a.rect)[axis] - centreOf(b.rect)[axis] ||
        compareIds(a.id, b.id);

function cardSize(card: Card, innerWidth: number) {
    switch (card.fit) {
        case "fill-width":
            return { width: innerWidth, height: card.rect.height };
        case "keep-aspect":
            return {
                width: innerWidth,
                height: (card.rect.height * innerWidth) / card.rect.width,
            };
        case "natural":
            return { width: card.rect.width, height: card.rect.height };
    }
}

export function planBoard(board: Board): BoardPlan {
    const updates: Update[] = [];
    const differs = (a: number, b: number) =>
        Math.abs(a - b) > SAME_POSITION_TOLERANCE_PX;
    const place = (
        id: string,
        current: Rect,
        target: Rect,
        resize: "none" | "width" | "both"
    ) => {
        const properties: UpdateableProperties = {};
        if (differs(current.x, target.x) || differs(current.y, target.y)) {
            properties.transform = { x: target.x, y: target.y };
        }
        if (resize !== "none" && differs(current.width, target.width)) {
            properties.width = target.width;
        }
        if (resize === "both" && differs(current.height, target.height)) {
            properties.height = target.height;
        }
        if (Object.keys(properties).length > 0) {
            updates.push({ drawdyElementId: id, properties });
        }
    };

    const top = board.rect.y + LAYOUT.boardTop;
    const columns = [...board.columns].sort(byCentre(0));
    const placedColumns: {
        id: string;
        current: Rect;
        x: number;
        width: number;
    }[] = [];
    const addCardSlots: BoardPlan["addCardSlots"] = [];
    let x = board.rect.x + LAYOUT.boardPadding;
    let columnHeight: number = LAYOUT.minColumnHeight;

    for (const column of columns) {
        const width = Math.max(LAYOUT.minColumnWidth, column.rect.width);
        const innerWidth = width - 2 * LAYOUT.columnPadding;
        const innerX = x + LAYOUT.columnPadding;
        let y = top + LAYOUT.columnPadding;
        for (const card of [...column.cards].sort(byCentre(1))) {
            const size = cardSize(card, innerWidth);
            const target = {
                x: innerX + (innerWidth - size.width) / 2,
                y,
                ...size,
            };
            place(
                card.id,
                card.rect,
                target,
                card.fit === "fill-width"
                    ? "width"
                    : card.fit === "keep-aspect"
                      ? "both"
                      : "none"
            );
            y += size.height + LAYOUT.cardGap;
        }
        addCardSlots.push({
            columnId: column.id,
            rect: {
                x: innerX,
                y,
                width: innerWidth,
                height: LAYOUT.addCardHeight,
            },
        });
        columnHeight = Math.max(
            columnHeight,
            y - top + LAYOUT.addCardHeight + LAYOUT.columnPadding
        );
        placedColumns.push({ id: column.id, current: column.rect, x, width });
        x += width + LAYOUT.columnGap;
    }

    for (const column of placedColumns) {
        place(
            column.id,
            column.current,
            { x: column.x, y: top, width: column.width, height: columnHeight },
            "both"
        );
    }

    const rowRight = columns.length > 0 ? x - LAYOUT.columnGap : x;
    const boardTarget = {
        x: board.rect.x,
        y: board.rect.y,
        width: rowRight + LAYOUT.boardPadding - board.rect.x,
        height: LAYOUT.boardTop + columnHeight + LAYOUT.boardPadding,
    };
    place(board.id, board.rect, boardTarget, "both");

    return {
        boardId: board.id,
        updates,
        addCardSlots,
        addColumnSlot: {
            x: boardTarget.x + boardTarget.width + LAYOUT.addColumnGap,
            y: top,
            width: LAYOUT.addColumnSize,
            height: LAYOUT.addColumnSize,
        },
        nextColumnRect: {
            x: columns.length > 0 ? x : board.rect.x + LAYOUT.boardPadding,
            y: top,
            width: LAYOUT.columnWidth,
            height: columnHeight,
        },
    };
}

export function newBoardRects(
    origin: { x: number; y: number },
    columnCount: number
): { board: Rect; columns: Rect[] } {
    const top = origin.y + LAYOUT.boardTop;
    const columns = Array.from({ length: columnCount }, (_, i) => ({
        x:
            origin.x +
            LAYOUT.boardPadding +
            i * (LAYOUT.columnWidth + LAYOUT.columnGap),
        y: top,
        width: LAYOUT.columnWidth,
        height: LAYOUT.minColumnHeight,
    }));
    const rowWidth =
        columnCount * LAYOUT.columnWidth + (columnCount - 1) * LAYOUT.columnGap;
    return {
        board: {
            x: origin.x,
            y: origin.y,
            width: rowWidth + 2 * LAYOUT.boardPadding,
            height:
                LAYOUT.boardTop + LAYOUT.minColumnHeight + LAYOUT.boardPadding,
        },
        columns,
    };
}
