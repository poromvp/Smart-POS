const AUTH_URL = process.env.E2E_AUTH_URL || "http://localhost:8081";
const CATALOG_URL = process.env.E2E_CATALOG_URL || "http://localhost:8082";
const SALES_URL = process.env.E2E_SALES_URL || "http://localhost:8083";
const GATEWAY_URL = process.env.E2E_GATEWAY_URL || "http://localhost:8088";
const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:3000";

const TARGETS = [
  { name: "auth-service", url: `${AUTH_URL}/actuator/health` },
  { name: "catalog-inventory-service", url: `${CATALOG_URL}/actuator/health` },
  { name: "sales-service", url: `${SALES_URL}/actuator/health` },
  { name: "api-gateway", url: `${GATEWAY_URL}/actuator/health` },
  { name: "frontend", url: `${BASE_URL}/login` },
];

const timeoutMs = Number(process.env.STACK_WAIT_TIMEOUT_MS || 120_000);
const start = Date.now();

async function isHealthy(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  const pending = new Map(TARGETS.map((t) => [t.name, t.url]));

  while (pending.size > 0) {
    for (const [name, url] of Array.from(pending.entries())) {
      if (await isHealthy(url)) {
        console.log(`[READY] ${name} (${url})`);
        pending.delete(name);
      }
    }
    if (pending.size === 0) {
      console.log("[ALL SERVICES READY]");
      return;
    }
    if (Date.now() - start > timeoutMs) {
      const remaining = Array.from(pending.entries())
        .map(([n, u]) => `${n} (${u})`)
        .join(", ");
      console.error(`[TIMEOUT] Waiting for services timed out after ${timeoutMs}ms: ${remaining}`);
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

main();
