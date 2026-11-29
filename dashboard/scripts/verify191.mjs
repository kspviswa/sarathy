/**
 * Job 191 — Playwright verification against the REAL built dashboard shell.
 *
 * Serves sarathy/channels/dashboard/static/ on a private port, mocks REST/WS,
 * and writes screenshots + measurements into dashboard/artifacts/191/.
 * It never touches or restarts the live gateway.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STATIC = join(ROOT, "../sarathy/channels/dashboard/static");
const OUT = join(ROOT, "artifacts", "191");
const PORT = Number(process.env.VERIFY191_PORT || 5181);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

const PERSONAS = [
  {
    slug: "career-coach",
    name: "Career Coach",
    class: "advisor",
    icon: "compass",
    tone: "Candid, warm but unsentimental.",
    citation: "optional",
    caseCount: 1,
  },
  {
    slug: "cross-border-tax",
    name: "Cross-Border Tax",
    class: "advisor",
    icon: "receipt",
    tone: "Precise and dry.",
    citation: "required",
    caseCount: 1,
  },
  {
    slug: "family-doctor",
    name: "Family Doctor",
    class: "advisor",
    icon: "stethoscope",
    tone: "Calm, plain-spoken, unhurried.",
    citation: "required",
    caseCount: 1,
  },
  {
    slug: "head-hunter",
    name: "Head Hunter",
    class: "campaign",
    icon: "briefcase",
    tone: "Brisk, commercial, evidence-first.",
    citation: "required",
    caseCount: 1,
  },
  {
    slug: "wealth-manager",
    name: "Wealth Manager",
    class: "advisor",
    icon: "trending-up",
    tone: "Direct, numerate, allergic to optimism.",
    citation: "required",
    caseCount: 0,
  },
];

const THREADS = [
  {
    key: "consult:cross-border-tax/2027-departure",
    persona: "cross-border-tax",
    case_id: "2027-departure",
    topic: "Canada departure",
    updated_at: "2026-11-29T10:00:00Z",
    messageCount: 2,
    preview: "What are the exit steps?",
    case: { case_id: "2027-departure", title: "Canada departure", status: "open" },
  },
  {
    key: "consult:wealth-manager/housing",
    persona: "wealth-manager",
    case_id: "housing",
    topic: "Housing decision",
    updated_at: "2026-11-28T10:00:00Z",
    messageCount: 1,
    preview: "When should I sell?",
    case: null,
  },
];

const GROUPS = [
  {
    persona: "cross-border-tax",
    personaMeta: { name: "Cross-Border Tax", class: "advisor", icon: "receipt" },
    threads: [THREADS[0]],
  },
  {
    persona: "wealth-manager",
    personaMeta: { name: "Wealth Manager", class: "advisor", icon: "trending-up" },
    threads: [THREADS[1]],
  },
];

mkdirSync(OUT, { recursive: true });

function serveStatic() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
      let pathname = decodeURIComponent(url.pathname);
      if (["/", "/dashboard", "/dashboard/"].includes(pathname)) {
        pathname = "/index.html";
      }
      if (["/mobile", "/mobile/", "/dashboard/mobile"].includes(pathname)) {
        pathname = "/mobile.html";
      }
      if (pathname.startsWith("/dashboard/")) {
        pathname = pathname.slice("/dashboard".length);
      }
      const filePath = join(STATIC, pathname.replace(/^\//, ""));
      if (!filePath.startsWith(STATIC) || !existsSync(filePath) || !statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": MIME[extname(filePath)] || "application/octet-stream",
      });
      res.end(readFileSync(filePath));
    });
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

function json(route, payload, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(payload),
  });
}

async function installApiMocks(page, calls) {
  await page.route("**/api/**", async (route) => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname;
    calls.push({ method, path });
    if (path.endsWith("/api/auth/me")) {
      return json(route, {
        deviceId: "verify191",
        deviceName: "verify191",
        version: "0.0.0-verify",
      });
    }
    if (path.endsWith("/api/commands")) return json(route, { commands: [] });
    if (path.endsWith("/api/sessions")) return json(route, { sessions: [] });
    if (path.endsWith("/api/session/footer")) {
      return json(route, {
        sessionKey: "dashboard:console",
        tokens: 0,
        tokensPerSec: 0,
        cost: null,
        topic: null,
        contextUsedTokens: null,
        contextLength: null,
        contextPct: null,
        model: null,
        provider: null,
        messageCount: 0,
      });
    }
    if (path.endsWith("/api/personas")) return json(route, { personas: PERSONAS });
    if (path.endsWith("/api/consult/threads")) {
      return json(route, { threads: THREADS, groups: GROUPS });
    }
    if (path.endsWith("/api/consult/case")) {
      return json(route, {
        case: null,
        advice: [],
        sourcesCount: 0,
        casePath: "personas/cross-border-tax/cases/2027-departure",
      });
    }
    if (path.endsWith("/api/session")) {
      return json(route, { key: "dashboard:console", createdAt: "", messages: [] });
    }
    if (path.includes("/api/notifications")) return json(route, { enabled: false });
    if (path.endsWith("/api/devices")) return json(route, { devices: [] });
    if (path.endsWith("/api/status")) {
      return json(route, {
        version: "0.0.0-verify",
        gateway: { running: true },
        channels: [],
        dashboard: { host: "127.0.0.1", port: PORT, streaming: true, pairingKeyCount: 0 },
      });
    }
    if (path.endsWith("/api/config")) return json(route, {});
    if (path.endsWith("/api/providers")) return json(route, { providers: [], active: "" });
    if (path.endsWith("/api/modalities")) {
      return json(route, {
        main: { provider: "", model: "" },
        local: { provider: "", model: "" },
        image: { provider: "", model: "" },
        active: "",
      });
    }
    if (path.includes("/api/usage")) return json(route, { available: false });
    if (path.endsWith("/api/push/key")) {
      return json(route, { publicKey: "test", available: false });
    }
    return json(route, { ok: true });
  });
  await page.route("**/ws**", (route) => route.abort());
}

