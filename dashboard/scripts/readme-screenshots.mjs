import { spawn } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const dashboard = path.resolve(here, "..");
const repoRoot = path.resolve(dashboard, "..");
const outDir = path.join(repoRoot, "docs", "screenshots", "readme");
const rawDir = path.join(os.tmpdir(), `sarathy-readme-shots-${process.pid}`);
const port = 5180;
const base = `http://127.0.0.1:${port}`;
const token = "readme-synthetic";
const sessionKey = "dashboard:console";
const now = Date.now();
const ago = (minutes) => new Date(now - minutes * 60_000).toISOString();
const forbidden = ["Viyaan", "kspviswa", "5878545507", "Viswa", "dashboard:console"];

const messages = [
  { role: "user", content: "What can you help me with today?" },
  {
    role: "assistant",
    content:
      "I can help with three kinds of work:\n\n- **Chat and tools** — read files, run commands, and search the web.\n- **Memory and jobs** — keep notes and track longer tasks.\n- **Voice and channels** — talk from the dashboard, Telegram, Discord, or email.\n\nWhat would you like to start with?",
  },
];

const jobTitles = [
  "Draft quarterly release notes",
  "Review accessibility checklist",
  "Refresh example workspace docs",
  "Compare two note-taking workflows",
  "Tidy the sample project index",
];

const jobs = [
  {
    id: 2401,
    kind: "task",
    title: jobTitles[0],
    status: "running",
    repo: null,
    model: "local-model",
    spec_path: null,
    result_path: null,
    meta: null,
    created_at: ago(24),
    updated_at: ago(8),
    closed_at: null,
    event_count: 12,
    last_event: {
      ts: ago(8),
      event_type: "progress",
      level: "info",
      message: "Summarizing merged changes",
    },
    stalled: false,
  },
  {
    id: 2400,
    kind: "task",
    title: jobTitles[1],
    status: "planned",
    repo: null,
    model: "local-model",
    spec_path: null,
    result_path: null,
    meta: null,
    created_at: ago(52),
    updated_at: ago(34),
    closed_at: null,
    event_count: 1,
    last_event: {
      ts: ago(34),
      event_type: "queued",
      level: "info",
      message: "Waiting for the current job to finish",
    },
    stalled: false,
  },
  {
    id: 2399,
    kind: "task",
    title: jobTitles[2],
    status: "completed",
    repo: null,
    model: "local-model",
    spec_path: null,
    result_path: null,
    meta: null,
    created_at: ago(180),
    updated_at: ago(96),
    closed_at: ago(96),
    event_count: 9,
    last_event: {
      ts: ago(96),
      event_type: "verified",
      level: "info",
      message: "Verification passed",
    },
    stalled: false,
  },
  {
    id: 2398,
    kind: "consult",
    title: jobTitles[3],
    status: "verified",
    repo: null,
    model: "local-model",
    spec_path: null,
    result_path: null,
    meta: null,
    created_at: ago(260),
    updated_at: ago(140),
    closed_at: ago(140),
    event_count: 14,
    last_event: {
      ts: ago(140),
      event_type: "verified",
      level: "info",
      message: "Answer checked against sources",
    },
    stalled: false,
  },
  {
    id: 2397,
    kind: "task",
    title: jobTitles[4],
    status: "failed",
    repo: null,
    model: "local-model",
    spec_path: null,
    result_path: null,
    meta: null,
    created_at: ago(390),
    updated_at: ago(310),
    closed_at: ago(310),
    event_count: 6,
    last_event: {
      ts: ago(310),
      event_type: "failed",
      level: "error",
      message: "Build step exited non-zero",
    },
    stalled: false,
  },
];

