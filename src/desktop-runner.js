import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { desktopCall, listWeComWindows, openWeComDesktop } from "./wecom-desktop.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.resolve(HERE, "..", ".data", "tmp");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SCREENSHOT = path.join(TMP_DIR, "desktop-ocr.png");

function normalize(text) {
  return String(text || "").replace(/\r/g, "");
}

export function parsePage(text, keyword = "心理健康教育") {
  const raw = normalize(text);
  const lines = raw.split(/\n/).map((s) => s.trim()).filter(Boolean);
  const idx = lines.findIndex((s) => s === "页面路径" || s.startsWith("页面路径"));
  const breadcrumb = idx >= 0 ? (lines[idx + 1] || "") : "";
  let title = "";
  if (idx >= 0) {
    for (let j = idx + 2; j < lines.length && j < idx + 30; j += 1) {
      if (lines[j].includes(keyword) && lines[j].length < 220) {
        title = lines[j];
        break;
      }
    }
  }
  const flat = raw.replace(/\s+/g, " ");
  const time = flat.match(/(\d{1,2}:\d{2})\s*\/\s*(\d{1,2}:\d{2})/);
  const progressMatch = raw.match(/我的播放进度\s*([0-9.]+)%/);
  const video = raw.includes("我的播放进度");
  const complete = raw.includes("当前状态为已完成") || (video && progressMatch && Number(progressMatch[1]) >= 100);
  const playing = /^暂停$/m.test(raw);
  return {
    raw,
    title,
    breadcrumb,
    signature: (breadcrumb || title) + "|" + title,
    video,
    complete: Boolean(complete),
    progress: progressMatch ? Number(progressMatch[1]) : null,
    time: time ? `${time[1]} / ${time[2]}` : "",
    elapsedSec: time ? toSeconds(time[1]) : null,
    durationSec: time ? toSeconds(time[2]) : null,
    playing
  };
}

function toSeconds(value) {
  const [m, s] = String(value).split(":").map(Number);
  return (m || 0) * 60 + (s || 0);
}

function groupRows(words, minX, minY, maxY) {
  const rows = [];
  for (const word of words) {
    if (word.x < minX || word.y < minY || word.y > maxY) continue;
    let row = rows.find((r) => Math.abs(r.y - word.y) <= 10);
    if (!row) {
      row = { y: word.y, words: [] };
      rows.push(row);
    }
    row.words.push(word);
  }
  return rows
    .map((row) => {
      const ws = row.words.sort((a, b) => a.x - b.x);
      const x1 = Math.min(...ws.map((w) => w.x));
      const x2 = Math.max(...ws.map((w) => w.x + w.w));
      const y1 = Math.min(...ws.map((w) => w.y));
      const y2 = Math.max(...ws.map((w) => w.y + w.h));
      return {
        text: ws.map((w) => w.text).join(""),
        x: Math.round((x1 + x2) / 2),
        y: Math.round((y1 + y2) / 2),
        top: y1
      };
    })
    .sort((a, b) => a.y - b.y);
}

export function locatePhrase(words, phrase) {
  const sorted = [...words].filter((w) => w.w > 0 && w.h > 0).sort((a, b) => (Math.abs(a.y - b.y) > 10 ? a.y - b.y : a.x - b.x));
  const clusters = [];
  for (const word of sorted) {
    let cluster = clusters.find((c) => Math.abs(c.y - word.y) <= 10 && Math.abs(c.lastX - word.x) <= 28);
    if (!cluster) {
      cluster = { y: word.y, words: [], lastX: word.x };
      clusters.push(cluster);
    }
    cluster.words.push(word);
    cluster.y = (cluster.y + word.y) / 2;
    cluster.lastX = word.x + word.w;
  }
  const target = clusters.find((c) => c.words.map((w) => w.text).join("").includes(phrase));
  if (!target) return null;
  const ws = target.words;
  const x1 = Math.min(...ws.map((w) => w.x));
  const x2 = Math.max(...ws.map((w) => w.x + w.w));
  const y1 = Math.min(...ws.map((w) => w.y));
  const y2 = Math.max(...ws.map((w) => w.y + w.h));
  return { x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), text: ws.map((w) => w.text).join("") };
}

export class DesktopCourse {
  constructor(config, logger) {
    this.config = config;
    this.logger = logger;
    this.keyword = (config.desktop && config.desktop.courseKeyword) || "心理健康教育";
    this.pollMs = (config.desktop && config.desktop.pollMs) || 10000;
    this.stallSec = (config.desktop && config.desktop.stallTimeoutSec) || 180;
    this.maxItems = Number(process.env.WECOM_MAX_ITEMS || (config.desktop && config.desktop.maxItems) || 200);
    this.hwnd = 0;
    this.ww = 1222;
    this.hh = 1170;
  }

