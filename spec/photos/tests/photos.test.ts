import { describe, expect, it } from "vitest"
import {
  applyRangeSelection,
  clampGridColumns,
  filterMediaItems,
  isMediaExtension,
  type MediaItemSpec,
} from "../../_shared/media"

describe("Photos spec", () => {
  it("识别常见图片扩展名、每行列数限制与 Shift 连续区间选择", () => {
    expect(isMediaExtension("photos", "IMG_001.HEIC")).toBe(true)
    expect(isMediaExtension("photos", "clip.mp4")).toBe(false)
    expect(clampGridColumns("photos", 1)).toBe(2)
    expect(clampGridColumns("photos", 16)).toBe(10)

    const ordered = ["p1", "p2", "p3", "p4", "p5"]
    const first = applyRangeSelection({
      orderedIds: ordered,
      selectedIds: [],
      anchorId: null,
      targetId: "p2",
      shiftKey: false,
      toggleKey: false,
    })
    expect(first.selectedIds).toEqual(["p2"])

    const ranged = applyRangeSelection({
      orderedIds: ordered,
      selectedIds: first.selectedIds,
      anchorId: first.anchorId,
      targetId: "p4",
      shiftKey: true,
      toggleKey: false,
    })
    expect(ranged.selectedIds).toEqual(["p2", "p3", "p4"])

    const items: MediaItemSpec[] = [
      {
        id: "p1",
        kind: "photos",
        folderId: "f1",
        path: "/tmp/a/cat.jpg",
        name: "cat.jpg",
        ext: "jpg",
        size: 100,
        mtimeMs: 1,
        width: 800,
        height: 600,
        durationSec: null,
      },
    ]
    expect(filterMediaItems(items, "cat", null)).toHaveLength(1)
    expect(filterMediaItems(items, "dog", null)).toHaveLength(0)
  })
})