function payloadFor(urlString) {
  const url = new URL(urlString);
  const p = url.pathname;
  switch (p) {
    case "/api/auth/me":
      return { deviceId: "readme-device", deviceName: "Readme Capture", version: "0.22.15" };
    case "/api/sessions":
      return {
        sessions: [
          {
            key: sessionKey,
            updated_at: ago(2),
            topic: "Getting started",
            messageCount: messages.length,
            preview: "What would you like to start with?",
          },
        ],
      };
    case "/api/sessions/archive":
      return { sessions: [] };
    case "/api/session":
      return { key: sessionKey, createdAt: ago(12), messages };
    case "/api/session/drift":
      return {
        key: sessionKey,
        cached: false,
        drift: false,
        turnActive: false,
        cache: { fingerprint: "synthetic-cache", messageCount: messages.length, updatedAt: ago(2) },
        disk: { fingerprint: "synthetic-disk", messageCount: messages.length, updatedAt: ago(2) },
      };
    case "/api/session/footer":
      return {
        model: "local-model",
        provider: "ollama",
        tokens: 1284,
        tokensPerSec: 42.5,
        cost: null,
        topic: "Getting started",
        contextUsedTokens: 2048,
        contextLength: 8192,
        contextPct: 25,
        messageCount: messages.length,
      };
    case "/api/turn":
      return { active: false, state: "idle", turn_id: null, started_at: null };
    case "/api/commands":
      return { commands: [], count: 0 };
    case "/api/notifications/pref":
      return { enabled: false };
    case "/api/push/key":
      return { publicKey: "", available: false };
    case "/api/jobs":
      return { jobs };
    case "/api/personas":
      return { personas: [] };
    default:
      if (p.startsWith("/api/jobs/")) {
        const id = Number(p.slice("/api/jobs/".length));
        const job = jobs.find((item) => item.id === id);
        return job ? { job, events: [], spec_text: "", result_text: "" } : {};
      }
      if (p.startsWith("/api/consult/")) {
        return { threads: [], groups: [] };
      }
      return {};
  }
}

async function stubApi(context) {
  await context.route("**/api/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payloadFor(route.request().url())),
    });
  });
}

async function sanitizeVisibleText(page) {
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      if (!node.nodeValue) continue;
      node.nodeValue = node.nodeValue
        .replace(/Viswa's AI assistant/g, "Personal AI assistant")
        .replace(/dashboard:console/g, "demo:chat");
    }
  });
}

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${base}/index.html`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Vite did not answer at ${base} within 12 seconds`);
}

