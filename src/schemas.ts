import type {
    DrawdyElementSchema,
    DrawdyPreviewElementSchema,
    ModuleStyling,
} from "@drawdy/driver-protocol";
import { LAYOUT, newBoardRects, type BoardPlan } from "./layout";
import type { Rect } from "./model";

export const DEFAULT_COLUMN_TITLES = ["To do", "In progress", "Done"];

export const ADD_CARD_PREVIEW_PREFIX = "kanban-add-card:";
export const ADD_COLUMN_PREVIEW_PREFIX = "kanban-add-column:";

export function newBoardElements(
    origin: { x: number; y: number },
    generateId: () => string
): DrawdyElementSchema[] {
    const rects = newBoardRects(origin, DEFAULT_COLUMN_TITLES.length);
    const boardId = generateId();
    const board: DrawdyElementSchema = {
        type: "frame",
        drawdyElementId: boardId,
        name: "Kanban",
        position: [rects.board.x, rects.board.y],
        width: rects.board.width,
        height: rects.board.height,
        rotation: 0,
        meta: { kanban: { role: "board" } },
    };
    const columns = rects.columns.map((rect, i) =>
        newColumnElement(rect, boardId, DEFAULT_COLUMN_TITLES[i], generateId())
    );
    return [board, ...columns];
}

export function newColumnElement(
    rect: Rect,
    boardId: string,
    name: string,
    id: string
): DrawdyElementSchema {
    return {
        type: "frame",
        drawdyElementId: id,
        frameId: boardId,
        name,
        position: [rect.x, rect.y],
        width: rect.width,
        height: rect.height,
        rotation: 0,
        meta: { kanban: { role: "column" } },
    };
}

export function newCardElement(
    slot: Rect,
    columnId: string,
    id: string,
    fillColor: string | undefined
): DrawdyElementSchema {
    return {
        type: "shape",
        componentType: "sticky-note",
        drawdyElementId: id,
        frameId: columnId,
        x: slot.x,
        y: slot.y,
        width: slot.width,
        height: LAYOUT.newCardHeight,
        text: "",
        ...(fillColor ? { fillColor } : {}),
    };
}

export function previewElements(
    plans: readonly BoardPlan[],
    styling: ModuleStyling
): DrawdyPreviewElementSchema[] {
    const button = (
        id: string,
        rect: Rect,
        text: string
    ): DrawdyPreviewElementSchema => ({
        type: "shape",
        componentType: "rect",
        drawdyElementId: id,
        ...rect,
        strokeColor: styling.tokens["--dd-border-medium"],
        fillColor: styling.tokens["--dd-interaction-subtle"],
        textColor: styling.tokens["--dd-text-secondary"],
        strokeDash: "dashed",
        strokeWidth: 1,
        roughness: 0,
        cornerRadius: 8,
        text,
        fontSize: 14,
        textAlign: "center",
        textVerticalAlign: "middle",
    });
    return plans.flatMap((plan) => [
        ...plan.addCardSlots.map((slot) =>
            button(
                `${ADD_CARD_PREVIEW_PREFIX}${slot.columnId}`,
                slot.rect,
                "+ Add card"
            )
        ),
        button(
            `${ADD_COLUMN_PREVIEW_PREFIX}${plan.boardId}`,
            plan.addColumnSlot,
            "+"
        ),
    ]);
}
