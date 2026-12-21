// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ConfirmMenu } from "@web/components/custom/ConfirmMenu"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const popup = () => document.querySelector('[data-slot="confirm-menu-content"]')
const arrow = () =>
  popup()?.querySelector('div[aria-hidden="true"]') as HTMLElement | null

describe("ConfirmMenu", () => {
  beforeEach(() => {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  })

  afterEach(() => {
    cleanup()
  })

  it("默认显示问句标题、取消与确认双按钮，并带尖角", () => {
    render(
      <ConfirmMenu
        open
        onOpenChange={() => {}}
        actionText="推出"
        onConfirm={() => {}}
      />
    )

    expect(screen.getByText("确认推出？")).toBeTruthy()
    expect(screen.getByRole("button", { name: "取消" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "确认推出" })).toBeTruthy()
    // 不再渲染误导性的勾号图标，只保留尖角这一 aria-hidden 装饰元素。
    expect(arrow()).toBeTruthy()
    expect(arrow()?.className).toContain("rotate-45")
  })

  it("传入 title 时原样展示具体对象名", () => {
    render(
      <ConfirmMenu
        open
        onOpenChange={() => {}}
        actionText="卸载"
        title="卸载「Data」？"
        onConfirm={() => {}}
      />
    )

    expect(screen.getByText("卸载「Data」？")).toBeTruthy()
    expect(screen.getByRole("button", { name: "确认卸载" })).toBeTruthy()
  })

  it("点取消关闭弹层且不触发确认", async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn()
    render(
      <ConfirmMenu
        open
        onOpenChange={onOpenChange}
        actionText="删除"
        variant="destructive"
        onConfirm={onConfirm}
      />
    )

    await user.click(screen.getByRole("button", { name: "取消" }))

    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it("点确认按钮触发回调", async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(
      <ConfirmMenu
        open
        onOpenChange={() => {}}
        actionText="确认挂载"
        onConfirm={onConfirm}
      />
    )

    // actionText 已含「确认」前缀时不再重复拼接。
    await user.click(screen.getByRole("button", { name: "确认挂载" }))

    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it("异步提交中锁定双按钮并显示加载图标", async () => {
    const user = userEvent.setup()
    let resolveConfirm: (() => void) | undefined
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve
        })
    )
    render(
      <ConfirmMenu
        open
        onOpenChange={() => {}}
        actionText="删除"
        onConfirm={onConfirm}
      />
    )

    const confirmButton = screen.getByRole("button", { name: "确认删除" })
    await user.click(confirmButton)

    const cancelButton = screen.getByRole("button", { name: "取消" })
    expect((confirmButton as HTMLButtonElement).disabled).toBe(true)
    expect((cancelButton as HTMLButtonElement).disabled).toBe(true)
    expect(confirmButton.querySelector("svg")).toBeTruthy()

    // 重复点击不会再次触发提交。
    await user.click(confirmButton)
    expect(onConfirm).toHaveBeenCalledTimes(1)

    resolveConfirm?.()
    await waitFor(() => {
      expect((confirmButton as HTMLButtonElement).disabled).toBe(false)
    })
  })
})
