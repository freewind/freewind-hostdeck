import { describe, expect, it } from "vitest"
import {
  parseGoogleConnectionsHtml,
  parseGoogleCountryAssociationHtml,
  parseGoogleLanguagesHtml,
  parseGoogleOneStorageHtml,
  parseGooglePaymentsHtml,
  parseGooglePersonalInfoHtml,
  parseGoogleSubscriptionsHtml,
} from "./web-data"

const wrapAf = (key: string, data: unknown): string =>
  `<script>AF_initDataCallback({key: '${key}', hash: '1', data:${JSON.stringify(data)}, sideChannel: {}});</script>`

describe("google web data parsers", () => {
  it("parseGoogleOneStorageHtml 解析配额总量、方案与分项明细", () => {
    const html = [
      wrapAf("ds:0", [
        [["g1.30gb", null, null, null, null, "SKU_30_GB", "US", null, "30 GB"]],
      ]),
      wrapAf("ds:1", [
        ["32212254720", "30 GB"],
        ["Peng Li"],
        [
          [
            2,
            ["41840548", "0.03 GB"],
            "Google 云端硬盘",
            "Drive desc",
            [0.2, 0.5, 0.9],
            "0.12",
            0.001,
            [null, null, "https://drive.google.com/drive/quota"],
            null,
            [null, null, "https://ssl.gstatic.com/drive.svg"],
          ],
          [
            4,
            ["2221032738", "2.06 GB"],
            "Gmail",
            "Gmail desc",
            [0.9, 0.2, 0.2],
            "6.89",
            0.069,
            [null, null, "https://mail.google.com"],
            null,
            [null, null, "https://ssl.gstatic.com/gmail.svg"],
          ],
        ],
        null,
        ["16777989126", "15.62 GB"],
        null,
        null,
        null,
        "52",
        null,
        null,
        null,
        null,
        ["15434265594", "14.37 GB"],
      ]),
      `<div>已使用 15.62 GB，共 30 GB</div>`,
    ].join("\n")

    const parsed = parseGoogleOneStorageHtml(html)
    expect(parsed).toEqual({
      planSku: "g1.30gb",
      planLabel: "30 GB",
      totalBytes: 32212254720,
      totalLabel: "30 GB",
      usedBytes: 16777989126,
      usedLabel: "15.62 GB",
      freeBytes: 15434265594,
      freeLabel: "14.37 GB",
      usedPercent: 52,
      summaryText: "已使用 15.62 GB，共 30 GB",
      breakdown: [
        {
          label: "Google 云端硬盘",
          description: "Drive desc",
          usedBytes: 41840548,
          usedLabel: "0.03 GB",
          percent: 0.12,
          url: "https://drive.google.com/drive/quota",
          iconUrl: "https://ssl.gstatic.com/drive.svg",
        },
        {
          label: "Gmail",
          description: "Gmail desc",
          usedBytes: 2221032738,
          usedLabel: "2.06 GB",
          percent: 6.89,
          url: "https://mail.google.com",
          iconUrl: "https://ssl.gstatic.com/gmail.svg",
        },
      ],
    })
  })

  it("parseGoogleSubscriptionsHtml 区分生效中与已过期订阅", () => {
    const html = wrapAf("ds:1", [
      null,
      [
        [
          null,
          "ChatGPT",
          ["ChatGPT Plus", "到期日期：2026年1月9日"],
          null,
          [null, null, "https://example.com/gpt.png"],
          null,
        ],
      ],
      [
        [
          null,
          "Google One",
          ["30 GB", "取消日期：2027年1月4日"],
          null,
          [null, null, "https://example.com/g1.png"],
          [null, null, "https://play.google.com/store/account/subscriptions"],
        ],
      ],
    ])
    expect(parseGoogleSubscriptionsHtml(html)).toEqual([
      {
        appName: "Google One",
        planName: "30 GB",
        statusText: "取消日期：2027年1月4日",
        iconUrl: "https://example.com/g1.png",
        manageUrl: "https://play.google.com/store/account/subscriptions",
        active: true,
      },
      {
        appName: "ChatGPT",
        planName: "ChatGPT Plus",
        statusText: "到期日期：2026年1月9日",
        iconUrl: "https://example.com/gpt.png",
        manageUrl: null,
        active: false,
      },
    ])
  })

  it("parseGoogleConnectionsHtml 解析第三方关联应用列表", () => {
    const html = wrapAf("ds:0", [
      [
        ["Canva", "https://example.com/canva.png", []],
        ["Zillow", null, []],
      ],
    ])
    expect(parseGoogleConnectionsHtml(html)).toEqual([
      { name: "Canva", iconUrl: "https://example.com/canva.png" },
      { name: "Zillow", iconUrl: null },
    ])
  })

  it("parseGooglePersonalInfoHtml 解析个人信息卡片字段", () => {
    const items = [
      ["个人资料照片", null, null, null, [["个人资料照片", null, null]]],
      ["姓名", null, null, null, [["姓名", "profile/name", [[["Peng Li"]]]]]],
      ["性别", null, null, null, [["性别", "gender", [[["男"]]]]]],
      ["住址", null, null, null, [["住址", "address/home", [[["未设置"]]]]]],
    ]
    const ds0: unknown[] = [
      [
        null,
        [null, null, [[null, null, null, [null, null, null, null, [[items]]]]]],
      ],
    ]
    const html = wrapAf("ds:0", ds0)
    expect(parseGooglePersonalInfoHtml(html)).toEqual([
      { label: "姓名", value: "Peng Li", route: "profile/name" },
      { label: "性别", value: "男", route: "gender" },
      { label: "住址", value: "未设置", route: "address/home" },
    ])
  })

  it("parseGoogleCountryAssociationHtml 与 parseGoogleLanguagesHtml 解析地区与语言", () => {
    const countryHtml = wrapAf("ds:0", [1, "US", null, null, "DE"])
    expect(parseGoogleCountryAssociationHtml(countryHtml)).toEqual({
      associatedCountry: "US",
      detectedCountry: "DE",
    })

    const ds2: unknown[] = Array.from({ length: 16 }, () => null)
    ds2[15] = [
      [["ac.c.lang.l", "简体中文", "zh-CN"], 1],
      [["ac.c.lang.l", "英语", "en"], 1, ["en", "United States"]],
    ]
    const langHtml = wrapAf("ds:2", ds2)
    expect(parseGoogleLanguagesHtml(langHtml)).toEqual([
      { name: "简体中文", code: "zh-CN", region: null },
      { name: "英语", code: "en", region: "United States" },
    ])
  })

  it("parseGooglePaymentsHtml 解析支付方式尾号与 Google Play 余额", () => {
    const ds0 = [
      [
        "Google 钱包中的支付方式",
        null,
        null,
        null,
        [
          ["某银行 •••• 1234", "Google Play 余额", "余额：US$0.00"],
          ["添加付款方式", "管理付款方式"],
        ],
      ],
      ["订阅", null, null, null, [["Google One", "管理订阅"]]],
    ]
    const html = wrapAf("ds:0", ds0)
    expect(parseGooglePaymentsHtml(html, 0)).toEqual({
      paymentMethods: ["某银行 •••• 1234"],
      playBalance: "US$0.00",
      groups: [
        {
          title: "Google 钱包中的支付方式",
          items: [
            "某银行 •••• 1234",
            "Google Play 余额",
            "余额：US$0.00",
            "添加付款方式",
            "管理付款方式",
          ],
        },
        {
          title: "订阅",
          items: ["Google One", "管理订阅"],
        },
      ],
      manageUrl:
        "https://payments.google.com/gp/w/u/0/home/paymentmethods?hl=zh-CN",
    })
  })
})
