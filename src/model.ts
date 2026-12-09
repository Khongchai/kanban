import type {
    SubscribeableKey,
    SubscribedDrawdyElement,
} from "@drawdy/driver-protocol";

export type Rect = { x: number; y: number; width: number; height: number };

export type CardFit = "fill-width" | "keep-aspect" | "natural";

export type Card = { id: string; rect: Rect; fit: CardFit; fillColor?: string };

export type Column = { id: string; rect: Rect; cards: Card[] };

export type Board = { id: string; rect: Rect; columns: Column[] };

export type KanbanRole = "board" | "column";

export const SCENE_PROPERTIES: SubscribeableKey[] = [
    "type",
    "componentType",
    "meta",
    "locked",
    "frameId",
    "x",
    "y",
    "width",
    "height",
    "points",
    "startBinding",
    "endBinding",
    "fillColor",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;

export function roleOf(element: SubscribedDrawdyElement): KanbanRole | null {
    const tag = element.meta?.kanban;
    if (!isRecord(tag)) return null;
    return tag.role === "board" || tag.role === "column" ? tag.role : null;
}

export function rectOf(element: SubscribedDrawdyElement): Rect | null {
    const { x, y, width, height } = element;
    const values = [x, y, width, height];
    if (!values.every((v) => typeof v === "number" && Number.isFinite(v))) {
        return null;
    }
    return { x: x!, y: y!, width: width!, height: height! };
}

export const centreOf = (rect: Rect): [number, number] => [
    rect.x + rect.width / 2,
    rect.y + rect.height / 2,
];

export const contains = (rect: Rect, [px, py]: [number, number]): boolean =>
    px >= rect.x &&
    px <= rect.x + rect.width &&
    py >= rect.y &&
    py <= rect.y + rect.height;

export const compareIds = (a: string, b: string): number =>
    a < b ? -1 : a > b ? 1 : 0;

export function cardFitOf(element: SubscribedDrawdyElement): CardFit | null {
    if (element.type === "frame") return null;
    if (element.startBinding || element.endBinding) return null;
    switch (element.type) {
        case "path": {
            if (
                element.componentType === "sticky-note" ||
                element.componentType === "rect"
            ) {
                return "fill-width";
            }
            const isConnector =
                !element.componentType && element.points?.length === 2;
            return isConnector ? null : "natural";
        }
        case "text":
            return "fill-width";
        case "image":
        case "iframe":
        case "component":
            return "keep-aspect";
        default:
            return "natural";
    }
}

export function readBoards(
    elements: readonly SubscribedDrawdyElement[]
): Board[] {
    const childrenOf = new Map<string, SubscribedDrawdyElement[]>();
    for (const element of elements) {
        if (!element.frameId) continue;
        const siblings = childrenOf.get(element.frameId) ?? [];
        siblings.push(element);
        childrenOf.set(element.frameId, siblings);
    }

    const boards: Board[] = [];
    for (const element of elements) {
        if (element.type !== "frame" || roleOf(element) !== "board") continue;
        const rect = rectOf(element);
        if (!rect) continue;
        const columns: Column[] = [];
        for (const child of childrenOf.get(element.id) ?? []) {
            const columnRect = child.type === "frame" ? rectOf(child) : null;
            if (!columnRect) continue;
            const cards: Card[] = [];
            for (const candidate of childrenOf.get(child.id) ?? []) {
                const fit = cardFitOf(candidate);
                const cardRect = rectOf(candidate);
                if (!fit || !cardRect) continue;
                cards.push({
                    id: candidate.id,
                    rect: cardRect,
                    fit,
                    fillColor: candidate.fillColor,
                });
            }
            columns.push({ id: child.id, rect: columnRect, cards });
        }
        boards.push({ id: element.id, rect, columns });
    }
    return boards;
}

export function boardIdByMember(boards: readonly Board[]): Map<string, string> {
    const owners = new Map<string, string>();
    for (const board of boards) {
        owners.set(board.id, board.id);
        for (const column of board.columns) {
            owners.set(column.id, board.id);
            for (const card of column.cards) owners.set(card.id, board.id);
        }
    }
    return owners;
}
