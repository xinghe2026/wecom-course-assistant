import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { loadConfig, validateConfig, resolveFromRoot } from "./config.js";
import { ProgressStore } from "./state.js";
import { BrowserDriver, launchPersistent } from "./browser-driver.js";
import { runCourse } from "./runner.js";
import { createLogger } from "./logger.js";
import { openWeComDesktop, findWeComExe } from "./wecom-desktop.js";

export const DATA_DIR = resolveFromRoot(".data");
export const PROFILE_DIR = path.join(DATA_DIR, "profile");
export const STATE_FILE = path.join(DATA_DIR, "state.json");
export const CAPTURE_DIR = resolveFromRoot(".cache");

export function makeContext(configPath) {
  const config = loadConfig(configPath);
  const errors = validateConfig(config);
  if (errors.length) throw new Error(`配置有误：\n${errors.join("\n")}`);
  const logger = createLogger();
  const store = new ProgressStore(STATE_FILE);
  return { config, logger, store };
}

export async function cmdLogin(configPath) {
  const { config, logger, store } = makeContext(configPath);
  if (config.launchMode === "wxwork") {
    await openWeComDesktop(config, logger);
    logger.info("已打开企业微信桌面客户端。请用手机企业微信扫码登录，然后进入：工作台 > 在线教学平台 > 心理健康教育（上）。");
    logger.info("该课程运行在企业微信小程序容器里（WeChatAppEx），不是网页；网页版自动播放引擎不适用于它。");
    return;
  }
  const context = await launchPersistent(config, PROFILE_DIR);
  const page = context.pages()[0] || await context.newPage();
  const drivers = new BrowserDriver(page, config, CAPTURE_DIR, logger);
  await page.goto(config.courseUrl || config.startUrl, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
  logger.info("浏览器已打开。请手动完成登录，并进入：企业微信 > 工作台 > 在线教学平台 > 心理课 课程页面。");
  logger.info("进入课程页面（能看到视频或章节列表）后，回到这个终端按 Enter 保存当前页面地址。");
  const rl = readline.createInterface({ input, output });
  await rl.question("");
  rl.close();

  const info = await drivers.discover();
  store.setCourse({ url: info.url, title: info.title });
  fs.mkdirSync(CAPTURE_DIR, { recursive: true });
  fs.writeFileSync(path.join(CAPTURE_DIR, "last-login.json"), JSON.stringify(info, null, 2), "utf8");
  logger.info(`已保存课程地址：${info.url}`);
  logger.info(`已保存页面结构快照：${path.join(CAPTURE_DIR, "last-login.json")}`);
  if (!info.frames.some((frame) => frame.videos?.length)) {
    logger.warn("当前页面没有检测到 video 元素；如果视频在下一页，请先手动点开任意一节视频，再重新运行 login。");
  }
  await context.close();
}

export async function cmdDiscover(configPath) {
  const { config, logger, store } = makeContext(configPath);
  const context = await launchPersistent(config, PROFILE_DIR);
  const page = context.pages()[0] || await context.newPage();
  const url = store.data.courseUrl || config.courseUrl || config.startUrl;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(config.timing.loadWaitMs);
  const driver = new BrowserDriver(page, config, CAPTURE_DIR, logger);
  const info = await driver.discover();
  fs.mkdirSync(CAPTURE_DIR, { recursive: true });
  const file = path.join(CAPTURE_DIR, "discover.json");
  fs.writeFileSync(file, JSON.stringify(info, null, 2), "utf8");
  logger.info(`页面：${info.title} | ${info.url}`);
  for (const frame of info.frames) {
    logger.info(`frame：${frame.url} video=${frame.videos?.length || 0} buttons=${frame.buttons?.length || 0}`);
  }
  logger.info(`完整结构已保存：${file}`);
  await page.waitForTimeout(1500);
  await context.close();
}

export async function cmdRun(configPath) {
  const { config, logger, store } = makeContext(configPath);
  if (config.launchMode === "wxwork") {
    await openWeComDesktop(config, logger);
    logger.warn("当前平台是企业微信桌面端里的小程序（WeChatAppEx），不是浏览器网页；网页版自动播放引擎不适用于该容器。");
    logger.info("请进入：工作台 > 在线教学平台 > 心理健康教育（上）。桌面端自动播放需要独立的桌面控制层，配置 launchMode=browser 且填写普通网页课程地址时才启用网页版自动播放。");
    return;
  }
  const url = store.data.courseUrl || config.courseUrl;
  if (!url) {
    throw new Error("还没有课程地址。请双击“启动助手.bat”或“重新登录.bat”，在浏览器里进入心理课页面并按 Enter 保存。");
  }

  const context = await launchPersistent(config, PROFILE_DIR);
  const page = context.pages()[0] || await context.newPage();
  const driver = new BrowserDriver(page, config, CAPTURE_DIR, logger);

  let stopping = false;
  const onSignal = () => {
    stopping = true;
    logger.warn("收到停止信号，当前视频播放完后退出（再按一次强制退出）");
    process.once("SIGINT", () => process.exit(130));
  };
  process.once("SIGINT", onSignal);

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(config.timing.loadWaitMs);

    let snap = await driver.snapshot();
    if (!snap.found) {
      await driver.tryNavigate(config.navigation);
      await page.waitForTimeout(config.timing.loadWaitMs);
      snap = await driver.snapshot();
    }
    if (!snap.found && /login|passport|扫码|登录/i.test(page.url() + " " + (await page.title()))) {
      logger.warn("看起来登录已失效，请重新运行 npm run login 完成扫码登录并保存课程页面。");
      await driver.capture("login-expired");
      return;
    }

    const result = await runCourse({
      driver,
      store,
      config,
      logger,
      shouldStop: () => stopping
    });
    logger.info(`结束状态：${result.status}，完成章节数：${result.completed}，跳过：${result.skipped}`);
    if (result.reason) logger.info(`说明：${result.reason}`);
    logger.info("浏览器保持打开 10 秒供核对，然后自动关闭。");
    await page.waitForTimeout(10000);
  } finally {
    process.removeListener("SIGINT", onSignal);
    await context.close();
  }
}

