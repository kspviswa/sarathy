import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const STATIC = join(ROOT, "../sarathy/channels/dashboard/static");
const OUT = "/home/kspviswa/.sarathy/workspace/jobs/results/197-shots";
const PORT = Number(process.env.VERIFY197_PORT || 5187);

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

const DIAGRAM = ["graph TD", "  A[Prose] --> B[Diagram]", "  B --> C[Widget]"].join("\n");
const WIDGET = [
  "```openui-lang",
  "root = Stack([card])",
  "card = Card([t, tbl])",
  't = TextContent("Consult widget is live")',
  "tbl = Table([c1, c2])",
  'c1 = Col("Region", ["eu-west-1"])',
  'c2 = Col("Replicas", ["3"])',
  "```",
].join("\n");
const CONSULT_ANSWER = [
  "## What it means for you",
  "",
  "The exit sequence is diagrammed below.",
  "",
  "```mermaid",
  DIAGRAM,
  "```",
  "",
  WIDGET,
].join("\n");
const CHAT_ANSWER = ["Here is the flow.", "", "```mermaid", DIAGRAM, "```"].join("\n");
const ASK_ANSWER = ["Ask draws the same flow.", "", "```mermaid", DIAGRAM, "```"].join("\n");

const THREADS = [
  {
    key: "consult:cross-border-tax/2027-departure",
    persona: "cross-border-tax",
    case_id: "2027-departure",
    topic: "Canada departure",
    updated_at: "2026-11-30T10:00:00Z",
    messageCount: 1,
    preview: "What are the exit steps?",
    case: { case_id: "2027-departure", title: "Canada departure", status: "open" },
  },
];
const GROUPS = [
  {
    persona: "cross-border-tax",
    personaMeta: { name: "Cross-Border Tax", class: "advisor", icon: "receipt" },
    threads: THREADS,
  },
];

mkdirSync(OUT, { recursive: true });

function serveStatic() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
      let pathname = decodeURIComponent(url.pathname);
      if (["/", "/dashboard", "/dashboard/"].includes(pathname)) pathname = "/index.html";
      if (["/mobile", "/mobile/", "/dashboard/mobile"].includes(pathname)) pathname = "/mobile.html";
      if (pathname.startsWith("/dashboard/")) pathname = pathname.slice("/dashboard".length);
      const filePath = join(STATIC, pathname.replace(/^\//, ""));
      if (!filePath.startsWith(STATIC) || !existsSync(filePath) || !statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream" });
      res.end(readFileSync(filePath));
    });
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

function json(route, payload, status = 200) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(payload) });
}

