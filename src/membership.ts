import type { Update } from "./layout";
import {
    centreOf,
    compareIds,
    contains,
    type Board,
    type Column,
    type Rect,
} from "./model";

export type MovedElement = {
    id: string;
    rect: Rect;
    frameId?: string;
    isCard: boolean;
};

function columnUnder(board: Board, centreX: number): Column | null {
    const distance = (column: Column) => {
        const left = column.rect.x;
        const right = column.rect.x + column.rect.width;
        return centreX < left
            ? left - centreX
            : centreX > right
              ? centreX - right
              : 0;
    };
    const [nearest] = [...board.columns].sort(
        (a, b) => distance(a) - distance(b) || compareIds(a.id, b.id)
    );
    return nearest ?? null;
}

export function membershipChanges(
    boards: readonly Board[],
    moved: readonly MovedElement[]
): Update[] {
    const kanbanFrames = new Set(
        boards.flatMap((board) => [board.id, ...board.columns.map((x) => x.id)])
    );
    const area = (rect: Rect) => rect.width * rect.height;
    const updates: Update[] = [];
    for (const element of moved) {
        if (!element.isCard) continue;
        const centre = centreOf(element.rect);
        const [board] = boards
            .filter((x) => contains(x.rect, centre))
            .sort(
                (a, b) => area(a.rect) - area(b.rect) || compareIds(a.id, b.id)
            );
        let target: string | null;
        if (board) {
            const column = columnUnder(board, centre[0]);
            if (!column) continue;
            target = column.id;
        } else if (element.frameId && kanbanFrames.has(element.frameId)) {
            target = null;
        } else {
            continue;
        }
        if ((element.frameId ?? null) === target) continue;
        updates.push({
            drawdyElementId: element.id,
            properties: { frameId: target },
        });
    }
    return updates;
}
