import type {
    DriverCommandIssuer,
    DriverModule,
    DrawdyElementSchema,
    ModuleStyling,
    SubscribedDrawdyElement,
} from "@drawdy/driver-protocol";
import { newBoardRects, planBoard, type Update } from "./layout";
import { membershipChanges, type MovedElement } from "./membership";
import { kanbanFrameByChild, orphansOfRemovedFrames } from "./removal";
import {
    boardIdByMember,
    cardFitOf,
    centreOf,
    readBoards,
    rectOf,
    SCENE_PROPERTIES,
    type Board,
} from "./model";
import {
    ADD_CARD_PREVIEW_PREFIX,
    ADD_COLUMN_PREVIEW_PREFIX,
    newBoardElements,
    newCardElement,
    newColumnElement,
    previewElements,
} from "./schemas";

const ACTION_BUTTON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="5.5" fill="#2563eb"/><rect x="4" y="4.5" width="4.6" height="15" rx="1.2" fill="#ffffff" fill-opacity="0.22"/><rect x="9.7" y="4.5" width="4.6" height="15" rx="1.2" fill="#ffffff" fill-opacity="0.22"/><rect x="15.4" y="4.5" width="4.6" height="15" rx="1.2" fill="#ffffff" fill-opacity="0.22"/><rect x="4.7" y="5.4" width="3.2" height="3.1" rx="0.7" fill="#ffffff"/><rect x="4.7" y="9.3" width="3.2" height="3.1" rx="0.7" fill="#ffffff"/><rect x="4.7" y="13.2" width="3.2" height="3.1" rx="0.7" fill="#ffffff"/><rect x="10.4" y="5.4" width="3.2" height="3.1" rx="0.7" fill="#fde68a"/><rect x="10.4" y="9.3" width="3.2" height="3.1" rx="0.7" fill="#fde68a"/><rect x="16.1" y="5.4" width="3.2" height="3.1" rx="0.7" fill="#bbf7d0"/></svg>`;

const GESTURE_SETTLE_MS = 80;
const PREVIEW_REFRESH_DEBOUNCE_MS = 250;
const MAX_LAYOUT_PASSES = 3;
const RECENT_SELECTION_MS = 1000;

function unwrap<V>(response: {
    res: { error?: { type: string; message?: string }; value?: V };
}): V {
    const { error, value } = response.res;
    if (error) {
        throw new Error(
            `${error.type}${error.message ? `: ${error.message}` : ""}`
        );
    }
    return value as V;
}

async function attempt(label: string, run: () => Promise<unknown>) {
    try {
        await run();
    } catch (err) {
        console.warn(
            `[kanban] ${label} failed: ${err instanceof Error ? err.message : String(err)}`
        );
    }
}

class KanbanDriver {
    private _requestId = 0;
    private _selection: string[] = [];
    private _lastNonEmptySelection: string[] = [];
    private _selectionChangedAt = 0;
    private _selectionAtPointerDown: string[] = [];
    private _touched = new Set<string>();
    private _dragged = new Set<string>();
    private _boardOfMember = new Map<string, string>();
    private _kanbanFrameByChild = new Map<string, string>();
    private _previewBatchId: string | null = null;
    private _previewElementIds: string[] = [];
    private _queue: Promise<void> = Promise.resolve();
    private _gestureTimer: ReturnType<typeof setTimeout> | undefined;
    private _previewTimer: ReturnType<typeof setTimeout> | undefined;

    public constructor(
        private readonly _driverId: string,
        private readonly _issue: DriverCommandIssuer,
        private readonly _generateId: () => string,
        private _styling: ModuleStyling
    ) {}

    private get _actionButtonId() {
        return `${this._driverId}:new-board`;
    }

    private get _menuIds() {
        return {
            root: `${this._driverId}:menu`,
            newBoard: `${this._driverId}:menu:new-board`,
            addColumn: `${this._driverId}:menu:add-column`,
            tidy: `${this._driverId}:menu:tidy`,
        };
    }

    private _stamp() {
        return {
            driverId: this._driverId,
            requestId: String(this._requestId++),
        };
    }

    public async activate(): Promise<void> {
        await attempt("action button", async () => {
            unwrap(
                await this._issue({
                    type: "command:dom:create-action-button",
                    ...this._stamp(),
                    req: {
                        domElementId: this._actionButtonId,
                        svg: ACTION_BUTTON_SVG,
                    },
                })
            );
            unwrap(
                await this._issue({
                    type: "subscription:dom:element-clicked",
                    ...this._stamp(),
                    req: { domElementId: this._actionButtonId },
                })
            );
            unwrap(
                await this._issue({
                    type: "subscription:dom:theme-changed",
                    ...this._stamp(),
                })
            );
            unwrap(
                await this._issue({
                    type: "subscription:keyboard:control-keys",
                    ...this._stamp(),
                })
            );
        });

        await attempt("context menu", async () => {
            const menu = this._menuIds;
            for (const menuId of [menu.newBoard, menu.addColumn, menu.tidy]) {
                unwrap(
                    await this._issue({
                        type: "subscription:context-menu:clicked",
                        ...this._stamp(),
                        req: { menuId },
                    })
                );
            }
            unwrap(
                await this._issue({
                    type: "command:context-menu:add",
                    ...this._stamp(),
                    req: {
                        menuId: menu.root,
                        menuTitle: "Kanban",
                        children: [
                            {
                                menuId: menu.newBoard,
                                menuTitle: "New board here",
                            },
                            { menuId: menu.addColumn, menuTitle: "Add column" },
                            { menuId: menu.tidy, menuTitle: "Tidy board" },
                        ],
                    },
                })
            );
        });

        await attempt("scene subscriptions", async () => {
            for (const type of [
                "subscription:scene:elements-added",
                "subscription:scene:elements-removed",
                "subscription:scene:elements-updated",
            ] as const) {
                unwrap(
                    await this._issue({
                        type,
                        ...this._stamp(),
                        req: { properties: [] },
                    })
                );
            }
            for (const type of [
                "subscription:scene:pointer",
                "subscription:scene:click",
            ] as const) {
                unwrap(await this._issue({ type, ...this._stamp(), req: {} }));
            }
            for (const type of [
                "subscription:scene:drawdy-element-selection",
                "subscription:scene:drawdy-elements-dragged",
                "subscription:scene:text-edit",
            ] as const) {
                unwrap(await this._issue({ type, ...this._stamp() }));
            }
        });

        this._schedulePreviewRefresh();
    }

    public async onEvent(
        e: Parameters<DriverModule["onEvent"]>[0]
    ): Promise<void> {
        switch (e.type) {
            case "subscription:dom:element-clicked":
                if (e.body.domElementId === this._actionButtonId) {
                    this._enqueue("new board", () =>
                        this._createBoardAtViewportCentre()
                    );
                }
                return;
            case "subscription:dom:theme-changed":
                this._styling = e.body.styling;
                this._schedulePreviewRefresh();
                return;
            case "subscription:context-menu:clicked":
                this._onMenuClicked(e.body.menuId);
                return;
            case "subscription:scene:drawdy-element-selection":
                if (this._selection.length > 0) {
                    this._lastNonEmptySelection = this._selection;
                }
                this._selection = e.body.drawdyElementIds;
                this._selectionChangedAt = Date.now();
                return;
            case "subscription:scene:pointer":
                if (e.body.type === "down") {
                    this._selectionAtPointerDown = [...this._selection];
                } else if (e.body.type === "up") {
                    this._touch(this._selectionAtPointerDown);
                    this._scheduleGestureSettle();
                }
                return;
            case "subscription:scene:drawdy-elements-dragged":
                if (e.body.type === "dragEnd") {
                    this._scheduleGestureSettle();
                } else {
                    for (const id of e.body.drawdyElementIds)
                        this._dragged.add(id);
                }
                return;
            case "subscription:scene:text-edit":
                if (e.body.type === "commit") this._scheduleGestureSettle();
                return;
            case "subscription:keyboard:control-keys":
                if (e.body.key === "delete" || e.body.key === "backspace") {
                    this._touch(this._selection);
                    this._touch(this._lastNonEmptySelection);
                    this._scheduleGestureSettle();
                }
                return;
            case "subscription:scene:click":
                this._onSceneClicked(e.body.drawdyElementIds);
                return;
            case "subscription:scene:elements-removed":
                this._onElementsRemoved(e.body.drawdyElements.map((x) => x.id));
                this._schedulePreviewRefresh();
                return;
            case "subscription:scene:elements-added":
            case "subscription:scene:elements-updated":
                this._schedulePreviewRefresh();
                return;
            default:
                return;
        }
    }

    private _onElementsRemoved(ids: readonly string[]) {
        const selected = new Set(this._selection);
        if (Date.now() - this._selectionChangedAt < RECENT_SELECTION_MS) {
            for (const id of this._lastNonEmptySelection) selected.add(id);
        }
        const removedHere = new Set(ids.filter((id) => selected.has(id)));
        if (removedHere.size === 0) return;
        const frameByChild = new Map(this._kanbanFrameByChild);
        const boards = new Set<string>();
        for (const id of removedHere) {
            const board = this._boardOfMember.get(id);
            if (board && !removedHere.has(board)) boards.add(board);
        }
        this._enqueue("remove column contents", async () => {
            const orphans = orphansOfRemovedFrames(
                frameByChild,
                removedHere,
                await this._readScene()
            );
            if (orphans.length > 0) {
                unwrap(
                    await this._issue({
                        type: "command:scene:remove-drawdy-elements",
                        ...this._stamp(),
                        req: { drawdyElementIds: orphans },
                    })
                );
            }
            await this._layout(boards);
        });
    }

    private _touch(ids: readonly string[]) {
        for (const id of ids) this._touched.add(id);
    }

    private _enqueue(label: string, task: () => Promise<void>) {
        this._queue = this._queue.then(() => attempt(label, task));
    }

    private _scheduleGestureSettle() {
        clearTimeout(this._gestureTimer);
        this._gestureTimer = setTimeout(
            () => this._enqueue("snap", () => this._settleGesture()),
            GESTURE_SETTLE_MS
        );
    }

    private _schedulePreviewRefresh() {
        clearTimeout(this._previewTimer);
        this._previewTimer = setTimeout(
            () => this._enqueue("previews", () => this._refreshPreviews()),
            PREVIEW_REFRESH_DEBOUNCE_MS
        );
    }

    private _onMenuClicked(menuId: string) {
        const menu = this._menuIds;
        if (menuId === menu.newBoard) {
            this._enqueue("new board", () =>
                this._createBoardAtViewportCentre()
            );
            return;
        }
        if (menuId === menu.addColumn) {
            this._enqueue("add column", async () => {
                const [boardId] = await this._boardsOfSelection();
                if (boardId) await this._addColumn(boardId);
            });
            return;
        }
        if (menuId === menu.tidy) {
            this._enqueue("tidy", async () => {
                const selected = await this._boardsOfSelection();
                const boards =
                    selected.length > 0
                        ? selected
                        : readBoards(await this._readScene()).map((x) => x.id);
                await this._layout(new Set(boards));
            });
        }
    }

    private _onSceneClicked(ids: readonly string[]) {
        for (const id of ids) {
            if (id.startsWith(ADD_CARD_PREVIEW_PREFIX)) {
                const columnId = id.slice(ADD_CARD_PREVIEW_PREFIX.length);
                this._enqueue("add card", () => this._addCard(columnId));
                return;
            }
            if (id.startsWith(ADD_COLUMN_PREVIEW_PREFIX)) {
                const boardId = id.slice(ADD_COLUMN_PREVIEW_PREFIX.length);
                this._enqueue("add column", () => this._addColumn(boardId));
                return;
            }
        }
    }

    private async _readScene(): Promise<SubscribedDrawdyElement[]> {
        const { drawdyElements } = unwrap(
            await this._issue({
                type: "command:scene:get-drawdy-elements",
                ...this._stamp(),
                req: { properties: SCENE_PROPERTIES },
            })
        );
        return drawdyElements;
    }

    private async _update(updates: Update[]) {
        if (updates.length === 0) return;
        unwrap(
            await this._issue({
                type: "command:scene:update-drawdy-elements",
                ...this._stamp(),
                req: { updates },
            })
        );
    }

    private async _add(elements: DrawdyElementSchema[]) {
        unwrap(
            await this._issue({
                type: "command:scene:add-drawdy-elements",
                ...this._stamp(),
                req: { elements },
            })
        );
    }

    private async _boardsOfSelection(): Promise<string[]> {
        const owners = boardIdByMember(readBoards(await this._readScene()));
        const boards = new Set<string>();
        for (const id of this._selection) {
            const board = owners.get(id);
            if (board) boards.add(board);
        }
        return [...boards];
    }

    private async _settleGesture() {
        const dragged = new Set(this._dragged);
        const touched = new Set([
            ...this._touched,
            ...this._selection,
            ...dragged,
        ]);
        this._dragged.clear();
        this._touched.clear();

        let elements = await this._readScene();
        const moved: MovedElement[] = elements.flatMap((element) => {
            const rect = dragged.has(element.id) ? rectOf(element) : null;
            if (!rect) return [];
            return [
                {
                    id: element.id,
                    rect,
                    frameId: element.frameId,
                    isCard: cardFitOf(element) !== null,
                },
            ];
        });
        const joins = membershipChanges(readBoards(elements), moved);
        if (joins.length > 0) {
            await this._update(joins);
            elements = await this._readScene();
        }

        const ownersNow = boardIdByMember(readBoards(elements));
        const affected = new Set<string>();
        for (const id of touched) {
            for (const owners of [this._boardOfMember, ownersNow]) {
                const board = owners.get(id);
                if (board) affected.add(board);
            }
        }
        if (affected.size === 0) return;
        await this._layout(affected, elements);
    }

    private async _layout(
        boardIds: ReadonlySet<string>,
        current?: SubscribedDrawdyElement[]
    ) {
        let elements = current ?? (await this._readScene());
        for (let pass = 0; pass < MAX_LAYOUT_PASSES; pass++) {
            const updates = readBoards(elements)
                .filter((x) => boardIds.has(x.id))
                .flatMap((x) => planBoard(x).updates);
            if (updates.length === 0) break;
            await this._update(updates);
            elements = await this._readScene();
        }
        await this._refreshPreviews(elements);
    }

    private async _refreshPreviews(current?: SubscribedDrawdyElement[]) {
        const elements = current ?? (await this._readScene());
        const boards = readBoards(elements);
        this._boardOfMember = boardIdByMember(boards);
        this._kanbanFrameByChild = kanbanFrameByChild(elements);
        const schemas = previewElements(boards.map(planBoard), this._styling);
        const ids = schemas.map((x) => x.drawdyElementId);
        const sameIds =
            this._previewBatchId !== null &&
            ids.length === this._previewElementIds.length &&
            ids.every((id, i) => id === this._previewElementIds[i]);
        if (sameIds) {
            unwrap(
                await this._issue({
                    type: "command:scene:update-drawdy-preview-elements",
                    ...this._stamp(),
                    req: { elements: schemas },
                })
            );
            return;
        }
        if (this._previewBatchId) {
            unwrap(
                await this._issue({
                    type: "command:scene:delete-drawdy-preview-elements",
                    ...this._stamp(),
                    req: { previewIds: [this._previewBatchId] },
                })
            );
            this._previewBatchId = null;
            this._previewElementIds = [];
        }
        if (schemas.length === 0) return;
        const { previewId } = unwrap(
            await this._issue({
                type: "command:scene:create-drawdy-preview-elements",
                ...this._stamp(),
                req: { elements: schemas, hitTestable: true },
            })
        );
        this._previewBatchId = previewId;
        this._previewElementIds = ids;
    }

    private async _createBoardAtViewportCentre() {
        const { rect } = unwrap(
            await this._issue({
                type: "command:camera:get-viewport-rect",
                ...this._stamp(),
            })
        );
        const size = newBoardRects({ x: 0, y: 0 }, 3).board;
        const [cx, cy] = centreOf(rect);
        const elements = newBoardElements(
            {
                x: Math.round(cx - size.width / 2),
                y: Math.round(cy - size.height / 2),
            },
            this._generateId
        );
        await this._add(elements);
        await this._refreshPreviews();
    }

    private async _findTidiedBoard(predicate: (board: Board) => boolean) {
        const board = readBoards(await this._readScene()).find(predicate);
        if (!board) return null;
        await this._layout(new Set([board.id]));
        return (
            readBoards(await this._readScene()).find(
                (x) => x.id === board.id
            ) ?? null
        );
    }

    private async _addCard(columnId: string) {
        const board = await this._findTidiedBoard((b) =>
            b.columns.some((c) => c.id === columnId)
        );
        if (!board) return;
        const column = board.columns.find((x) => x.id === columnId)!;
        const slot = planBoard(board).addCardSlots.find(
            (x) => x.columnId === columnId
        )!;
        const lowest = [...column.cards].sort(
            (a, b) => centreOf(b.rect)[1] - centreOf(a.rect)[1]
        )[0];
        const paper =
            lowest?.fillColor && /^#[0-9a-f]{6}$/i.test(lowest.fillColor)
                ? lowest.fillColor
                : undefined;
        const id = this._generateId();
        await this._add([newCardElement(slot.rect, columnId, id, paper)]);
        await this._layout(new Set([board.id]));
        await this._issue({
            type: "command:scene:set-selection",
            ...this._stamp(),
            req: { drawdyElementIds: [id] },
        });
        await this._issue({
            type: "command:scene:begin-text-edit",
            ...this._stamp(),
            req: { drawdyElementId: id },
        });
    }

    private async _addColumn(boardId: string) {
        const board = await this._findTidiedBoard((b) => b.id === boardId);
        if (!board) return;
        const { nextColumnRect } = planBoard(board);
        await this._add([
            newColumnElement(
                nextColumnRect,
                board.id,
                "New column",
                this._generateId()
            ),
        ]);
        await this._layout(new Set([board.id]));
    }
}

let driver: KanbanDriver | null = null;

export const activate: DriverModule["activate"] = async ({
    manifest,
    issueCommand,
    generateId,
    styling,
}) => {
    driver = new KanbanDriver(
        manifest.driverId,
        issueCommand,
        generateId,
        styling
    );
    await driver.activate();
};

export const onEvent: DriverModule["onEvent"] = async (e) => {
    await driver?.onEvent(e);
};
