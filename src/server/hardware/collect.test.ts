import { describe, expect, it } from "vitest"
import { parseLscpuJson } from "./collect"

describe("parseLscpuJson", () => {
  it("扁平化解析 lscpu -J 的架构、核心、频率与缓存字段", () => {
    const raw = JSON.stringify({
      lscpu: [
        { field: "Architecture:", data: "x86_64" },
        { field: "CPU(s):", data: "8" },
        { field: "Model name:", data: "Intel(R) Xeon(R) CPU E31230 @ 3.20GHz" },
        { field: "Thread(s) per core:", data: "2" },
        { field: "Core(s) per socket:", data: "4" },
        { field: "Socket(s):", data: "1" },
        { field: "CPU max MHz:", data: "3600.0000" },
        {
          field: "Caches:",
          data: "",
          children: [
            { field: "L2 cache:", data: "1 MiB (4 instances)" },
            { field: "L3 cache:", data: "8 MiB (1 instance)" },
          ],
        },
      ],
    })
    const fields = parseLscpuJson(raw)
    expect(fields.get("Architecture")).toBe("x86_64")
    expect(fields.get("CPU(s)")).toBe("8")
    expect(fields.get("Core(s) per socket")).toBe("4")
    expect(fields.get("Socket(s)")).toBe("1")
    expect(fields.get("Thread(s) per core")).toBe("2")
    expect(fields.get("CPU max MHz")).toBe("3600.0000")
    expect(fields.get("L2 cache")).toBe("1 MiB (4 instances)")
    expect(fields.get("L3 cache")).toBe("8 MiB (1 instance)")
  })
})