  setWindow(win) {
    this.hwnd = win.hwnd;
    this.ww = win.w;
    this.hh = win.h;
  }

  refreshWindow() {
    const mini = listWeComWindows().miniProgram;
    if (mini && mini.w > 300 && mini.h > 300) {
      if (mini.hwnd !== this.hwnd || mini.w !== this.ww || mini.h !== this.hh) {
        this.setWindow(mini);
      }
      return mini;
    }
    return null;
  }

  safeClick() {
    // 靠近右侧页面左边缘的空白处：能聚焦 webview，又不会点到视频或链接
    desktopCall("click", { hwnd: this.hwnd, x: Math.round(this.ww * 0.525), y: Math.round(this.hh * 0.5) });
  }

  async ocrWindow() {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    // 清除 Ctrl+A 的全选高亮，否则 Windows OCR 会漏掉大量文字
    this.safeClick();
    await sleep(250);
    desktopCall("shot", { hwnd: this.hwnd, path: SCREENSHOT });
    return desktopCall("ocr", { path: SCREENSHOT });
  }

  async readPage() {
    this.refreshWindow();
    let text = "";
    this.safeClick();
    desktopCall("clearclip");
    desktopCall("keys", { hwnd: this.hwnd, keys: "CTRL+A" });
    await sleep(140);
    desktopCall("keys", { hwnd: this.hwnd, keys: "CTRL+C" });
    await sleep(480);
    text = desktopCall("clipboard");
    if (!text || text.trim().length <= 10) {
      desktopCall("clearclip");
      desktopCall("keys", { hwnd: this.hwnd, keys: "CTRL+C" });
      await sleep(450);
      text = desktopCall("clipboard");
    }
    return parsePage(text, this.keyword);
  }

  async scrollToBottom() {
    desktopCall("wheel", { hwnd: this.hwnd, x: Math.round(this.ww * 0.78), y: Math.round(this.hh * 0.5), delta: -600, times: 7 });
    await sleep(450);
  }

  async scrollToTop() {
    desktopCall("wheel", { hwnd: this.hwnd, x: Math.round(this.ww * 0.78), y: Math.round(this.hh * 0.5), delta: 600, times: 9 });
    await sleep(450);
  }

  async findJump() {
    for (let i = 0; i < 12; i += 1) {
      this.safeClick();
      await sleep(120);
      const words = await this.ocrWindow();
      const tiao = words.find((w) => w.x > this.ww * 0.45 && (w.text === "跳" || w.text.startsWith("跳至")));
      if (tiao) {
        if (tiao.text.startsWith("跳至")) {
          return { words, x: Math.round(tiao.x + tiao.w / 2), y: Math.round(tiao.y + tiao.h / 2) };
        }
        const zhi = words.find((w) => w.text === "至" && Math.abs(w.y - tiao.y) < 16 && Math.abs(w.x - tiao.x) < 90);
        if (zhi) {
          return {
            words,
            x: Math.round((tiao.x + zhi.x + zhi.w) / 2),
            y: Math.round(tiao.y + tiao.h / 2)
          };
        }
      }
      desktopCall("wheel", { hwnd: this.hwnd, x: Math.round(this.ww * 0.78), y: Math.round(this.hh * 0.5), delta: -600, times: 3 });
      await sleep(450);
    }
    return null;
  }

