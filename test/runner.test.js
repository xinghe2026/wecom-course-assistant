import test from "node:test";
import assert from "node:assert/strict";
import { runCourse } from "../src/runner.js";
import { deepMerge, DEFAULT_CONFIG } from "../src/config.js";

function makeConfig(override = {}) {
  return deepMerge(DEFAULT_CONFIG, deepMerge({
    timing: { pollMs: 1, loadWaitMs: 1, nextWaitMs: 3, stallTimeoutSec: 1, maxMissingPolls: 2, maxRuntimeMin: 5 },
    safety: { maxPlaybackRate: 1, stopOnQuiz: true },
    course: { skipCompleted: false, nextSelectors: ["next"], quizPatterns: ["开始答题"] }
  }, override));
}

function memoryStore() {
  const completed = new Map();
  return {
    completed,
    isCompleted: (key) => completed.has(key),
    markCompleted: (key, meta) => completed.set(key, meta),
    markRun: () => {}
  };
}

function fakeDriver(videos) {
  let index = 0;
  let video = { ...videos[index] };
  const driver = {
    snapshots: 0,
    plays: 0,
    clicks: 0,
    quizText: "",
    async snapshot() {
      driver.snapshots += 1;
      if (!video) return { found: false, pageUrl: "u", title: "t" };
      if (video.paused && driver.autoPlay) video.paused = false;
      if (!video.paused) {
        video.currentTime = Math.min(video.duration, video.currentTime + 0.4);
        if (video.currentTime >= video.duration) {
          video.ended = true;
          video.paused = true;
        }
      }
      return { found: true, pageUrl: "u", title: video.title, frameUrl: "f", videoUrl: video.url, chapterLabel: "", ...video };
    },
    async play() {
      driver.plays += 1;
      driver.autoPlay = true;
      return true;
    },
    async clickNext() {
      driver.clicks += 1;
      index += 1;
      if (index >= videos.length) return { clicked: false };
      video = { ...videos[index] };
      driver.autoPlay = false;
      return { clicked: true, selector: "next" };
    },
    async detectQuiz() {
      return driver.quizText;
    },
    async capture() {},
    async setPlaybackRate() {}
  };
  return driver;
}

test("连续播放两节并在没有下一节时正常结束", async () => {
  const driver = fakeDriver([
    { title: "第一章", url: "v1", duration: 1, currentTime: 0, paused: true, ended: false, playbackRate: 1 },
    { title: "第二章", url: "v2", duration: 1, currentTime: 0, paused: true, ended: false, playbackRate: 1 }
  ]);
  const store = memoryStore();
  const result = await runCourse({ driver, store, config: makeConfig(), logger: { info() {}, warn() {} }, sleep: async () => {} });
  assert.equal(result.status, "finished");
  assert.equal(result.completed, 2);
  assert.equal(store.completed.size, 2);
  assert.equal(driver.clicks, 2);
});

test("视频进度停滞会返回 stalled", async () => {
  const driver = {
    async snapshot() {
      return { found: true, pageUrl: "u", title: "卡住", frameUrl: "f", videoUrl: "v", chapterLabel: "", duration: 100, currentTime: 3, paused: true, ended: false, playbackRate: 1 };
    },
    async play() { return true; },
    async capture() {},
    async setPlaybackRate() {}
  };
  let clock = 0;
  const result = await runCourse({
    driver,
    store: memoryStore(),
    config: makeConfig(),
    logger: { info() {}, warn() {} },
    sleep: async (ms) => { clock += ms; },
    now: () => clock
  });
  assert.equal(result.status, "stalled");
});

test("检测到测验时停下且不自动点击下一节", async () => {
  const driver = fakeDriver([
    { title: "测验前", url: "v1", duration: 1, currentTime: 0, paused: true, ended: false, playbackRate: 1 }
  ]);
  driver.quizText = "开始答题";
  const result = await runCourse({ driver, store: memoryStore(), config: makeConfig(), logger: { info() {}, warn() {} }, sleep: async () => {} });
  assert.equal(result.status, "quiz");
  assert.equal(result.completed, 1);
  assert.equal(driver.clicks, 0);
});

test("deepMerge 保留默认字段并覆盖指定项", () => {
  const merged = deepMerge(DEFAULT_CONFIG, { timing: { pollMs: 123 } });
  assert.equal(merged.timing.pollMs, 123);
  assert.equal(merged.timing.maxRuntimeMin, DEFAULT_CONFIG.timing.maxRuntimeMin);
});
