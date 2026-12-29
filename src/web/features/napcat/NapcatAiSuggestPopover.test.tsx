// @vitest-environment jsdom
import type {
  NapcatAiReplyBody,
  NapcatAiReplyResponse,
} from "@shared/api-contract"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NapcatAiSuggestPopover } from "./NapcatAiSuggestPopover"

const mockGenerate =
  vi.fn<
    (
      body: NapcatAiReplyBody,
      instance?: string
    ) => Promise<NapcatAiReplyResponse>
  >()

vi.mock("@shared/client-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/client-api")>()
  return {
    ...actual,
    generateNapcatAiReply: (body: NapcatAiReplyBody, instance?: string) =>
      mockGenerate(body, instance),
  }
})

afterEach(cleanup)

const renderPopover = (onSelectCandidate = vi.fn()) => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return {
    onSelectCandidate,
    ...render(
      <QueryClientProvider client={qc}>
        <NapcatAiSuggestPopover
          instanceName="napcat-2"
          type="private"
          targetId="23246779"
          disabled={false}
          onSelectCandidate={onSelectCandidate}
        />
      </QueryClientProvider>
    ),
  }
}

describe("NapcatAiSuggestPopover", () => {
  beforeEach(() => {
    mockGenerate.mockReset()
  })

  it("支持填写参考材料生成 3 个候选、换一批传 excludeCandidates、点击候选只填入不自动发送", async () => {
    mockGenerate
      .mockResolvedValueOnce({
        candidates: ["候选一", "候选二", "候选三"],
        providerId: "openai",
        modelId: "gpt-4o-mini",
      })
      .mockResolvedValueOnce({
        candidates: ["新候选一", "新候选二", "新候选三"],
        providerId: "openai",
        modelId: "gpt-4o-mini",
      })

    const { onSelectCandidate } = renderPopover()

    fireEvent.click(screen.getByRole("button", { name: "AI 生成" }))
    const refInput = await screen.findByLabelText("参考材料（可选）")
    fireEvent.change(refInput, { target: { value: "下午 3 点开会" } })

    fireEvent.click(screen.getByRole("button", { name: "生成 3 个候选" }))

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "候选一" })).toBeTruthy()
      expect(screen.getByRole("button", { name: "候选二" })).toBeTruthy()
      expect(screen.getByRole("button", { name: "候选三" })).toBeTruthy()
    })
    expect(mockGenerate).toHaveBeenNthCalledWith(
      1,
      {
        type: "private",
        targetId: "23246779",
        referenceMaterial: "下午 3 点开会",
        excludeCandidates: [],
      },
      "napcat-2"
    )

    // 换一批：保留参考材料并把已展示候选传给后端避开重复
    fireEvent.click(screen.getByRole("button", { name: "换一批" }))
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "新候选二" })).toBeTruthy()
    })
    expect(mockGenerate).toHaveBeenNthCalledWith(
      2,
      {
        type: "private",
        targetId: "23246779",
        referenceMaterial: "下午 3 点开会",
        excludeCandidates: ["候选一", "候选二", "候选三"],
      },
      "napcat-2"
    )

    // 点击候选后只回填并关闭浮层
    fireEvent.click(screen.getByRole("button", { name: "新候选二" }))
    expect(onSelectCandidate).toHaveBeenCalledTimes(1)
    expect(onSelectCandidate).toHaveBeenCalledWith("新候选二")
    await waitFor(() => {
      expect(screen.queryByLabelText("参考材料（可选）")).toBeNull()
    })
  })

  it("支持留空参考材料生成，并在失败时在浮层内持续展示错误", async () => {
    mockGenerate.mockRejectedValueOnce(new Error("模型超时"))
    renderPopover()

    fireEvent.click(screen.getByRole("button", { name: "AI 生成" }))
    fireEvent.click(
      await screen.findByRole("button", { name: "生成 3 个候选" })
    )

    await waitFor(() => {
      expect(screen.getByText("模型超时")).toBeTruthy()
    })
    expect(mockGenerate).toHaveBeenCalledWith(
      {
        type: "private",
        targetId: "23246779",
        referenceMaterial: "",
        excludeCandidates: [],
      },
      "napcat-2"
    )
  })
})