  async goFirstActivity() {
    const current = await this.readPage();
    if (current.title.includes("课程公告")) return current;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const jump = await this.findJump();
      if (!jump) return null;
      desktopCall("click", { hwnd: this.hwnd, x: jump.x, y: jump.y });
      await sleep(600);
      desktopCall("keys", { hwnd: this.hwnd, keys: "HOME" });
      await sleep(150);
      desktopCall("keys", { hwnd: this.hwnd, keys: "DOWN" });
      await sleep(150);
      desktopCall("keys", { hwnd: this.hwnd, keys: "ENTER" });
      await sleep(2600);
      const page = await this.readPage();
      if (page.title.includes("课程公告")) return page;
      this.logger.warn(`回到第一节未成功（第 ${attempt} 次）：${page.title || "未知页面"}，重试...`);
    }
    return null;
  }

  async findNextLink() {
    const jump = await this.findJump();
    if (!jump) return null;
    const rows = groupRows(jump.words, this.ww * 0.47, jump.y + 12, jump.y + 170);
    const next = rows.find((r) => !/中山大学|COPYRIGHT|版权/i.test(r.text));
    return next || null;
  }

  async goNextActivity(previousSignature) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const next = await this.findNextLink();
      if (!next) return { end: true, page: null };
      desktopCall("click", { hwnd: this.hwnd, x: next.x, y: next.y });
      for (let wait = 0; wait < 7; wait += 1) {
        await sleep(900);
        const page = await this.readPage();
        if (page.signature !== previousSignature) return { end: false, page };
      }
    }
    return { end: true, page: null };
  }

  async ensureMiniapp() {
    let mini = listWeComWindows().miniProgram;
    if (mini && mini.w > 400) {
      desktopCall("focus", { hwnd: mini.hwnd });
      this.setWindow(mini);
      return mini;
    }
    const main = listWeComWindows().main;
    if (!main) throw new Error("没有找到企业微信主窗口");
    desktopCall("focus", { hwnd: main.hwnd });
    const words = await this.ocrWindowFor(main);
    let tile = locatePhrase(words, this.config.desktop.appTile || "在线教学平台");
    if (!tile) {
      const wb = locatePhrase(words, "工作台");
      if (wb) {
        desktopCall("click", { hwnd: main.hwnd, x: wb.x, y: wb.y });
        await sleep(1500);
        const more = await this.ocrWindowFor(main);
        tile = locatePhrase(more, this.config.desktop.appTile || "在线教学平台");
      }
    }
    if (!tile) throw new Error("没有在工作台找到“在线教学平台”入口，请确认企业微信已登录并处于工作台页面");
    desktopCall("click", { hwnd: main.hwnd, x: tile.x, y: tile.y, double: true });
    await sleep(2500);
    // 如果弹出最近浏览面板，点击课程标题进入小程序
    for (let i = 0; i < 8; i += 1) {
      mini = listWeComWindows().miniProgram;
      if (mini && mini.w > 400) break;
      await sleep(700);
    }
    if (!mini || mini.w <= 400) {
      const mainWords = await this.ocrWindowFor(main);
      const course = locatePhrase(mainWords, this.keyword);
      if (course) {
        desktopCall("click", { hwnd: main.hwnd, x: course.x, y: course.y });
        for (let i = 0; i < 10; i += 1) {
          await sleep(800);
          mini = listWeComWindows().miniProgram;
          if (mini && mini.w > 400) break;
        }
      }
    }
    if (!mini || mini.w <= 400) throw new Error("在线教学平台窗口没有打开");
    desktopCall("focus", { hwnd: mini.hwnd });
    this.setWindow(mini);
    return mini;
  }

  async ocrWindowFor(win) {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    desktopCall("shot", { hwnd: win.hwnd, path: SCREENSHOT });
    return desktopCall("ocr", { path: SCREENSHOT });
  }

  isCoursePage(page) {
    return page.raw.includes("页面路径") && page.raw.includes("跳至");
  }

  async enterCoursePage() {
    for (let round = 1; round <= 3; round += 1) {
      let page = await this.readPage();
      if (this.isCoursePage(page)) return page;
      let words = await this.ocrWindow();
      let hit = null;
      // 企业微信小程序原生课程页：先打开“章节资料”列表，再点进一个活动，右侧才会加载 H5 活动页
      const tabHit = locatePhrase(words, "章节资料");
      if (tabHit) {
        desktopCall("click", { hwnd: this.hwnd, x: tabHit.x, y: tabHit.y });
        await sleep(1800);
        this.refreshWindow();
        words = await this.ocrWindow();
      }
      const materialCandidates = this.config.desktop.materialActivityTexts || ["心理与行为", "心理与大脑", "生命历程", "课程公告", "引言"];
      const rightWords = words.filter((w) => w.x > this.ww * 0.45);
      for (const candidate of materialCandidates) {
        hit = locatePhrase(rightWords, candidate) || locatePhrase(words, candidate);
        if (hit) break;
      }
      if (hit) {
        desktopCall("click", { hwnd: this.hwnd, x: hit.x, y: hit.y });
        await sleep(3200);
        this.refreshWindow();
        page = await this.readPage();
        if (this.isCoursePage(page)) return page;
      }
      // 平台首页（最近浏览/课程列表）：点击课程标题进入课程
      hit = locatePhrase(words, this.keyword);
      if (hit) {
        desktopCall("click", { hwnd: this.hwnd, x: hit.x, y: hit.y });
        await sleep(3200);
        this.refreshWindow();
        page = await this.readPage();
        if (this.isCoursePage(page)) return page;
      }
      // 重新进入小程序
      desktopCall("click", { hwnd: this.hwnd, x: this.ww - 163, y: 34 });
      await sleep(700);
      const menuWords = await this.ocrWindow();
      hit = locatePhrase(menuWords, "重新进入小程序");
      if (hit) {
        desktopCall("click", { hwnd: this.hwnd, x: hit.x, y: hit.y });
        await sleep(3000);
      } else {
        desktopCall("keys", { hwnd: this.hwnd, keys: "ESC" });
      }
    }
    return null;
  }

  async clickVideoCenter() {
    await this.scrollToTop();
    const x = Math.round(this.ww * 0.74);
    const y = Math.round(this.hh * 0.79);
    desktopCall("click", { hwnd: this.hwnd, x, y });
  }

  async watchVideo(page) {
    this.logger.info(`开始播放：${page.title || page.signature}`);
    await this.clickVideoCenter();
    await sleep(2500);
    let current = await this.readPage();
    if (!current.playing) {
      await this.clickVideoCenter();
      await sleep(2000);
      current = await this.readPage();
    }
    if (!current.playing) {
      this.logger.warn("视频点击后没有进入播放状态，将使用定时重试");
    }
    let lastElapsed = current.elapsedSec == null ? -1 : current.elapsedSec;
    let lastProgressAt = Date.now();
    const startedAt = Date.now();
    const maxMs = (current.durationSec ? current.durationSec * 1000 + 180000 : 45 * 60 * 1000);
    let retries = 0;
    while (Date.now() - startedAt < maxMs) {
      await sleep(this.pollMs);
      const next = await this.readPage();
      if (next.complete) {
        this.logger.info(`播放完成：${next.title || page.title}`);
        return next;
      }
      if (next.elapsedSec != null && next.elapsedSec > lastElapsed) {
        lastElapsed = next.elapsedSec;
        lastProgressAt = Date.now();
        this.logger.info(`进度 ${next.progress == null ? "?" : next.progress}% · ${next.time} · ${next.title || ""}`);
      }
      if (!next.playing && !next.complete) {
        retries += 1;
        if (retries <= 3) {
          this.logger.warn("视频处于暂停状态，尝试继续播放");
          await this.clickVideoCenter();
        }
      }
      if (Date.now() - lastProgressAt > this.stallSec * 1000) {
        throw new Error(`视频播放停滞超过 ${this.stallSec} 秒：${next.title || page.title}`);
      }
    }
    throw new Error(`等待视频完成超时：${page.title}`);
  }

  async recoverAfterCompletion() {
    // 视频播放完成后，H5 页底部的“跳至/下一节”会消失；点小程序左上角返回，
    // 会回到上一活动（正常视图，带“跳至”），再用底部“下一节”回到刚完成的活动正常视图。
    desktopCall("click", { hwnd: this.hwnd, x: Math.round(this.ww * 0.021), y: Math.round(this.hh * 0.031) });
    await sleep(2800);
    this.refreshWindow();
    const previous = await this.readPage();
    if (!this.isCoursePage(previous)) return null;
    const result = await this.goNextActivity(previous.signature);
    if (!result.end && result.page) return result.page;
    return null;
  }

  async openCourse() {
    await openWeComDesktop(this.config, this.logger);
    await this.ensureMiniapp();
    let page = await this.enterCoursePage();
    if (!page) throw new Error("没有进入“在线教学平台”的课程页面");
    this.logger.info(`已进入课程页面：${page.title || page.breadcrumb || this.keyword}`);
    const first = await this.goFirstActivity();
    if (!first) this.logger.warn("未能确认回到第一节，将从当前页面继续遍历");
    return first || page;
  }

  async run() {
    let page = await this.openCourse();
    const seen = new Set();
    let processed = 0;
    let lastSig = "";
    for (let step = 0; step < this.maxItems; step += 1) {
      if (seen.has(page.signature)) {
        this.logger.info("已回到已访问过的页面，遍历结束");
        break;
      }
      seen.add(page.signature);
      processed += 1;
      this.logger.info(`[${processed}] ${page.title || page.signature}`);
      if (page.video) {
        if (page.complete) {
          this.logger.info(`已完成，跳过：${page.title}`);
        } else {
          page = await this.watchVideo(page);
          if (!page.raw.includes("跳至")) {
            const recovered = await this.recoverAfterCompletion();
            if (!recovered) {
              this.logger.warn("视频完成后没有恢复课程导航，停止运行");
              break;
            }
            page = recovered;
            this.logger.info(`已恢复课程导航：${page.title}`);
          }
        }
      } else {
        this.logger.info("非视频活动，跳过");
      }
      const result = await this.goNextActivity(page.signature);
      if (result.end) {
        this.logger.info("没有更多下一节，课程遍历结束");
        break;
      }
      page = result.page;
    }
    return { processed };
  }
}

export async function runDesktopCourse(config, logger) {
  if (process.platform !== "win32") throw new Error("桌面端自动播放仅支持 Windows");
  const runner = new DesktopCourse(config, logger);
  return runner.run();
}