async function seedAuth(page) {
  await page.addInitScript(() => {
    localStorage.setItem("sarathy_token", "verify191-token");
  });
}

async function runShell(browser, { name, url, viewport, isMobile }) {
  const context = await browser.newContext({ viewport, hasTouch: isMobile });
  const page = await context.newPage();
  const calls = [];
  await seedAuth(page);
  await installApiMocks(page, calls);
  await page.goto(url, { waitUntil: "networkidle" });

  const navId = isMobile ? "mobile-tab-consult" : "nav-consult";
  await page.getByTestId(navId).click();
  await page.waitForSelector('[data-testid="consult-thread-list"]');

  const chipText = await page.getByTestId("consult-thread-persona").first().textContent();
  const headerText = await page.getByTestId("consult-persona-header").first().textContent();
  assert.match(chipText ?? "", /Cross-Border Tax/);
  assert.match(headerText ?? "", /Cross-Border Tax/);
  assert.match(headerText ?? "", /1 case/);
  const rowsBefore = await page.getByTestId("consult-thread").count();
  assert.equal(rowsBefore, 2);

  const overflow = await page.evaluate(() => {
    const badge = document.querySelector('[data-testid="consult-thread-persona"]');
    const row = document.querySelector('[data-testid="consult-thread"]');
    if (!badge || !row) return null;
    const badgeRect = badge.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    return {
      badgeRight: Math.round(badgeRect.right),
      rowRight: Math.round(rowRect.right),
      viewportWidth: window.innerWidth,
    };
  });
  assert.ok(overflow);
  assert.ok(overflow.badgeRight <= overflow.rowRight + 1);
  assert.ok(overflow.badgeRight <= overflow.viewportWidth);

  await page.screenshot({ path: join(OUT, `${name}-consult.png`) });

  await page.getByTestId("consult-new").click();
  await page.waitForSelector('[data-testid="persona-picker"]');
  await page.waitForSelector('[data-testid="persona-option"]');
  const optionCount = await page.getByTestId("persona-option").count();
  assert.equal(optionCount, 5);
  assert.ok(
    await page.locator('[data-testid="persona-option"][data-slug="wealth-manager"]').count(),
  );
  await page.screenshot({ path: join(OUT, `${name}-picker.png`) });

  await page.locator('[data-testid="persona-option"][data-slug="wealth-manager"]').click();
  await page.waitForSelector(
    isMobile ? '[data-testid="mobile-chat"]' : '[data-testid="chat-view"]',
  );
  assert.equal(await page.locator('[data-testid="persona-picker"]').count(), 0);
  const draft = await page.locator("[data-chat-composer]").inputValue();
  assert.match(draft, /Wealth Manager/);
  assert.match(draft, /wealth-manager/);
  await page.screenshot({ path: join(OUT, `${name}-after-choice.png`) });

  await page.getByTestId(navId).click();
  await page.waitForSelector('[data-testid="consult-thread-list"]');
  assert.equal(await page.getByTestId("consult-thread").count(), rowsBefore);
  const writeCalls = calls.filter(
    (call) =>
      call.method !== "GET" &&
      (/chat|consult|session\/new/.test(call.path)),
  );
  assert.deepEqual(writeCalls, []);

  const result = {
    chipText: chipText?.trim(),
    headerText: headerText?.trim(),
    overflow,
    optionCount,
    draft,
    rowsBefore,
    rowsAfter: rowsBefore,
    writeCalls,
    apiCalls: calls.length,
  };
  await context.close();
  return result;
}

const measurements = {
  note: "Real built index.html / mobile.html served privately; gateway untouched.",
};

const server = await serveStatic();
const browser = await chromium.launch({ headless: true });
try {
  measurements.desktop1440 = await runShell(browser, {
    name: "desktop-1440",
    url: `http://127.0.0.1:${PORT}/index.html`,
    viewport: { width: 1440, height: 900 },
    isMobile: false,
  });
  measurements.mobile390 = await runShell(browser, {
    name: "mobile-390",
    url: `http://127.0.0.1:${PORT}/mobile.html?view=mobile`,
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });
  measurements.mobile320 = await runShell(browser, {
    name: "mobile-320",
    url: `http://127.0.0.1:${PORT}/mobile.html?view=mobile`,
    viewport: { width: 320, height: 700 },
    isMobile: true,
  });
} finally {
  await browser.close();
  server.close();
}

writeFileSync(join(OUT, "measurements.json"), JSON.stringify(measurements, null, 2));
console.log("wrote", join(OUT, "measurements.json"));
console.log(JSON.stringify(measurements, null, 2));
