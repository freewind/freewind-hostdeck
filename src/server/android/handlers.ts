import {
  type AppEnv,
  createDomainApp,
  respondPublicError,
} from "@server/common/hono"
import { publicSystemError } from "@server/common/public-error"
import { androidRoutes } from "@shared/api-contract/routes/android"
import type { Context } from "hono"
import {
  createQuickAction,
  deleteQuickAction,
  listQuickActionRuns,
  listQuickActions,
  triggerQuickAction,
  updateQuickAction,
} from "./actions-service"
import {
  captureAdbScreenshot,
  executeAdbShell,
  installAdbApk,
  listAdbPackages,
  performAdbConnection,
  performAdbControl,
  performAdbPackageAction,
  readAdbDeviceInfo,
  readAdbDevices,
  readAdbLogcat,
  transferAdbFile,
  uninstallAdbPackagesBatch,
} from "./adb-service"
import { readAdbDeviceFingerprint } from "./fingerprint-service"
import {
  readAndroidImeStatus,
  sendAndroidImeInput,
  switchAndroidIme,
} from "./ime-service"
import {
  launchScrcpySession,
  readScrcpyLogs,
  readScrcpyStatus,
  stopScrcpySessions,
} from "./scrcpy-service"
import {
  createAvd,
  launchRedroidScrcpy,
  performAvdAction,
  performRedroidContainerAction,
  performRedroidVmAction,
  readAndroidOverview,
  readAvdLogs,
  readAvdsList,
  readRedroidLogs,
  readRedroidStatus,
  setRedroidVmAutoStart,
  startRedroidContainer,
  updateRedroidContainerRestartPolicy,
} from "./service"

const failRead = (c: Context<AppEnv>, error: unknown) => {
  const mapped = publicSystemError(error)
  switch (mapped.status) {
    case 400:
      return c.json(mapped.body, 400)
    case 403:
      return c.json(mapped.body, 403)
    case 404:
      return c.json(mapped.body, 404)
    case 409:
    case 500:
      return c.json(mapped.body, 500)
  }
}

export const createAndroidApp = () =>
  createDomainApp()
    .openapi(androidRoutes.getAndroidOverview, async (c) => {
      try {
        return c.json(await readAndroidOverview(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.listAndroidAdbDevices, async (c) => {
      try {
        return c.json(await readAdbDevices(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidAdbDeviceInfo, async (c) => {
      const { serial } = c.req.valid("query")
      try {
        return c.json(await readAdbDeviceInfo(serial), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidAdbFingerprint, async (c) => {
      const { serial } = c.req.valid("query")
      try {
        return c.json(await readAdbDeviceFingerprint(serial), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.actOnAndroidAdbConnection, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performAdbConnection(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.runAndroidAdbShell, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await executeAdbShell(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.controlAndroidAdbDevice, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performAdbControl(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.captureAndroidAdbScreenshot, async (c) => {
      const { serial } = c.req.valid("query")
      try {
        return c.json(await captureAdbScreenshot(serial), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.listAndroidAdbPackages, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await listAdbPackages(query), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.actOnAndroidAdbPackage, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performAdbPackageAction(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.uninstallAndroidAdbPackagesBatch, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await uninstallAdbPackagesBatch(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.installAndroidAdbApk, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await installAdbApk(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.readAndroidAdbLogcat, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await readAdbLogcat(query), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.transferAndroidAdbFile, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await transferAdbFile(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidScrcpyStatus, async (c) => {
      try {
        return c.json(await readScrcpyStatus(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.startAndroidScrcpy, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await launchScrcpySession(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.stopAndroidScrcpy, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await stopScrcpySessions(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidScrcpyLogs, async (c) => {
      const { target, lines } = c.req.valid("query")
      try {
        return c.json(readScrcpyLogs(target, lines), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.listAndroidAvds, async (c) => {
      try {
        return c.json(await readAvdsList(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.createAndroidAvd, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await createAvd(body), 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.actOnAndroidAvd, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performAvdAction(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidAvdLogs, async (c) => {
      const { name, lines } = c.req.valid("query")
      try {
        return c.json(readAvdLogs(name, lines), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidRedroid, async (c) => {
      try {
        return c.json(await readRedroidStatus(), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.actOnAndroidRedroidVm, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performRedroidVmAction(body.action), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.updateAndroidRedroidVmAutoStart, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await setRedroidVmAutoStart(body.enabled), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.startAndroidRedroidContainer, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await startRedroidContainer(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.updateAndroidRedroidRestartPolicy, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(
          await updateRedroidContainerRestartPolicy(
            body.id,
            body.restartPolicy
          ),
          200
        )
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.actOnAndroidRedroidContainer, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await performRedroidContainerAction(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.viewAndroidRedroidContainer, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await launchRedroidScrcpy(body.id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidRedroidLogs, async (c) => {
      const { id, lines } = c.req.valid("query")
      try {
        return c.json(await readRedroidLogs(id, lines), 200)
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.listAndroidQuickActionRuns, (c) => {
      const { limit } = c.req.valid("query")
      try {
        return c.json(
          { sampledAt: Date.now(), runs: listQuickActionRuns(limit) },
          200
        )
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.listAndroidQuickActions, (c) => {
      try {
        return c.json(
          { sampledAt: Date.now(), actions: listQuickActions() },
          200
        )
      } catch (error) {
        return failRead(c, error)
      }
    })
    .openapi(androidRoutes.createAndroidQuickAction, (c) => {
      const body = c.req.valid("json")
      try {
        return c.json({ action: createQuickAction(body) }, 201)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.updateAndroidQuickAction, (c) => {
      const { id } = c.req.valid("param")
      const body = c.req.valid("json")
      try {
        return c.json({ action: updateQuickAction(id, body) }, 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.deleteAndroidQuickAction, (c) => {
      const { id } = c.req.valid("param")
      try {
        return c.json(deleteQuickAction(id), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.runAndroidQuickAction, (c) => {
      const { id } = c.req.valid("param")
      try {
        return c.json({ run: triggerQuickAction(id) }, 202)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.getAndroidAgentImeStatus, async (c) => {
      const query = c.req.valid("query")
      try {
        return c.json(await readAndroidImeStatus(query), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.switchAndroidAgentIme, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await switchAndroidIme(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
    .openapi(androidRoutes.sendAndroidAgentImeInput, async (c) => {
      const body = c.req.valid("json")
      try {
        return c.json(await sendAndroidImeInput(body), 200)
      } catch (error) {
        return respondPublicError(c, error)
      }
    })
