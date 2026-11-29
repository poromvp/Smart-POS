import fs from "fs";
import { request } from "@playwright/test";
import {
  AUTH_DIR,
  AUTH_URL,
  BASE_URL,
  CATALOG_URL,
  GATEWAY_URL,
  SALES_URL,
  SEED_USERS,
  getAuthFilePath,
  type RoleKey,
} from "./fixtures/constants";
import { clearActiveOrdersForTables, loginViaGateway } from "./fixtures/apiHelper";

async function waitForUrl(url: string, label: string, timeoutMs = 90_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

export default async function globalSetup(): Promise<void> {
  fs.mkdirSync(AUTH_DIR, { recursive: true });

  await Promise.all([
    waitForUrl(`${AUTH_URL}/actuator/health`, "auth-service"),
    waitForUrl(`${CATALOG_URL}/actuator/health`, "catalog-inventory-service"),
    waitForUrl(`${SALES_URL}/actuator/health`, "sales-service"),
    waitForUrl(`${GATEWAY_URL}/actuator/health`, "api-gateway"),
    waitForUrl(`${BASE_URL}/login`, "frontend"),
  ]);

  const roles: RoleKey[] = ["admin", "manager", "cashier", "chef", "waiter", "parttime"];

  for (const role of roles) {
    const cred = SEED_USERS[role];
    const apiContext = await request.newContext({ baseURL: BASE_URL });
    try {
      const res = await apiContext.post("/api/auth/login", {
        data: { username: cred.username, password: cred.password },
      });
      if (!res.ok()) {
        throw new Error(
          `globalSetup login failed for ${cred.username}: ${res.status()} ${await res.text()}`
        );
      }
      await apiContext.storageState({ path: getAuthFilePath(role) });
    } finally {
      await apiContext.dispose();
    }
  }

  // Clean up any leftover active orders on E2E test tables (keep seed demo tables 1, 2, 3, 5, 8 intact)
  const cleanupCtx = await request.newContext({ baseURL: BASE_URL });
  try {
    const adminToken = await loginViaGateway(
      cleanupCtx,
      SEED_USERS.admin.username,
      SEED_USERS.admin.password
    );
    await clearActiveOrdersForTables(
      cleanupCtx,
      adminToken,
      [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]
    );
  } finally {
    await cleanupCtx.dispose();
  }
}
