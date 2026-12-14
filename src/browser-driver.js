import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { chapterKey } from "./state.js";

export async function launchPersistent(config, profileDir) {
  fs.mkdirSync(profileDir, { recursive: true });
  const tmpDir = path.resolve(profileDir, "..", "tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const options = {
    headless: Boolean(config.browser.headless),
    slowMo: Number(config.browser.slowMoMs) || 0,
    acceptDownloads: false,
    viewport: null,
    env: { ...process.env, TEMP: tmpDir, TMP: tmpDir },
    args: ["--start-maximized"]
  };
  if (config.browser.channel) {
    options.channel = config.browser.channel;
  }
  // Playwright 用 os.tmpdir() 创建临时目录；某些受限环境继承到的 TEMP 不可写，
  // 启动前临时把 Node 的 TEMP/TMP 指到项目 .data/tmp，启动后恢复原值。
  const previousTemp = process.env.TEMP;
  const previousTmp = process.env.TMP;
  process.env.TEMP = tmpDir;
  process.env.TMP = tmpDir;
  try {
    return await chromium.launchPersistentContext(profileDir, options);
  } finally {
    if (previousTemp === undefined) delete process.env.TEMP; else process.env.TEMP = previousTemp;
    if (previousTmp === undefined) delete process.env.TMP; else process.env.TMP = previousTmp;
  }
}

async function pickVideo(page, selector, chapterLabelSelector) {
  for (const frame of page.frames()) {
    try {
      const info = await frame.evaluate(
        ({ videoSelector, labelSelector }) => {
          const isVisible = (el) => {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return rect.width > 40 && rect.height > 40 && style.display !== "none" && style.visibility !== "hidden" && rect.bottom > 0 && rect.top < innerHeight;
          };
          const videos = [...document.querySelectorAll(videoSelector)].filter(isVisible);
          if (!videos.length) return null;
          videos.sort((a, b) => (b.duration || 0) - (a.duration || 0) || b.getBoundingClientRect().width - a.getBoundingClientRect().width);
          const v = videos[0];
          const source = v.querySelector("source");
          const labelEl = labelSelector ? document.querySelector(labelSelector) : null;
          return {
            videoUrl: v.currentSrc || source?.src || v.src || "",
            currentTime: Number(v.currentTime) || 0,
            duration: Number(v.duration) || 0,
            paused: Boolean(v.paused),
            ended: Boolean(v.ended),
            readyState: v.readyState,
            playbackRate: Number(v.playbackRate) || 1,
            chapterLabel: labelEl ? (labelEl.textContent || "").trim() : ""
          };
        },
        { videoSelector: selector, labelSelector: chapterLabelSelector || "" }
      );
      if (info) return { frame, info };
    } catch {
      // 页面跳转中的 frame 会抛错，忽略并继续找
    }
  }
  return null;
}

export class BrowserDriver {
  constructor(page, config, captureDir, logger) {
    this.page = page;
    this.config = config;
    this.captureDir = captureDir;
    this.logger = logger;
  }

  async snapshot() {
    const picked = await pickVideo(this.page, this.config.course.videoSelector || "video", this.config.course.chapterLabelSelector);
    const pageUrl = this.page.url();
    const title = await this.page.title().catch(() => "");
    if (!picked) {
      return { found: false, pageUrl, title, frameUrl: "", videoUrl: "", chapterLabel: "" };
    }
    const { frame, info } = picked;
    const snap = {
      found: true,
      pageUrl,
      title,
      frameUrl: frame.url(),
      ...info
    };
    snap.key = chapterKey(snap);
    return snap;
  }