export function cmdStatus() {
  const store = new ProgressStore(STATE_FILE);
  const summary = store.summary();
  console.log(JSON.stringify(summary, null, 2));
}

export async function cmdDoctor(configPath) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });
  add("Node.js >= 20", Number(process.versions.node.split(".")[0]) >= 20, process.version);
  let config;
  try {
    config = loadConfig(configPath);
    const errors = validateConfig(config);
    add("config.json 校验", errors.length === 0, errors.length ? errors.join("; ") : "通过");
  } catch (error) {
    add("config.json 校验", false, error.message);
  }
  try {
    await import("playwright");
    add("playwright 依赖", true, "已安装");
  } catch (error) {
    add("playwright 依赖", false, "运行 npm install");
  }
  if (config && config.launchMode === "wxwork") {
    const exe = findWeComExe(config);
    add("企业微信桌面端", Boolean(exe), exe || "未找到 WXWork.exe");
  }
  if (config) {
    try {
      const context = await launchPersistent({ ...config, browser: { ...config.browser, headless: true } }, PROFILE_DIR);
      const page = context.pages()[0] || await context.newPage();
      await page.goto("about:blank");
      const ok = await page.evaluate(() => 1 + 1) === 2;
      add("浏览器启动", ok, `channel=${config.browser.channel || "chromium"}`);
      await context.close();
    } catch (error) {
      add("浏览器启动", false, error.message.split("\n")[0]);
    }
  }
  for (const check of checks) {
    console.log(`${check.ok ? "OK  " : "FAIL"} ${check.name}: ${check.detail}`);
  }
  const failed = checks.filter((check) => !check.ok).length;
  console.log(failed ? `${failed} 项检查未通过` : "全部检查通过");
  if (failed) process.exitCode = 1;
}
