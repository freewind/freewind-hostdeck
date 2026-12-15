import { createDomainApp } from "@server/common/hono"
import { firewallRoutes } from "@shared/api-contract/routes/firewall"
import { describeError } from "@shared/format"
import {
  addFirewallRule,
  collectFirewall,
  deleteFirewallRule,
  reloadFirewall,
  toggleFirewall,
} from "./service"

export const createFirewallApp = () =>
  createDomainApp()
    .openapi(firewallRoutes.overview, async (c) => {
      try {
        return c.json(await collectFirewall(), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 500)
      }
    })
    .openapi(firewallRoutes.toggle, async (c) => {
      try {
        return c.json(await toggleFirewall(c.req.valid("json")), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
    .openapi(firewallRoutes.addRule, async (c) => {
      try {
        return c.json(await addFirewallRule(c.req.valid("json")), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
    .openapi(firewallRoutes.deleteRule, async (c) => {
      try {
        return c.json(await deleteFirewallRule(c.req.valid("json")), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
    .openapi(firewallRoutes.reload, async (c) => {
      try {
        return c.json(await reloadFirewall(), 200)
      } catch (error) {
        return c.json({ message: describeError(error) }, 400)
      }
    })