  async play() {
    const picked = await pickVideo(this.page, this.config.course.videoSelector || "video", this.config.course.chapterLabelSelector);
    if (!picked) return false;
    const { frame } = picked;
    const videoSelector = this.config.course.videoSelector || "video";

    // 1) 先尝试直接调用 video.play()；浏览器若因自动播放策略拒绝，则走可信点击回退。
    let directResult = "missing";
    try {
      directResult = await frame.evaluate(async (sel) => {
        const visible = [...document.querySelectorAll(sel)].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 40;
        });
        const v = visible.sort((a, b) => (b.duration || 0) - (a.duration || 0))[0];
        if (!v) return "missing";
        const timeout = new Promise((resolve) => setTimeout(() => resolve("pending"), 1500));
        const playPromise = v.play()
          .then(() => "played")
          .catch((error) => `blocked:${error?.name || "unknown"}`);
        const result = await Promise.race([playPromise, timeout]);
        if (result === "pending" && !v.paused) return "played";
        return result;
      }, videoSelector);
    } catch {
      directResult = "error";
    }
    if (directResult === "played") return true;

    // 2) 点击播放器自带的播放按钮。
    for (const selector of this.config.course.playSelectors || []) {
      try {
        const locator = frame.locator(selector).first();
        if (await locator.count() && await locator.isVisible()) {
          await locator.click({ timeout: 1500 });
          return true;
        }
      } catch {
        // 尝试下一个
      }
    }

    // 3) 最后对视频画面中心做一次可信点击，部分自定义播放器靠点击画面开始播放。
    try {
      const locator = frame.locator(videoSelector).first();
      if (await locator.count() && await locator.isVisible()) {
        await locator.click({ position: { x: 30, y: 30 }, timeout: 1500 });
        return true;
      }
    } catch {
      // 忽略
    }
    return false;
  }

  async setPlaybackRate(rate) {
    const picked = await pickVideo(this.page, this.config.course.videoSelector || "video", "");
    if (!picked) return;
    try {
      await picked.frame.evaluate(
        ({ sel, r }) => {
          const v = document.querySelector(sel);
          if (v) v.playbackRate = r;
        },
        { sel: this.config.course.videoSelector || "video", r: rate }
      );
    } catch {
      // 忽略
    }
  }

  async clickNext(selectors = []) {
    for (const selector of selectors) {
      for (const frame of this.page.frames()) {
        try {
          const locator = frame.locator(selector).first();
          if (!(await locator.count())) continue;
          if (!(await locator.isVisible())) continue;
          if (!(await locator.isEnabled())) continue;
          await locator.click({ timeout: 2000 });
          return { clicked: true, selector, frameUrl: frame.url() };
        } catch {
          // 尝试下一个 selector 或 frame
        }
      }
    }
    return { clicked: false };
  }

  async detectQuiz(patterns = []) {
    if (!patterns.length) return "";
    const regexes = [];
    for (const pattern of patterns) {
      try {
        regexes.push(new RegExp(pattern, "i"));
      } catch {
        // 忽略非法正则
      }
    }
    if (!regexes.length) return "";
    for (const frame of this.page.frames()) {
      try {
        const text = await frame.locator("body").innerText({ timeout: 1000 }).catch(() => "");
        const hit = regexes.find((regex) => regex.test(text));
        if (hit) return hit.source;
      } catch {
        // 忽略不可读 frame
      }
    }
    return "";
  }

  async capture(name) {
    if (!this.captureDir) return;
    try {
      fs.mkdirSync(this.captureDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const base = path.join(this.captureDir, `${name}-${stamp}`);
      await this.page.screenshot({ path: `${base}.png`, fullPage: false }).catch(() => {});
      const html = await this.page.content().catch(() => "");
      fs.writeFileSync(`${base}.html`, html, "utf8");
      const frames = this.page.frames().map((frame) => ({ url: frame.url(), name: frame.name() }));
      fs.writeFileSync(`${base}.json`, JSON.stringify({ url: this.page.url(), title: await this.page.title().catch(() => ""), frames }, null, 2), "utf8");
      this.logger.warn(`已保存现场：${base}.png`);
    } catch {
      // 截图失败不影响主流程
    }
  }

  async tryNavigate(nav) {
    for (const text of [nav.entryText, nav.courseText].filter(Boolean)) {
      for (const frame of this.page.frames()) {
        try {
          const locator = frame.getByText(text, { exact: false }).first();
          if (await locator.count() && await locator.isVisible()) {
            await locator.click({ timeout: 2500 });
            this.logger.info(`点击页面入口：${text}`);
            await this.page.waitForTimeout(this.config.timing.loadWaitMs);
            break;
          }
        } catch {
          // 忽略
        }
      }
    }
  }

  async discover() {
    const pageInfo = { url: this.page.url(), title: await this.page.title().catch(() => ""), frames: [] };
    for (const frame of this.page.frames()) {
      let info = { url: frame.url(), name: frame.name(), videos: [], buttons: [], links: [] };
      try {
        info = await frame.evaluate(() => {
          const visible = (el) => {
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && s.display !== "none" && s.visibility !== "hidden";
          };
          const clean = (text) => (text || "").replace(/\s+/g, " ").trim().slice(0, 80);
          return {
            url: location.href,
            name: "",
            title: document.title,
            videos: [...document.querySelectorAll("video")].map((v) => ({
              src: (v.currentSrc || v.src || "").slice(0, 160),
              duration: Number(v.duration) || 0,
              width: Math.round(v.getBoundingClientRect().width),
              height: Math.round(v.getBoundingClientRect().height)
            })),
            buttons: [...document.querySelectorAll("button, [role=button], a")].filter(visible).map((el) => clean(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title"))).filter(Boolean).slice(0, 60),
            links: [...document.querySelectorAll("a[href]")].filter(visible).map((a) => ({ text: clean(a.innerText), href: a.href.slice(0, 200) })).filter((x) => x.text || x.href).slice(0, 80)
          };
        });
        info.name = frame.name();
      } catch {
        // 忽略不可读 frame
      }
      pageInfo.frames.push(info);
    }
    return pageInfo;
  }
}
