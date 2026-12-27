import { createDomainApp } from "@server/common/hono"
import {
  CHROME_OPEN_TARGETS,
  getAccountPlatformConfig,
  isAccountPlatformId,
  parseGoogleImportLines,
  parsePlatformImportLines,
  parseQqImportLines,
} from "@shared/accounts"
import type { ChromeAssetScanResult } from "@shared/api-contract"
import { accountsRoutes } from "@shared/api-contract/routes/accounts"
import {
  openChromeProfileForKeepalive,
  resolveDefaultChromeUserDataDir,
  scanLocalChrome,
} from "./chrome-scanner"
import { type AccountsStore, getAccountsStore } from "./store"

const isUniqueError = (error: unknown, column: string): boolean =>
  error instanceof Error &&
  (error.message.includes("UNIQUE constraint failed") ||
    error.message.includes(column))

const resolveEffectiveChromeDir = (store: AccountsStore): string =>
  store.getSettings().chromeUserDataDir || resolveDefaultChromeUserDataDir()

const enrichChromeScan = (
  store: AccountsStore,
  chromeUserDataDir: string
): ChromeAssetScanResult => {
  const raw = scanLocalChrome(chromeUserDataDir)
  const existingByEmail = new Map(
    store
      .listGoogleAccounts()
      .map((acc) => [acc.email.toLowerCase(), acc] as const)
  )

  return {
    chromeUserDataDir: raw.chromeUserDataDir,
    exists: raw.exists,
    localStateFound: raw.localStateFound,
    scannedAt: raw.scannedAt,
    error: raw.error,
    profiles: raw.profiles,
    accounts: raw.accounts.map((item) => {
      const existing = existingByEmail.get(item.email.toLowerCase())
      if (!existing) {
        return { ...item, syncStatus: "new", existingAccountId: null }
      }
      const profilesChanged =
        JSON.stringify(item.chromeProfiles) !==
        JSON.stringify(existing.chromeProfiles)
      const newerActive =
        item.activeTimeMs !== null &&
        (existing.lastActiveAt === null ||
          item.activeTimeMs > existing.lastActiveAt)
      const missingMeta =
        (!existing.avatarUrl && Boolean(item.avatarUrl)) ||
        (!existing.gaiaId && Boolean(item.gaiaId)) ||
        (!existing.displayName && Boolean(item.displayName))
      return {
        ...item,
        syncStatus:
          profilesChanged || newerActive || missingMeta
            ? "updatable"
            : "synced",
        existingAccountId: existing.id,
      }
    }),
  }
}

