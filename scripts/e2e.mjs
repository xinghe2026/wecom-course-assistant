import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { loadConfig, deepMerge } from "../src/config.js";
import { BrowserDriver } from "../src/browser-driver.js";
import { runCourse } from "../src/runner.js";
import { ProgressStore } from "../src/state.js";
import { createLogger } from "../src/logger.js";

const root = path.resolve(import.meta.dirname, "..");
const cacheDir = path.join(root, ".cache", "e2e");
fs.mkdirSync(cacheDir, { recursive: true });

function findFfmpeg() {
  const candidates = [
    process.env.FFMPEG,
    "ffmpeg",
    path.join(process.env.LOCALAPPDATA || "", "ms-playwright", "ffmpeg-1013", "ffmpeg-win64.exe")
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ["-version"], { stdio: "ignore" });
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

const ffmpeg = findFfmpeg();
if (!ffmpeg) {
  console.log("SKIP: 未找到 ffmpeg，跳过浏览器端到端测试");
  process.exit(0);
}

function makeVideo(file, color) {
  execFileSync(ffmpeg, [
    "-y", "-f", "lavfi", "-i", `color=c=${color}:s=320x180:d=2`,
    "-c:v", "libvpx", "-b:v", "150k", "-deadline", "realtime", "-cpu-used", "8", file
  ], { stdio: "ignore" });
}
const v1 = path.join(cacheDir, "v1.webm");
const v2 = path.join(cacheDir, "v2.webm");
makeVideo(v1, "blue");
makeVideo(v2, "green");

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>第一章</title>
<style>body{margin:0;background:#f5f5f5} video{width:640px;height:360px;display:block} button{font-size:20px;padding:8px 20px}</style></head>
<body>
<video id="v" src="/v1.webm" muted playsinline controls></video>
<button id="next">下一节</button>
<script>
let chapter = 1;
const video = document.getElementById("v");
const next = document.getElementById("next");
next.addEventListener("click", () => {
  chapter = 2;
  document.title = "第二章";
  video.src = "/v2.webm";
  video.load();
  video.play().catch(() => {});
  next.style.display = "none";
});
</script>
</body></html>`;

const server = http.createServer((req, res) => {
  if (req.url === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  } else if (req.url === "/v1.webm" || req.url === "/v2.webm") {
    const file = req.url === "/v1.webm" ? v1 : v2;
    const stat = fs.statSync(file);
    const range = req.headers.range;
    if (range) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      const start = Number(match?.[1] || 0);
      const end = match?.[2] ? Number(match[2]) : stat.size - 1;
      res.writeHead(206, {
        "content-type": "video/webm",
        "content-range": `bytes ${start}-${end}/${stat.size}`,
        "accept-ranges": "bytes",
        "content-length": end - start + 1
      });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "content-type": "video/webm", "content-length": stat.size, "accept-ranges": "bytes" });
      fs.createReadStream(file).pipe(res);
    }
  } else {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;

const config = deepMerge(loadConfig(), {
  browser: { channel: "msedge", headless: true, slowMoMs: 0 },
  course: { skipCompleted: false },
  timing: { pollMs: 150, nextWaitMs: 1500, loadWaitMs: 300, stallTimeoutSec: 15, maxMissingPolls: 4, maxRuntimeMin: 2 }
});

const profileDir = path.join(cacheDir, "profile");
const stateFile = path.join(cacheDir, "state.json");
fs.rmSync(stateFile, { force: true });
let context;
try {
  context = await chromium.launchPersistentContext(profileDir, {
    headless: true,
    channel: "msedge",
    viewport: { width: 1000, height: 700 },
    args: ["--autoplay-policy=no-user-gesture-required"]
  });
  const page = context.pages()[0] || await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });
  const logger = createLogger();
  const driver = new BrowserDriver(page, config, path.join(cacheDir, "captures"), logger);
  const store = new ProgressStore(stateFile);
  const result = await runCourse({ driver, store, config, logger });
  console.log("E2E result:", JSON.stringify({ status: result.status, completed: result.completed, skipped: result.skipped }));
  if (result.status !== "finished" || result.completed !== 2 || store.summary().completedChapters < 2) {
    console.error("E2E FAILED");
    process.exitCode = 1;
  } else {
    console.log("E2E PASSED: 浏览器内连续播放两节、点击下一节并保存进度");
  }
} finally {
  if (context) await context.close();
  server.close();
}