async function optimize(rawPath, finalPath, maxWidth) {
  const plain = await sharp(rawPath)
    .rotate()
    .resize({ width: maxWidth, withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer();
  if (plain.length <= 400 * 1024) {
    writeFileSync(finalPath, plain);
    return;
  }
  for (const quality of [90, 80, 70, 60]) {
    const buffer = await sharp(rawPath)
      .rotate()
      .resize({ width: maxWidth, withoutEnlargement: true })
      .png({ compressionLevel: 9, palette: true, quality })
      .toBuffer();
    if (buffer.length <= 400 * 1024) {
      writeFileSync(finalPath, buffer);
      return;
    }
  }
  const buffer = await sharp(rawPath)
    .rotate()
    .resize({ width: Math.round(maxWidth * 0.8), withoutEnlargement: true })
    .png({ compressionLevel: 9, palette: true, quality: 60 })
    .toBuffer();
  writeFileSync(finalPath, buffer);
}

async function capture(browser, { name, viewport, scale, mobile, url, prepare, maxWidth, expectText = [] }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
  });
  await context.addInitScript((value) => {
    localStorage.setItem("sarathy_token", value);
    localStorage.setItem("sarathy_theme", "dark");
  }, token);
  await stubApi(context);
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await prepare(page);
  await sanitizeVisibleText(page);
  await page.waitForTimeout(500);
  await sanitizeVisibleText(page);

  const text = await page.locator("body").innerText();
  for (const needle of forbidden) {
    if (text.includes(needle)) {
      throw new Error(`${name} rendered forbidden text: ${needle}`);
    }
  }
  for (const needle of expectText) {
    if (!text.includes(needle)) {
      throw new Error(`${name} did not render expected text: ${needle}`);
    }
  }

  const observed = await page.evaluate((titles) => {
    const body = document.body.innerText;
    const rows = [...document.querySelectorAll('[data-testid^="message-row-"]')];
    return {
      userBubbles: document.querySelectorAll('[data-testid="message-row-user"]').length,
      assistantBubbles: document.querySelectorAll('[data-testid="message-row-assistant"]').length,
      visibleRows: rows.filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight && rect.bottom > 0;
      }).length,
      totalRows: rows.length,
      rail: Boolean(document.querySelector('[data-testid="rail-branding"]')),
      mobileTabbar: Boolean(document.querySelector('[data-testid="mobile-tabbar"]')),
      jobCards: titles.filter((title) => body.includes(title)).length,
      text: body.replace(/\s+/g, " ").trim().slice(0, 140),
    };
  }, jobTitles);

  const rawPath = path.join(rawDir, name.replace(/\.png$/, ".raw.png"));
  await page.screenshot({ path: rawPath, fullPage: false });
  const rawStat = statSync(rawPath);
  if (!rawStat.isFile() || rawStat.size === 0) {
    throw new Error(`${name} capture is missing or empty`);
  }

  const finalPath = path.join(outDir, name);
  await optimize(rawPath, finalPath, maxWidth);
  const finalStat = statSync(finalPath);
  if (!finalStat.isFile() || finalStat.size === 0) {
    throw new Error(`${name} optimized PNG is missing or empty`);
  }
  if (finalStat.size > 400 * 1024) {
    throw new Error(`${name} is ${finalStat.size} bytes, above 400 KB`);
  }
  const metadata = await sharp(finalPath).metadata();
  if (!metadata.width || metadata.width > maxWidth) {
    throw new Error(`${name} width ${metadata.width} exceeds ${maxWidth}`);
  }
  const bodyWidth = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth,
  }));
  console.log(
    `${name}: ${metadata.width}x${metadata.height}, ${finalStat.size} bytes, ` +
      `body ${bodyWidth.scroll}/${bodyWidth.inner}, pageErrors=${pageErrors.length}, ` +
      `bubbles=${observed.userBubbles}/${observed.assistantBubbles}, rail=${observed.rail}, ` +
      `tabbar=${observed.mobileTabbar}, jobs=${observed.jobCards}, ` +
      `rows=${observed.visibleRows}/${observed.totalRows}`,
  );
  console.log(`  text: ${observed.text}`);
  if (pageErrors.length > 0) {
    console.log(`  page errors: ${pageErrors.join(" | ")}`);
  }
  await context.close();
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  mkdirSync(rawDir, { recursive: true });

  const vite = spawn("./node_modules/.bin/vite", ["--port", String(port), "--strictPort", "--logLevel", "error"], {
    cwd: dashboard,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let viteLog = "";
  vite.stdout.on("data", (chunk) => (viteLog += chunk.toString()));
  vite.stderr.on("data", (chunk) => (viteLog += chunk.toString()));

  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch({ headless: true });

    const desktop = { viewport: { width: 1440, height: 900 }, scale: 1, mobile: false, maxWidth: 1600 };
    const mobile = { viewport: { width: 390, height: 844 }, scale: 2, mobile: true, maxWidth: 780 };

    await capture(browser, {
      ...desktop,
      name: "readme-desktop-chat.png",
      url: `${base}/?view=desktop`,
      expectText: ["What can you help me with today?", "Chat and tools", "Voice and channels"],
      prepare: async (page) => {
        await page.getByTestId("chat-view").waitFor();
        await page.getByTestId("message-row-assistant").first().waitFor();
      },
    });
    await capture(browser, {
      ...desktop,
      name: "readme-desktop-jobs.png",
      url: `${base}/?view=desktop`,
      expectText: jobTitles,
      prepare: async (page) => {
        await page.getByTestId("nav-jobs").click();
        await page.getByText(jobTitles[0], { exact: true }).first().waitFor();
      },
    });
    await capture(browser, {
      ...mobile,
      name: "readme-mobile-chat.png",
      url: `${base}/mobile.html?view=mobile`,
      expectText: ["What can you help me with today?", "Chat and tools", "Voice and channels"],
      prepare: async (page) => {
        await page.getByTestId("mobile-chat").waitFor();
        await page.getByTestId("message-row-assistant").first().waitFor();
      },
    });
    await capture(browser, {
      ...mobile,
      name: "readme-mobile-jobs.png",
      url: `${base}/mobile.html?view=mobile`,
      expectText: jobTitles,
      prepare: async (page) => {
        await page.getByTestId("mobile-tab-jobs").click();
        await page.getByText(jobTitles[0], { exact: true }).first().waitFor();
      },
    });
  } catch (error) {
    if (viteLog.trim()) console.error(viteLog.trim());
    throw error;
  } finally {
    if (browser) await browser.close();
    vite.kill("SIGTERM");
    rmSync(rawDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