export const createAccountsApp = (
  injectedStore?: AccountsStore,
  options?: { autoSyncChromeOnFirstBoot?: boolean }
) => {
  const store = injectedStore ?? getAccountsStore()

  if (
    options?.autoSyncChromeOnFirstBoot !== false &&
    !store.hasInitialChromeSynced() &&
    store.listGoogleAccounts().length === 0
  ) {
    const raw = scanLocalChrome(resolveEffectiveChromeDir(store))
    if (raw.localStateFound && raw.accounts.length > 0) {
      store.upsertChromeAccounts(raw.accounts)
    }
    store.markInitialChromeSynced()
  }

  return (
    createDomainApp()
      .openapi(accountsRoutes.summary, (c) => c.json(store.getSummary(), 200))
      .openapi(accountsRoutes.exitStats, (c) =>
        c.json(store.getExitStats(), 200)
      )
      .openapi(accountsRoutes.settingsGet, (c) => {
        const settings = {
          ...store.getSettings(),
          chromeUserDataDir: resolveEffectiveChromeDir(store),
        }
        const probe = scanLocalChrome(settings.chromeUserDataDir)
        return c.json(
          {
            settings,
            chromeProbe: {
              exists: probe.exists,
              localStateFound: probe.localStateFound,
              profileCount: probe.profiles.length,
              accountCount: probe.accounts.length,
              error: probe.error,
            },
          },
          200
        )
      })
      .openapi(accountsRoutes.settingsUpdate, (c) => {
        const body = c.req.valid("json")
        const updated = store.updateSettings(body)
        const settings = {
          ...updated,
          chromeUserDataDir:
            updated.chromeUserDataDir || resolveDefaultChromeUserDataDir(),
        }
        const probe = scanLocalChrome(settings.chromeUserDataDir)
        return c.json(
          {
            settings,
            chromeProbe: {
              exists: probe.exists,
              localStateFound: probe.localStateFound,
              profileCount: probe.profiles.length,
              accountCount: probe.accounts.length,
              error: probe.error,
            },
          },
          200
        )
      })
      .openapi(accountsRoutes.testChrome, (c) => {
        const { chromeUserDataDir } = c.req.valid("json")
        const probe = scanLocalChrome(chromeUserDataDir)
        return c.json(
          {
            ok: probe.localStateFound,
            chromeUserDataDir: probe.chromeUserDataDir,
            profileCount: probe.profiles.length,
            accountCount: probe.accounts.length,
            message: probe.localStateFound
              ? `读取成功：发现 ${probe.profiles.length} 个 Profile，共 ${probe.accounts.length} 个 Google 账号`
              : (probe.error ?? "无法读取该目录"),
          },
          200
        )
      })
      // Google
      .openapi(accountsRoutes.googleList, (c) => {
        const query = c.req.valid("query")
        const q = (query.q ?? "").trim().toLowerCase()
        const all = store.listGoogleAccounts()
        const stats = store.computeGoogleStats(all)
        const settings = {
          ...store.getSettings(),
          chromeUserDataDir: resolveEffectiveChromeDir(store),
        }
        const filtered = all.filter((acc) => {
          if (
            query.status &&
            query.status !== "all" &&
            acc.status !== query.status
          )
            return false
          if (
            query.health &&
            query.health !== "all" &&
            acc.keepalive.health !== query.health
          )
            return false
          if (
            query.service &&
            query.service !== "all" &&
            !acc.services.includes(query.service)
          )
            return false
          if (q) {
            const haystack = [
              acc.email,
              acc.displayName,
              acc.notes,
              acc.hostedDomain,
              acc.recoveryEmail,
              ...acc.tags,
              ...acc.services,
              ...acc.chromeProfiles.map(
                (p) => `${p.profileName} ${p.profileDir}`
              ),
            ]
              .join(" ")
              .toLowerCase()
            if (!haystack.includes(q)) return false
          }
          return true
        })
        return c.json({ accounts: filtered, stats, settings }, 200)
      })
      .openapi(accountsRoutes.googleCreate, (c) => {
        const body = c.req.valid("json")
        try {
          return c.json(
            { account: store.createGoogleAccount(body, "manual") },
            201
          )
        } catch (error) {
          if (isUniqueError(error, "email_lower")) {
            return c.json({ message: "该 Google 邮箱已存在于资产库中" }, 409)
          }
          throw error
        }
      })
      .openapi(accountsRoutes.googleUpdate, (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        try {
          const updated = store.updateGoogleAccount(id, body)
          if (!updated) return c.json({ message: "未找到对应账号" }, 404)
          return c.json({ account: updated }, 200)
        } catch (error) {
          if (isUniqueError(error, "email_lower")) {
            return c.json({ message: "目标邮箱已存在，无法重复保存" }, 409)
          }
          throw error
        }
      })
      .openapi(accountsRoutes.googleDelete, (c) => {
        const { id } = c.req.valid("param")
        if (!store.deleteGoogleAccount(id)) {
          return c.json({ message: "未找到对应账号" }, 404)
        }
        return c.json({ message: "已删除账号记录" }, 200)
      })
      .openapi(accountsRoutes.googleImport, (c) => {
        const body = c.req.valid("json")
        const { parsed, duplicateInInput, invalid } = parseGoogleImportLines(
          body.text
        )
        let added = 0
        let skippedExisting = 0
        const defaultServices =
          body.defaultServices.length > 0 ? body.defaultServices : ["Gmail"]
        for (const row of parsed) {
          if (store.getGoogleAccountByEmail(row.email)) {
            skippedExisting += 1
            continue
          }
          store.createGoogleAccount(
            {
              email: row.email,
              displayName: "",
              hostedDomain: "",
              password: row.password,
              recoveryEmail: row.recoveryEmail,
              recoveryPhone: "",
              totpNote: "",
              status: "active",
              services: defaultServices,
              tags: body.defaultTags,
              keepaliveIntervalDays: body.keepaliveIntervalDays,
              notes: row.notes,
            },
            "import"
          )
          added += 1
        }
        return c.json(
          {
            added,
            skippedExisting,
            duplicateInInput,
            invalidCount: invalid.length,
            invalidSamples: invalid.slice(0, 8),
            total: store.listGoogleAccounts().length,
          },
          200
        )
      })
      .openapi(accountsRoutes.googleCheckin, (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const updated = store.recordGoogleKeepalive(id, {
          action: "checkin",
          result: "ok",
          detail: body.note || "人工确认登录状态并完成保活打卡",
          status: body.status,
        })
        if (!updated) return c.json({ message: "未找到对应账号" }, 404)
        return c.json({ account: updated }, 200)
      })
      .openapi(accountsRoutes.googleBatchCheckin, (c) => {
        const body = c.req.valid("json")
        let updatedCount = 0
        for (const id of body.ids) {
          if (
            store.recordGoogleKeepalive(id, {
              action: "checkin",
              result: "ok",
              detail: body.note || "批量人工保活打卡",
            })
          ) {
            updatedCount += 1
          }
        }
        return c.json(
          {
            message: `已完成 ${updatedCount} 个账号的保活打卡`,
            updatedCount,
          },
          200
        )
      })
      .openapi(accountsRoutes.googleOpenChrome, async (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const account = store.getGoogleAccountById(id)
        if (!account) return c.json({ message: "未找到对应账号" }, 404)
        const profileDir =
          body.profileDir || account.chromeProfiles[0]?.profileDir
        if (!profileDir) {
          return c.json(
            {
              message:
                "该账号尚未关联本机 Chrome Profile，请先执行 Chrome 同步",
            },
            400
          )
        }
        try {
          const launched = await openChromeProfileForKeepalive(
            resolveEffectiveChromeDir(store),
            profileDir,
            body.target
          )
          const label = CHROME_OPEN_TARGETS[body.target].label
          const updated = store.recordGoogleKeepalive(id, {
            action: "chrome_open",
            result: "ok",
            detail: `已通过 Chrome Profile(${profileDir}) 打开 ${label}`,
          })
          return c.json(
            {
              message: `已在 Chrome (${profileDir}) 打开 ${label}`,
              url: launched.url,
              account: updated,
            },
            200
          )
        } catch (error) {
          return c.json(
            {
              message:
                error instanceof Error ? error.message : "唤起本机 Chrome 失败",
            },
            400
          )
        }
      })
      .openapi(accountsRoutes.googleLogs, (c) => {
        const query = c.req.valid("query")
        const limitRaw = Number.parseInt(query.limit ?? "80", 10)
        return c.json(
          {
            logs: store.listGoogleLogs({
              accountId: query.accountId || undefined,
              limit: Number.isFinite(limitRaw) ? limitRaw : 80,
            }),
          },
          200
        )
      })
      .openapi(accountsRoutes.googleChromeScan, (c) =>
        c.json(enrichChromeScan(store, resolveEffectiveChromeDir(store)), 200)
      )
      .openapi(accountsRoutes.googleChromeSync, (c) => {
        const body = c.req.valid("json")
        const raw = scanLocalChrome(resolveEffectiveChromeDir(store))
        if (!raw.localStateFound) {
          return c.json(
            { message: raw.error ?? "无法读取本机 Chrome 配置目录" },
            400
          )
        }
        const selectedSet = body.emails
          ? new Set(body.emails.map((e) => e.toLowerCase()))
          : null
        const toSync = selectedSet
          ? raw.accounts.filter((a) => selectedSet.has(a.email.toLowerCase()))
          : raw.accounts
        const result = store.upsertChromeAccounts(toSync)
        store.markInitialChromeSynced()
        return c.json(
          {
            ...result,
            totalScanned: raw.accounts.length,
            syncedAt: Date.now(),
          },
          200
        )
      })
      // QQ
      .openapi(accountsRoutes.qqList, (c) => {
        const query = c.req.valid("query")
        const q = (query.q ?? "").trim().toLowerCase()
        const all = store.listQqAccounts()
        const stats = store.computeQqStats(all)
        const settings = {
          ...store.getSettings(),
          chromeUserDataDir: resolveEffectiveChromeDir(store),
        }
        const filtered = all.filter((acc) => {
          if (
            query.status &&
            query.status !== "all" &&
            acc.status !== query.status
          )
            return false
          if (
            query.health &&
            query.health !== "all" &&
            acc.keepalive.health !== query.health
          )
            return false
          if (
            query.service &&
            query.service !== "all" &&
            !acc.services.includes(query.service)
          )
            return false
          if (q) {
            const haystack = [
              acc.qqNumber,
              acc.nickname,
              acc.email,
              acc.boundPhone,
              acc.securityNote,
              acc.notes,
              ...acc.tags,
              ...acc.services,
            ]
              .join(" ")
              .toLowerCase()
            if (!haystack.includes(q)) return false
          }
          return true
        })
        return c.json({ accounts: filtered, stats, settings }, 200)
      })
      .openapi(accountsRoutes.qqCreate, (c) => {
        const body = c.req.valid("json")
        try {
          return c.json({ account: store.createQqAccount(body) }, 201)
        } catch (error) {
          if (isUniqueError(error, "qq_number")) {
            return c.json({ message: "该 QQ 号已存在于资产库中" }, 409)
          }
          throw error
        }
      })
      .openapi(accountsRoutes.qqUpdate, (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        try {
          const updated = store.updateQqAccount(id, body)
          if (!updated) return c.json({ message: "未找到对应 QQ 账号" }, 404)
          return c.json({ account: updated }, 200)
        } catch (error) {
          if (isUniqueError(error, "qq_number")) {
            return c.json({ message: "目标 QQ 号已存在，无法重复保存" }, 409)
          }
          throw error
        }
      })
      .openapi(accountsRoutes.qqDelete, (c) => {
        const { id } = c.req.valid("param")
        if (!store.deleteQqAccount(id)) {
          return c.json({ message: "未找到对应 QQ 账号" }, 404)
        }
        return c.json({ message: "已删除 QQ 账号记录" }, 200)
      })
      .openapi(accountsRoutes.qqImport, (c) => {
        const body = c.req.valid("json")
        const { parsed, duplicateInInput, invalid } = parseQqImportLines(
          body.text
        )
        let added = 0
        let skippedExisting = 0
        const defaultServices =
          body.defaultServices.length > 0
            ? body.defaultServices
            : ["QQ 聊天", "QQ 邮箱"]
        for (const row of parsed) {
          if (store.getQqAccountByNumber(row.qqNumber)) {
            skippedExisting += 1
            continue
          }
          store.createQqAccount({
            qqNumber: row.qqNumber,
            nickname: "",
            email: `${row.qqNumber}@qq.com`,
            password: row.password,
            boundPhone: row.boundPhone,
            securityNote: "",
            status: "active",
            services: defaultServices,
            tags: body.defaultTags,
            source: "import",
            initialCheckin: false,
            keepaliveIntervalDays: body.keepaliveIntervalDays,
            notes: row.notes,
          })
          added += 1
        }
        return c.json(
          {
            added,
            skippedExisting,
            duplicateInInput,
            invalidCount: invalid.length,
            invalidSamples: invalid.slice(0, 8),
            total: store.listQqAccounts().length,
          },
          200
        )
      })
      .openapi(accountsRoutes.qqCheckin, (c) => {
        const { id } = c.req.valid("param")
        const body = c.req.valid("json")
        const updated = store.recordQqKeepalive(id, {
          action: "checkin",
          result: "ok",
          detail: body.note || "人工登录确认并完成 QQ 保活打卡",
          status: body.status,
        })
        if (!updated) return c.json({ message: "未找到对应 QQ 账号" }, 404)
        return c.json({ account: updated }, 200)
      })
      .openapi(accountsRoutes.qqBatchCheckin, (c) => {
        const body = c.req.valid("json")
        let updatedCount = 0
        for (const id of body.ids) {
          if (
            store.recordQqKeepalive(id, {
              action: "checkin",
              result: "ok",
              detail: body.note || "批量 QQ 人工保活打卡",
            })
          ) {
            updatedCount += 1
          }
        }
        return c.json(
          {
            message: `已完成 ${updatedCount} 个 QQ 号的保活打卡`,
            updatedCount,
          },
          200
        )
      })
      .openapi(accountsRoutes.qqLogs, (c) => {
        const query = c.req.valid("query")
        const limitRaw = Number.parseInt(query.limit ?? "80", 10)
        return c.json(
          {
            logs: store.listQqLogs({
              accountId: query.accountId || undefined,
              limit: Number.isFinite(limitRaw) ? limitRaw : 80,
            }),
          },
          200
        )
      })
      // 社交与开发平台
      .openapi(accountsRoutes.platformList, (c) => {
        const { platform: rawPlatform } = c.req.valid("param")
        if (!isAccountPlatformId(rawPlatform)) {
          return c.json({ message: "不支持的平台" }, 404)
        }
        const query = c.req.valid("query")
        const q = (query.q ?? "").trim().toLowerCase()
        const all = store.listPlatformAccounts(rawPlatform)
        const stats = store.computePlatformStats(all)
        const settings = {
          ...store.getSettings(),
          chromeUserDataDir: resolveEffectiveChromeDir(store),
        }
        const filtered = all.filter((acc) => {
          if (
            query.status &&
            query.status !== "all" &&
            acc.status !== query.status
          )
            return false
          if (
            query.health &&
            query.health !== "all" &&
            acc.keepalive.health !== query.health
          )
            return false
          if (
            query.service &&
            query.service !== "all" &&
            !acc.services.includes(query.service)
          )
            return false
          if (q) {
            const haystack = [
              acc.handle,
              acc.displayName,
              acc.boundEmail,
              acc.boundPhone,
              acc.securityNote,
              acc.notes,
              ...acc.tags,
              ...acc.services,
            ]
              .join(" ")
              .toLowerCase()
            if (!haystack.includes(q)) return false
          }
          return true
        })
        return c.json(
          { platform: rawPlatform, accounts: filtered, stats, settings },
          200
        )
      })
      .openapi(accountsRoutes.platformCreate, (c) => {
        const { platform: rawPlatform } = c.req.valid("param")
        if (!isAccountPlatformId(rawPlatform)) {
          return c.json({ message: "不支持的平台" }, 404)
        }
        const cfg = getAccountPlatformConfig(rawPlatform)
        const body = c.req.valid("json")
        const normalizedHandle = cfg.normalizeHandle(body.handle)
        const handleErr = cfg.validateHandle(normalizedHandle)
        if (handleErr) return c.json({ message: handleErr }, 400)
        try {
          return c.json(
            {
              account: store.createPlatformAccount(rawPlatform, {
                ...body,
                handle: normalizedHandle,
              }),
            },
            201
          )
        } catch (error) {
          if (isUniqueError(error, "handle_lower")) {
            return c.json(
              { message: `该 ${cfg.name} 账号已存在于资产库中` },
              409
            )
          }
          throw error
        }
      })
      .openapi(accountsRoutes.platformUpdate, (c) => {
        const { platform: rawPlatform, id } = c.req.valid("param")
        if (!isAccountPlatformId(rawPlatform)) {
          return c.json({ message: "不支持的平台" }, 404)
        }
        const cfg = getAccountPlatformConfig(rawPlatform)
        const body = c.req.valid("json")
        let nextPatch = body
        if (body.handle !== undefined) {
          const normalizedHandle = cfg.normalizeHandle(body.handle)
          const handleErr = cfg.validateHandle(normalizedHandle)
          if (handleErr) return c.json({ message: handleErr }, 400)
          nextPatch = { ...body, handle: normalizedHandle }
        }
        try {
          const updated = store.updatePlatformAccount(
            rawPlatform,
            id,
            nextPatch
          )
          if (!updated) {
            return c.json({ message: `未找到对应 ${cfg.name} 账号` }, 404)
          }
          return c.json({ account: updated }, 200)
        } catch (error) {
          if (isUniqueError(error, "handle_lower")) {
            return c.json(
              { message: `目标 ${cfg.name} 账号已存在，无法重复保存` },
              409
            )
          }
          throw error
        }
      })
      .openapi(accountsRoutes.platformDelete, (c) => {
        const { platform: rawPlatform, id } = c.req.valid("param")
        if (!isAccountPlatformId(rawPlatform)) {
          return c.json({ message: "不支持的平台" }, 404)
        }
        const cfg = getAccountPlatformConfig(rawPlatform)
        if (!store.deletePlatformAccount(rawPlatform, id)) {
          return c.json({ message: `未找到对应 ${cfg.name} 账号` }, 404)
        }
        return c.json({ message: `已删除 ${cfg.name} 账号记录` }, 200)
      })
      .openapi(accountsRoutes.platformImport, (c) => {
        const { platform: rawPlatform } = c.req.valid("param")
        if (!isAccountPlatformId(rawPlatform)) {
          return c.json({ message: "不支持的平台" }, 404)
        }
        const body = c.req.valid("json")
        const { parsed, duplicateInInput, invalid } = parsePlatformImportLines(
          rawPlatform,
          body.text
        )
        let added = 0
        let skippedExisting = 0
        for (const row of parsed) {
          if (store.getPlatformAccountByHandle(rawPlatform, row.handle)) {
            skippedExisting += 1
            continue
          }
          store.createPlatformAccount(rawPlatform, {
            handle: row.handle,
            displayName: "",
            boundEmail: row.boundEmail,
            boundPhone: row.boundPhone,
            password: row.password,
            securityNote: "",
            status: "active",
            services: body.defaultServices,
            tags: body.defaultTags,
            source: "import",
            initialCheckin: false,
            keepaliveIntervalDays: body.keepaliveIntervalDays,
            notes: row.notes,
          })
          added += 1
        }
        return c.json(
          {
            added,
            skippedExisting,
            duplicateInInput,
            invalidCount: invalid.length,
            invalidSamples: invalid.slice(0, 8),
            total: store.listPlatformAccounts(rawPlatform).length,
          },
          200
        )
      })
      .openapi(accountsRoutes.platformCheckin, (c) => {
        const { platform: rawPlatform, id } = c.req.valid("param")
        if (!isAccountPlatformId(rawPlatform)) {
          return c.json({ message: "不支持的平台" }, 404)
        }
        const cfg = getAccountPlatformConfig(rawPlatform)
        const body = c.req.valid("json")
        const updated = store.recordPlatformKeepalive(rawPlatform, id, {
          action: "checkin",
          result: "ok",
          detail: body.note || `人工登录确认并完成 ${cfg.name} 保活打卡`,
          status: body.status,
        })
        if (!updated) {
          return c.json({ message: `未找到对应 ${cfg.name} 账号` }, 404)
        }
        return c.json({ account: updated }, 200)
      })
      .openapi(accountsRoutes.platformBatchCheckin, (c) => {
        const { platform: rawPlatform } = c.req.valid("param")
        if (!isAccountPlatformId(rawPlatform)) {
          return c.json({ message: "不支持的平台" }, 404)
        }
        const cfg = getAccountPlatformConfig(rawPlatform)
        const body = c.req.valid("json")
        let updatedCount = 0
        for (const id of body.ids) {
          if (
            store.recordPlatformKeepalive(rawPlatform, id, {
              action: "checkin",
              result: "ok",
              detail: body.note || `批量 ${cfg.name} 人工保活打卡`,
            })
          ) {
            updatedCount += 1
          }
        }
        return c.json(
          {
            message: `已完成 ${updatedCount} 个 ${cfg.name} 账号的保活打卡`,
            updatedCount,
          },
          200
        )
      })
      .openapi(accountsRoutes.platformLogs, (c) => {
        const { platform: rawPlatform } = c.req.valid("param")
        if (!isAccountPlatformId(rawPlatform)) {
          return c.json({ message: "不支持的平台" }, 404)
        }
        const query = c.req.valid("query")
        const limitRaw = Number.parseInt(query.limit ?? "80", 10)
        return c.json(
          {
            logs: store.listPlatformLogs(rawPlatform, {
              accountId: query.accountId || undefined,
              limit: Number.isFinite(limitRaw) ? limitRaw : 80,
            }),
          },
          200
        )
      })
      // 跨主机数据同步
      .openapi(accountsRoutes.syncGet, (c) =>
        c.json(store.buildSyncSnapshot(), 200)
      )
      .openapi(accountsRoutes.syncPut, (c) => {
        const { snapshot, expectedDigest } = c.req.valid("json")
        const result = store.applySyncSnapshot(snapshot, expectedDigest)
        if (!result.ok) {
          if (result.status === 409) {
            return c.json(
              { message: result.message, digest: result.digest },
              409
            )
          }
          return c.json({ message: result.message }, 400)
        }
        return c.json(
          {
            applied: result.applied,
            previousDigest: result.previousDigest,
            digest: result.digest,
            googleCount: result.googleCount,
            qqCount: result.qqCount,
            platformCount: result.platformCount,
          },
          200
        )
      })
  )
}
