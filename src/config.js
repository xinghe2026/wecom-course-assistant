import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_CONFIG = {
  startUrl: "https://work.weixin.qq.com/login",
  courseUrl: "",
  launchMode: "wxwork",
  wxwork: { exePath: "" },
  desktop: {
    appTile: "在线教学平台",
    courseKeyword: "心理健康教育",
    pollMs: 10000,
    stallTimeoutSec: 180,
    maxItems: 200,
    entryActivityTexts: ["课程公告", "生命历程", "人的发展", "成人初显期", "修读指引"],
    materialActivityTexts: ["心理与行为", "心理与大脑", "生命历程", "课程公告", "引言"]
  },
  browser: { channel: "msedge", headless: false, slowMoMs: 40 },
  navigation: { entryText: "在线教学平台", courseText: "心理课" },
  course: {
    videoSelector: "video",
    chapterLabelSelector: "",
    nextSelectors: [],
    playSelectors: [],
    quizPatterns: [],
    skipCompleted: false
  },
  timing: {
    pollMs: 5000,
    loadWaitMs: 4000,
    nextWaitMs: 8000,
    stallTimeoutSec: 240,
    maxMissingPolls: 6,
    maxRuntimeMin: 300
  },
  safety: { maxPlaybackRate: 1, stopOnQuiz: true }
};

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function deepMerge(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override === undefined ? base : override;
  }
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (isPlainObject(value) && isPlainObject(base[key])) {
      out[key] = deepMerge(base[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function loadConfig(configPath = path.join(PROJECT_ROOT, "config.json")) {
  let raw = {};
  if (fs.existsSync(configPath)) {
    raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  }
  return deepMerge(DEFAULT_CONFIG, raw);
}

export function validateConfig(config) {
  const errors = [];
  if (config.launchMode !== "wxwork" && config.launchMode !== "browser") errors.push("launchMode 只能是 wxwork 或 browser");
  if (!config.desktop || typeof config.desktop !== "object") errors.push("desktop 配置缺失");
  if (config.desktop && (!Number.isFinite(config.desktop.pollMs) || config.desktop.pollMs < 1000)) errors.push("desktop.pollMs 必须是不小于 1000 的数字");
  if (config.launchMode === "browser" && !config.startUrl && !config.courseUrl) errors.push("startUrl 与 courseUrl 至少填写一个");
  if (!config.course.videoSelector) errors.push("course.videoSelector 不能为空");
  for (const key of ["pollMs", "loadWaitMs", "nextWaitMs", "stallTimeoutSec", "maxRuntimeMin"]) {
    const value = config.timing[key];
    if (typeof value !== "number" || value <= 0) errors.push(`timing.${key} 必须是正数`);
  }
  if (typeof config.safety.maxPlaybackRate !== "number" || config.safety.maxPlaybackRate <= 0) {
    errors.push("safety.maxPlaybackRate 必须是正数");
  }
  if (!Array.isArray(config.course.nextSelectors)) errors.push("course.nextSelectors 必须是数组");
  if (!Array.isArray(config.course.quizPatterns)) errors.push("course.quizPatterns 必须是数组");
  return errors;
}

export function resolveFromRoot(...parts) {
  return path.resolve(PROJECT_ROOT, ...parts);
}
