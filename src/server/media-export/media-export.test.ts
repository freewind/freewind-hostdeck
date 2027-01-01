import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { parseMdnsServices, parseUiXmlNodes, sanitizeFilename } from "./adb"
import {
  extractDouyinLinks,
  parseDouyinCollectionResponse,
  parseDouyinRouterData,
  parseDouyinWebAwemeItem,
} from "./douyin"
import {
  buildDouyinSpaceName,
  parseEgoImportResult,
  parsePrefixedJsonLine,
} from "./ego-douyin"
import { findSafeDismissNode } from "./screen-guard"
import { MediaExportService } from "./service"
import { decryptSpadeA, parseSodaNetCacheDir } from "./soda"
import { MediaExportStore } from "./store"

describe("media-export core", () => {
  let tmpDir: string
  let store: MediaExportStore

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "hostdeck-me-"))
    store = new MediaExportStore(path.join(tmpDir, "settings.sqlite3"))
  })

  afterEach(() => {
    store.close()
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it("decrypts spade_a vector accurately", () => {
    expect(
      decryptSpadeA("kLwe+la9BvZLvwzvcaI97HOnPO9ClAroRbgK8Xa5CPBCuAqDgw==")
    ).toBe("5011945309e6465581fd0d6971c0e002")
  })

  it("sanitizes filenames cleanly", () => {
    expect(sanitizeFilename("歌手/专辑: 歌名*?\u200b")).toBe("歌手_专辑_ 歌名_")
  })

  it("parses mdns services output", () => {
    const raw = `List of discovered mdns services
adb-2df5e8b4\t_adb._tcp\t192.168.1.89:5555
adb-123456\t_adb-tls-connect._tcp\t192.168.1.92:41729`
    expect(parseMdnsServices(raw)).toEqual([
      {
        serviceName: "adb-2df5e8b4",
        serviceType: "_adb._tcp",
        address: "192.168.1.89:5555",
      },
      {
        serviceName: "adb-123456",
        serviceType: "_adb-tls-connect._tcp",
        address: "192.168.1.92:41729",
      },
    ])
  })

  it("parses uiautomator XML nodes", () => {
    const xml = `<?xml version='1.0'?><hierarchy><node text="我喜欢的音乐" resource-id="com.luna.music:id/title" class="android.widget.TextView" clickable="true" bounds="[100,200][300,260]" /></hierarchy>`
    expect(parseUiXmlNodes(xml)).toEqual([
      {
        text: "我喜欢的音乐",
        contentDesc: "",
        resourceId: "com.luna.music:id/title",
        className: "android.widget.TextView",
        clickable: true,
        cx: 200,
        cy: 230,
        x1: 100,
        y1: 200,
        x2: 300,
        y2: 260,
      },
    ])
  })

  it("extracts Douyin share links and parses _ROUTER_DATA", () => {
    const links = extractDouyinLinks(
      "7.17 复制打开抖音 https://v.douyin.com/1htazjMHlPM/ v@s.Eu"
    )
    expect(links).toEqual(["https://v.douyin.com/1htazjMHlPM/"])

    const html = `<script>window._ROUTER_DATA = ${JSON.stringify({
      loaderData: {
        "video_(id)/page": {
          videoInfoRes: {
            item_list: [
              {
                aweme_id: "7723554115557255848",
                desc: "测试标题",
                author: { nickname: "测试作者" },
                video: {
                  duration: 123500,
                  width: 1080,
                  height: 1920,
                  cover: { url_list: ["https://example.com/cover.jpg"] },
                  play_addr: {
                    url_list: [
                      "https://aweme.snssdk.com/aweme/v1/playwm/?video_id=abc&ratio=720p",
                    ],
                  },
                },
              },
            ],
          },
        },
      },
    })};</script>`
    expect(
      parseDouyinRouterData(html, "fallback", "https://v.douyin.com/x/")
    ).toEqual({
      awemeId: "7723554115557255848",
      shareUrl: "https://v.douyin.com/x/",
      author: "测试作者",
      desc: "测试标题",
      duration: 123.5,
      coverUrl: "https://example.com/cover.jpg",
      width: 1080,
      height: 1920,
      playUrl:
        "https://aweme.snssdk.com/aweme/v1/play/?video_id=abc&ratio=720p",
    })
  })

  it("parses Douyin web collection responses and Ego Lite helpers", () => {
    const raw = JSON.stringify({
      has_more: 1,
      aweme_list: [
        {
          aweme_id: "7456789012345678901",
          desc: "收藏视频测试",
          author: { nickname: "测试博主" },
          video: {
            duration: 45200,
            width: 720,
            height: 1280,
            cover: { url_list: ["https://example.com/c.jpg"] },
            play_addr: {
              url_list: [
                "https://aweme.snssdk.com/aweme/v1/playwm/?video_id=low",
              ],
            },
            bit_rate: [
              {
                bit_rate: 1_800_000,
                play_addr: {
                  width: 1080,
                  height: 1920,
                  url_list: [
                    "https://v26-web.douyinvod.com/playwm/?video_id=hd",
                  ],
                },
              },
            ],
          },
        },
      ],
    })
    const parsed = parseDouyinCollectionResponse(raw)
    expect(parsed.hasMore).toBe(true)
    expect(parsed.items).toEqual([
      {
        awemeId: "7456789012345678901",
        shareUrl: "https://www.douyin.com/video/7456789012345678901",
        author: "测试博主",
        desc: "收藏视频测试",
        duration: 45.2,
        coverUrl: "https://example.com/c.jpg",
        width: 1080,
        height: 1920,
        playUrl: "https://v26-web.douyinvod.com/play/?video_id=hd",
      },
    ])
    expect(parseDouyinWebAwemeItem({})).toBeNull()
    expect(buildDouyinSpaceName("Profile 1")).toBe("hostdeck:douyin:Profile 1")
    expect(
      parsePrefixedJsonLine<{ ok: boolean }>(
        '__HOSTDECK_RESULT__ {"ok":true}',
        "__HOSTDECK_RESULT__"
      )
    ).toEqual({ ok: true })
    expect(
      parsePrefixedJsonLine(
        '[7 "hostdeck:douyin:Default" ready: p1]',
        "__HOSTDECK_RESULT__"
      )
    ).toBeNull()

    expect(
      parseEgoImportResult(
        '{"new_profile_dirs":["Profile 1"],"result_code_name":"success","success":true}\n'
      )
    ).toEqual({
      success: true,
      profileId: "Profile 1",
      error: null,
    })

    expect(store.getSettings().douyinEgoProfileId).toBe("Default")
    expect(
      store.updateSettings({ douyinEgoProfileId: "Profile 2" })
        .douyinEgoProfileId
    ).toBe("Profile 2")
  })

  it("syncs local files and enforces export directory boundary", async () => {
    const sodaDir = path.join(tmpDir, "soda")
    const dyDir = path.join(tmpDir, "douyin")
    mkdirSync(path.join(sodaDir, "我喜欢的音乐"), { recursive: true })
    mkdirSync(dyDir, { recursive: true })
    const songFile = path.join(sodaDir, "我喜欢的音乐", "周杰伦 - 晴天.m4a")
    const videoFile = path.join(dyDir, "作者A - 标题B_7723554115557255848.mp4")
    writeFileSync(songFile, "fake-audio-data")
    writeFileSync(videoFile, "fake-video-data")

    store.updateSettings({
      sodaOutputDir: sodaDir,
      douyinOutputDir: dyDir,
    })

    const service = new MediaExportService(store)
    const synced = await service.syncLocalFiles()
    expect(synced.sodaMatched).toBe(1)
    expect(synced.douyinMatched).toBe(1)
    expect(store.listSodaPlaylists()[0]?.exportedCount).toBe(1)
    expect(store.listDouyinItems()[0]?.awemeId).toBe("7723554115557255848")

    const stream = service.openExportedFileStream(songFile)
    expect(stream.name).toBe("周杰伦 - 晴天.m4a")
    stream.stream.on("error", () => {})
    stream.stream.destroy()

    expect(() => service.openExportedFileStream("/etc/passwd")).toThrow()

    const delRes = service.deleteSodaPlaylists(["我喜欢的音乐"], true)
    expect(delRes.deletedPlaylists).toBe(1)
    expect(delRes.deletedTracks).toBe(1)
    expect(delRes.deletedDirs).toBe(1)
    expect(store.listSodaPlaylists()).toHaveLength(0)
  })

  it("parses Soda NetCacheLoader JSON playlists and tracks without UI", () => {
    const nclDir = path.join(tmpDir, "ncl")
    mkdirSync(nclDir, { recursive: true })
    writeFileSync(
      path.join(nclDir, "created"),
      JSON.stringify({
        playlists: [
          { id: "1", title: "我喜欢的音乐", count_tracks: 132 },
          { id: "2", title: "my-150", count_tracks: 14 },
        ],
      })
    )
    writeFileSync(
      path.join(nclDir, "collected"),
      JSON.stringify({
        mixed_collections: [
          {
            item_type: "playlist",
            playlist: { id: "3", title: "苏星婕 全部歌曲", count_tracks: 47 },
          },
        ],
      })
    )
    writeFileSync(
      path.join(nclDir, "detail"),
      JSON.stringify({
        playlist: { id: "3", title: "苏星婕 全部歌曲" },
        media_resources: [
          {
            entity: {
              track_wrapper: {
                track: {
                  id: "t1",
                  vid: "v1",
                  name: "十字路口的风",
                  artists: [{ name: "苏星婕" }],
                  album: { name: "十字路口的风" },
                  duration: 210000,
                },
              },
            },
          },
        ],
      })
    )
    const parsed = parseSodaNetCacheDir(nclDir)
    expect(parsed.playlists.map((p) => `${p.section}:${p.name}`)).toEqual([
      "created:我喜欢的音乐",
      "created:my-150",
      "collected:苏星婕 全部歌曲",
    ])
    expect(parsed.tracks).toHaveLength(1)
    expect(parsed.tracks[0]?.name).toBe("十字路口的风")
    expect(parsed.tracks[0]?.duration).toBe(210)
  })

  it("picks safe dismiss buttons via text or contentDesc and ignores forward/purchase", () => {
    const node = findSafeDismissNode([
      {
        text: "转发",
        contentDesc: "",
        resourceId: "",
        className: "android.widget.Button",
        clickable: true,
        cx: 500,
        cy: 800,
        x1: 48,
        y1: 746,
        x2: 1032,
        y2: 878,
      },
      {
        text: "",
        contentDesc: "关闭",
        resourceId: "com.ss.android.ugc.aweme:id/lyq",
        className: "android.widget.ImageView",
        clickable: true,
        cx: 990,
        cy: 428,
        x1: 912,
        y1: 386,
        x2: 1068,
        y2: 470,
      },
    ])
    expect(node?.contentDesc).toBe("关闭")
    expect(node?.cx).toBe(990)
  })
})
