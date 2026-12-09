import type { SubscribedDrawdyElement } from "@drawdy/driver-protocol";
import { kanbanFrameByChild, orphansOfRemovedFrames } from "./removal";

function createBoardWithTwoColumnsAndTwoCardsInFirst(): SubscribedDrawdyElement[] {
    return [
        {
            id: "board",
            type: "frame",
            meta: { kanban: { role: "board" } },
            x: 0,
            y: 0,
            width: 640,
            height: 600,
        },
        {
            id: "column-a",
            type: "frame",
            meta: { kanban: { role: "column" } },
            frameId: "board",
            x: 24,
            y: 64,
            width: 280,
            height: 480,
        },
        {
            id: "column-b",
            type: "frame",
            meta: { kanban: { role: "column" } },
            frameId: "board",
            x: 328,
            y: 64,
            width: 280,
            height: 480,
        },
        {
            id: "card-1",
            type: "path",
            componentType: "sticky-note",
            frameId: "column-a",
            x: 36,
            y: 76,
            width: 256,
            height: 120,
        },
        {
            id: "card-2",
            type: "path",
            componentType: "sticky-note",
            frameId: "column-a",
            x: 36,
            y: 208,
            width: 256,
            height: 120,
        },
    ];
}

function removeElementsAndClearTheirChildrensFrame(
    elements: SubscribedDrawdyElement[],
    removedIds: ReadonlySet<string>
): SubscribedDrawdyElement[] {
    return elements
        .filter((x) => !removedIds.has(x.id))
        .map((x) =>
            x.frameId && removedIds.has(x.frameId)
                ? { ...x, frameId: undefined }
                : x
        );
}

function updateElement(
    elements: SubscribedDrawdyElement[],
    id: string,
    changes: Pick<SubscribedDrawdyElement, "frameId" | "locked">
): SubscribedDrawdyElement[] {
    return elements.map((x) => (x.id === id ? { ...x, ...changes } : x));
}

describe("orphansOfRemovedFrames", () => {
    test("Removing a column lists the cards it held", () => {
        const before = createBoardWithTwoColumnsAndTwoCardsInFirst();
        const removed = new Set(["column-a"]);

        const orphans = orphansOfRemovedFrames(
            kanbanFrameByChild(before),
            removed,
            removeElementsAndClearTheirChildrensFrame(before, removed)
        );

        expect(orphans).toEqual(["card-1", "card-2"]);
    });

    test("Removing the board lists its columns and every card in them", () => {
        const before = createBoardWithTwoColumnsAndTwoCardsInFirst();
        const removed = new Set(["board"]);

        const orphans = orphansOfRemovedFrames(
            kanbanFrameByChild(before),
            removed,
            removeElementsAndClearTheirChildrensFrame(before, removed)
        );

        expect(orphans).toEqual(["card-1", "card-2", "column-a", "column-b"]);
    });

    test("A card moved to another column before the removal is not listed", () => {
        const before = createBoardWithTwoColumnsAndTwoCardsInFirst();
        const removed = new Set(["column-a"]);
        const after = updateElement(
            removeElementsAndClearTheirChildrensFrame(before, removed),
            "card-1",
            { frameId: "column-b" }
        );

        const orphans = orphansOfRemovedFrames(
            kanbanFrameByChild(before),
            removed,
            after
        );

        expect(orphans).toEqual(["card-2"]);
    });

    test("A locked card is not listed, as the editor's delete keeps locked elements", () => {
        const before = createBoardWithTwoColumnsAndTwoCardsInFirst();
        const removed = new Set(["column-a"]);
        const after = updateElement(
            removeElementsAndClearTheirChildrensFrame(before, removed),
            "card-1",
            { locked: true }
        );

        const orphans = orphansOfRemovedFrames(
            kanbanFrameByChild(before),
            removed,
            after
        );

        expect(orphans).toEqual(["card-2"]);
    });

    test("Cards deleted together with their column are not listed again", () => {
        const before = createBoardWithTwoColumnsAndTwoCardsInFirst();
        const removed = new Set(["column-a", "card-1"]);

        const orphans = orphansOfRemovedFrames(
            kanbanFrameByChild(before),
            removed,
            removeElementsAndClearTheirChildrensFrame(before, removed)
        );

        expect(orphans).toEqual(["card-2"]);
    });
});
