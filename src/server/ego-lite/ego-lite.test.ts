import { describe, expect, it } from "vitest"
import {
  mapEgoDeleteProfileError,
  parseEgoImportResult,
  parseEgoImportSourcesOutput,
  parseEgoVersionOutput,
  parsePrefixedJsonLine,
} from "./service"

describe("ego-lite parsers", () => {
  it("parses ego-browser --version output", () => {
    expect(
      parseEgoVersionOutput(
        "ego-browser 0.6.6.28\n  chromium 160.0.8195.45\n  node v26.15.0\n"
      )
    ).toEqual({
      egoBrowser: "0.6.6.28",
      chromium: "160.0.8195.45",
      node: "v26.15.0",
    })
  })

  it("parses prefixed JSON lines and ignores trailing summaries", () => {
    expect(
      parsePrefixedJsonLine<{ ok: boolean }>(
        '__HOSTDECK_RESULT__ {"ok":true}',
        "__HOSTDECK_RESULT__"
      )
    ).toEqual({ ok: true })
    expect(
      parsePrefixedJsonLine('[7 "space" ready: p1]', "__HOSTDECK_RESULT__")
    ).toBeNull()
  })

  it("parses ego-browser import result", () => {
    expect(
      parseEgoImportResult(
        '{"new_profile_dirs":["Profile 1"],"result_code_name":"success","success":true}\n'
      )
    ).toEqual({
      success: true,
      profileId: "Profile 1",
      error: null,
    })
    expect(
      parseEgoImportResult(
        '{"new_profile_dirs":[],"result_code_name":"failed","success":false}'
      )
    ).toEqual({
      success: false,
      profileId: null,
      error: "failed",
    })
  })

  it("parses ego-browser import list output", () => {
    const raw = JSON.stringify({
      browser_sources: [
        {
          browser_source: "chrome",
          display_name: "Chrome",
          is_default_browser: true,
          source_version: "159.0.8154.113",
          profiles: [
            {
              dir_name: "Default",
              display_name: "Peng",
              email: "user@example.com",
              is_default: true,
            },
          ],
        },
      ],
      success: true,
    })
    expect(parseEgoImportSourcesOutput(raw)).toEqual([
      {
        browserSource: "chrome",
        displayName: "Chrome",
        sourceVersion: "159.0.8154.113",
        isDefaultBrowser: true,
        profiles: [
          {
            dirName: "Default",
            displayName: "Peng",
            email: "user@example.com",
            isDefault: true,
          },
        ],
      },
    ])
  })

  it("maps deleteProfile errors accurately", () => {
    const forbidden = mapEgoDeleteProfileError(
      "EGO_PROFILE_NOT_CREATED_BY_AGENT",
      "Only a profile that ego.createProfile() created can be deleted."
    )
    expect(forbidden.status).toBe(403)
    expect(forbidden.message).toContain("ego.createProfile()")

    const missing = mapEgoDeleteProfileError(
      "EGO_PROFILE_NOT_FOUND",
      "Profile not found"
    )
    expect(missing.status).toBe(404)
  })
})
