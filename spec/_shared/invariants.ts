/**
 * 确定性伪随机数发生器（LCG），用于可复现的随机事件流不变量测试。
 */

export const createSeededRng = (
  initialSeed = 42
): ((max: number) => number) => {
  let seed = initialSeed >>> 0
  return (max: number): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed % max
  }
}
