import type { SubscribedDrawdyElement } from "@drawdy/driver-protocol";
import { compareIds, readBoards } from "./model";

export function kanbanFrameByChild(
    elements: readonly SubscribedDrawdyElement[]
): Map<string, string> {
    const kanbanFrames = new Set<string>();
    for (const board of readBoards(elements)) {
        kanbanFrames.add(board.id);
        for (const column of board.columns) kanbanFrames.add(column.id);
    }
    const frameByChild = new Map<string, string>();
    for (const element of elements) {
        if (element.frameId && kanbanFrames.has(element.frameId)) {
            frameByChild.set(element.id, element.frameId);
        }
    }
    return frameByChild;
}

export function orphansOfRemovedFrames(
    frameByChildBefore: ReadonlyMap<string, string>,
    removedFrameIds: ReadonlySet<string>,
    current: readonly SubscribedDrawdyElement[]
): string[] {
    const gone = new Set(removedFrameIds);
    let grew = true;
    while (grew) {
        grew = false;
        for (const [child, frame] of frameByChildBefore) {
            if (gone.has(frame) && !gone.has(child)) {
                gone.add(child);
                grew = true;
            }
        }
    }
    return current
        .filter(
            (element) =>
                gone.has(element.id) &&
                !removedFrameIds.has(element.id) &&
                !element.locked &&
                (!element.frameId || gone.has(element.frameId))
        )
        .map((element) => element.id)
        .sort(compareIds);
}
