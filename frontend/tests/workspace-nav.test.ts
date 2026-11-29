import test from "node:test";
import assert from "node:assert/strict";
import {
  getVisiblePortalCards,
  PORTAL_CARD_CONFIGS,
  POS_SIDEBAR_TABS,
  KDS_SIDEBAR_TABS,
  ORDER_TAKING_SIDEBAR_TABS,
} from "../src/lib/workspace-nav.ts";
import { getAccessibleWorkspaces } from "../src/lib/auth-routing.ts";

test("Portal cards exclude public /menu card and include /order-taking when authorized", () => {
  assert.equal(
    PORTAL_CARD_CONFIGS.some((card) => card.href === "/menu"),
    false
  );

  const adminAccessible = getAccessibleWorkspaces({ roleName: "ADMIN" });
  const adminCards = getVisiblePortalCards(adminAccessible);
  assert.deepEqual(
    adminCards.map((c) => c.href),
    ["/admin", "/pos", "/kds", "/order-taking"]
  );

  const waiterAccessible = getAccessibleWorkspaces({
    roleName: "WAITER",
    permissions: ["ORDER_TAKING_ACCESS"],
  });
  const waiterCards = getVisiblePortalCards(waiterAccessible);
  assert.deepEqual(
    waiterCards.map((c) => c.href),
    ["/order-taking"]
  );
});

test("POS, KDS, and OrderTaking sidebars contain only internal workspace tabs", () => {
  assert.deepEqual(
    POS_SIDEBAR_TABS.map((t) => t.id),
    ["tables", "history"]
  );
  assert.deepEqual(
    KDS_SIDEBAR_TABS.map((t) => t.id),
    ["tasks", "inventory"]
  );
  assert.deepEqual(
    ORDER_TAKING_SIDEBAR_TABS.map((t) => t.id),
    ["tables"]
  );
});
