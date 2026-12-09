import type { SubscribedDrawdyElement } from "@drawdy/driver-protocol";
import { newBoardRects } from "./layout";
import { membershipChanges, type MovedElement } from "./membership";
import { readBoards, type Board, type Rect } from "./model";

const BOARD_ORIGIN = { x: 0, y: 0 };
const CARD_SIZE_PX = 100;
const FAR_AWAY_PX = 5000;

function createTidyBoardWithEmptyColumns(): Board {
    const rects = newBoardRects(BOARD_ORIGIN, 3);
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

function createCardCentredAt(
    centre: [number, number],
    frameId?: string
): MovedElement {
    return {
        id: "card",
        rect: {
            x: centre[0] - CARD_SIZE_PX / 2,
            y: centre[1] - CARD_SIZE_PX / 2,
            width: CARD_SIZE_PX,
            height: CARD_SIZE_PX,
        },
        frameId,
        isCard: true,
    };
}

const centreOfRect = (rect: Rect): [number, number] => [
    rect.x + rect.width / 2,
    rect.y + rect.height / 2,
];

describe("membershipChanges", () => {
    test("A card dropped over a column joins that column", () => {
        const board = createTidyBoardWithEmptyColumns();

        const changes = membershipChanges(
            [board],
            [createCardCentredAt(centreOfRect(board.columns[1].rect))]
        );

        expect(changes).toEqual([
            { drawdyElementId: "card", properties: { frameId: "column-1" } },
        ]);
    });

    test("A card dropped in the gap between two columns joins the nearer one", () => {
        const board = createTidyBoardWithEmptyColumns();
        const [first] = board.columns;
        const justRightOfFirst = first.rect.x + first.rect.width + 2;

        const changes = membershipChanges(
            [board],
            [
                createCardCentredAt([
                    justRightOfFirst,
                    centreOfRect(first.rect)[1],
                ]),
            ]
        );

        expect(changes[0].properties.frameId).toBe("column-0");
    });

    test("A card dragged off the board leaves its column, and an element that never belonged to a board is left alone", () => {
        const board = createTidyBoardWithEmptyColumns();
        const outside: [number, number] = [FAR_AWAY_PX, FAR_AWAY_PX];

        expect(
            membershipChanges(
                [board],
                [createCardCentredAt(outside, "column-2")]
            )
        ).toEqual([{ drawdyElementId: "card", properties: { frameId: null } }]);
        expect(
            membershipChanges(
                [board],
                [createCardCentredAt(outside, "someone-elses-frame")]
            )
        ).toEqual([]);
    });

    test("A card dropped back into the column it came from, or a moved column frame, writes nothing", () => {
        const board = createTidyBoardWithEmptyColumns();
        const centre = centreOfRect(board.columns[0].rect);

        expect(
            membershipChanges(
                [board],
                [
                    createCardCentredAt(centre, "column-0"),
                    {
                        ...createCardCentredAt(centre),
                        id: "column-2",
                        isCard: false,
                    },
                ]
            )
        ).toEqual([]);
    });
});

describe("readBoards", () => {
    test("Frames tagged as a board hold their nested frames as columns and the columns' children as cards, but connectors are not cards", () => {
        const at = (x: number) => ({ x, y: 0, width: 10, height: 10 });
        const elements: SubscribedDrawdyElement[] = [
            {
                id: "board",
                type: "frame",
                meta: { kanban: { role: "board" } },
                ...at(0),
            },
            { id: "column", type: "frame", frameId: "board", ...at(0) },
            {
                id: "sticky",
                type: "path",
                componentType: "sticky-note",
                frameId: "column",
                ...at(0),
            },
            {
                id: "line",
                type: "path",
                frameId: "column",
                points: [
                    [0, 0],
                    [10, 10],
                ],
                ...at(0),
            },
            { id: "untagged-frame", type: "frame", ...at(100) },
        ];

        const [board] = readBoards(elements);

        expect(board.columns.map((x) => x.id)).toEqual(["column"]);
        expect(board.columns[0].cards.map((x) => [x.id, x.fit])).toEqual([
            ["sticky", "fill-width"],
        ]);
        expect(readBoards(elements)).toHaveLength(1);
    });
});
