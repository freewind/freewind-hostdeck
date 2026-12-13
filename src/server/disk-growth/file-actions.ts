import {
  moveToTrash as moveToTrashCommon,
  revealInFinder,
} from "@server/common/file-actions"
import { applyFsIndexPatchBestEffort } from "@server/fs-index/client"

export { revealInFinder }

/** 移到废纸篓并同步清理 fs-index 索引条目。 */
export const moveToTrash = async (target: string): Promise<string> => {
  const message = await moveToTrashCommon(target)
  await applyFsIndexPatchBestEffort([{ op: "delete", path: target }])
  return message
}