async function installApiMocks(page) {
  await page.route("**/api/**", async (route) => {
    const method = route.request().method();
    const url = new URL(route.request().url());
    const path = url.pathname;

    if (path.endsWith("/api/auth/me")) {
      return json(route, { deviceId: "verify197", deviceName: "verify197", version: "0.0.0-verify" });
    }
    if (path.endsWith("/api/commands")) return json(route, { commands: [] });
    if (path.endsWith("/api/sessions")) {
      return json(route, {
        sessions: [
          {
            key: "dashboard:console",
            topic: "Flow check",
            preview: "Show me the flow",
            messageCount: 2,
            channel: "dashboard",
            updated_at: "2026-11-30T10:00:00Z",
          },
        ],
      });
    }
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
    if (path.endsWith("/api/personas")) return json(route, { personas: [] });
    if (path.endsWith("/api/consult/threads")) return json(route, { threads: THREADS, groups: GROUPS });
    if (path.endsWith("/api/consult/case")) {
      return json(route, {
        case: THREADS[0].case,
        advice: ["4142-verified-brief.md"],
        sourcesCount: 1,
        casePath: "personas/cross-border-tax/cases/2027-departure",
        artifacts: [],
        job: null,
      });
    }
    if (path.endsWith("/api/workspace/file")) {
      const target = url.searchParams.get("path") || "";
      if (target.endsWith("/answer.md")) return json(route, { path: target, content: CONSULT_ANSWER });
      if (target.endsWith("/sources.jsonl")) {
        return json(route, {
          path: target,
          content: JSON.stringify({ id: "S1", title: "Tax authority", url: "https://example.com/tax" }),
        });
      }
      return json(route, { path: target, content: "" });
    }
    if (path.endsWith("/api/session")) {
      const key = url.searchParams.get("key") || "";
      const messages = key.startsWith("consult:")
        ? [
            { role: "user", content: "What are the exit steps?" },
            { role: "assistant", content: "The brief is filed." },
          ]
        : [
            { role: "user", content: "Show me the flow" },
            { role: "assistant", content: CHAT_ANSWER },
          ];
      return json(route, { key: key || "dashboard:console", createdAt: "", messages });
    }
    if (path.endsWith("/api/ask/threads")) return json(route, { threads: [] });
    if (path.endsWith("/api/ask/groups")) return json(route, { groups: [] });
    if (path.endsWith("/api/ask") && method === "POST") {
      const frames = [
        { type: "init" },
        { type: "phase", data: { phase: "answering" } },
        { type: "response", data: "Ask draws the same flow.\n\n" },
        { type: "response", data: "```mermaid\n" },
        { type: "response", data: `${DIAGRAM}\n` },
        { type: "response", data: "```" },
        {
          type: "usage",
          data: { tokensIn: 10, tokensOut: 20, iterations: 1, latencyMs: 5, sources: 0 },
        },
        { type: "done" },
      ];
      return route.fulfill({
        status: 200,
        contentType: "application/x-ndjson",
        body: `${frames.map((frame) => JSON.stringify(frame)).join("\n")}\n`,
      });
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
    if (path.endsWith("/api/push/key")) return json(route, { publicKey: "test", available: false });
    return json(route, { ok: true });
  });
  await page.route("**/ws**", (route) => route.abort());
}

async function seed(page, theme) {
  await page.addInitScript((value) => {
    localStorage.setItem("sarathy_token", "verify197-token");
    localStorage.setItem("sarathy_theme", value);
  }, theme);
}

async function overflow(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
}

async function shot(page, name, target, full = true) {
  const file = join(OUT, name);
  if (target) {
    await page.locator(target).screenshot({ path: file });
  } else {
    await page.screenshot({ path: file, fullPage: full });
  }
  return file;
}

async function runShell(browser, { name, url, viewport, isMobile, theme }) {
  const context = await browser.newContext({
    viewport,
    hasTouch: isMobile,
    isMobile,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const errors = [];
  const consoles = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => consoles.push(`${message.type()}: ${message.text()}`));
  await seed(page, theme);
  await installApiMocks(page);
  await page.goto(url, { waitUntil: "networkidle" });

  const navId = isMobile ? "mobile-tab-chat" : "nav-chat";
  await page.waitForSelector(isMobile ? '[data-testid="mobile-chat"]' : '[data-testid="chat-view"]');
  const chatDiagram = page.locator('[data-testid="chat-view"] [data-testid="mermaid-diagram"] svg, [data-testid="mobile-chat"] [data-testid="mermaid-diagram"] svg').first();
  try {
    await chatDiagram.waitFor({ state: "visible", timeout: 20000 });
  } catch (error) {
    console.error(JSON.stringify({
      name,
      errors,
      consoles,
      diagramCount: await page.locator('[data-testid="mermaid-diagram"]').count(),
      bodyText: (await page.locator("body").innerText()).slice(0, 4000),
    }, null, 2));
    throw error;
  }
  const chatSvgCount = await page.locator('[data-testid="mermaid-diagram"] svg').count();
  const chatOverflow = await overflow(page);
  assert.ok(chatOverflow.scrollWidth <= chatOverflow.viewportWidth + 1, `${name} chat overflow`);
  await shot(page, `${name}-${theme}-chat.png`);
  await shot(page, `${name}-${theme}-chat-diagram.png`, '[data-testid="mermaid-diagram"]');

  await page.getByTestId(isMobile ? "mobile-tab-ask" : "nav-ask").click();
  await page.waitForSelector('[data-testid="ask-query"]');
  await page.getByTestId("ask-query").fill("Show me the flow");
  await page.getByTestId("ask-submit").click();
  const askDiagram = page.locator('[data-testid="ask-answer"] [data-testid="mermaid-diagram"] svg').first();
  await askDiagram.waitFor({ state: "visible", timeout: 20000 });
  const askOverflow = await overflow(page);
  assert.ok(askOverflow.scrollWidth <= askOverflow.viewportWidth + 1, `${name} ask overflow`);
  await shot(page, `${name}-${theme}-ask.png`);
  await shot(page, `${name}-${theme}-ask-diagram.png`, '[data-testid="ask-answer"]');

  await page.getByTestId(isMobile ? "mobile-tab-consult" : "nav-consult").click();
  await page.waitForSelector('[data-testid="consult-thread-list"]');
  await page.getByTestId("consult-thread").first().click();
  const consultDiagram = page.locator('[data-testid="consult-answer-markdown"] [data-testid="mermaid-diagram"] svg').first();
  try {
    await consultDiagram.waitFor({ state: "visible", timeout: 20000 });
  } catch (error) {
    console.error(JSON.stringify({
      name,
      errors,
      consoles,
      answerPresent: await page.locator('[data-testid="consult-answer-markdown"]').count(),
      diagramCount: await page.locator('[data-testid="mermaid-diagram"]').count(),
      bodyText: (await page.locator("body").innerText()).slice(0, 6000),
    }, null, 2));
    throw error;
  }
  await page.locator('[data-testid="consult-answer-block"] [data-testid="ui-block"]').waitFor({ state: "visible", timeout: 20000 });
  const widgetText = await page.getByTestId("consult-answer-block").textContent();
  assert.match(widgetText ?? "", /Consult widget is live/);
  const citationCount = await page.getByTestId("consult-answer-markdown").locator("a[data-testid^='consult-citation-']").count();
  const diagramCount = await page.locator('[data-testid="mermaid-diagram"] svg').count();
  const consultOverflow = await overflow(page);
  assert.ok(consultOverflow.scrollWidth <= consultOverflow.viewportWidth + 1, `${name} consult overflow`);
  await shot(page, `${name}-${theme}-consult.png`);
  await shot(page, `${name}-${theme}-consult-answer.png`, '[data-testid="consult-answer"]');

  const result = {
    name,
    theme,
    viewport,
    chatSvgCount,
    askDiagramVisible: true,
    consultDiagramVisible: true,
    consultWidgetVisible: true,
    citationCount,
    diagramCount,
    chatOverflow,
    askOverflow,
    consultOverflow,
    pageErrors: errors,
  };
  assert.deepEqual(errors, [], `${name} page errors`);
  await context.close();
  return result;
}

const measurements = { note: "Real built index.html / mobile.html served privately; gateway untouched." };
const server = await serveStatic();
const browser = await chromium.launch({ headless: true });
try {
  const cases = [
    ["desktop-1440-light", `http://127.0.0.1:${PORT}/index.html`, { width: 1440, height: 900 }, false, "light"],
    ["desktop-1440-dark", `http://127.0.0.1:${PORT}/index.html`, { width: 1440, height: 900 }, false, "dark"],
    ["mobile-390-light", `http://127.0.0.1:${PORT}/mobile.html?view=mobile`, { width: 390, height: 844 }, true, "light"],
    ["mobile-390-dark", `http://127.0.0.1:${PORT}/mobile.html?view=mobile`, { width: 390, height: 844 }, true, "dark"],
    ["mobile-320-light", `http://127.0.0.1:${PORT}/mobile.html?view=mobile`, { width: 320, height: 700 }, true, "light"],
  ];
  for (const [name, url, viewport, isMobile, theme] of cases) {
    measurements[name] = await runShell(browser, { name, url, viewport, isMobile, theme });
  }
} finally {
  await browser.close();
  server.close();
}

writeFileSync(join(OUT, "measurements.json"), JSON.stringify(measurements, null, 2));
console.log(JSON.stringify(measurements, null, 2));
