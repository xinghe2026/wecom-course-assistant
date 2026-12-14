import test from "node:test";
import assert from "node:assert/strict";
import { parsePage, locatePhrase } from "../src/desktop-runner.js";

const sampleVideo = `页面路径
个人主页 我的课程  心理健康教育（上）（2026学年秋季学期） 线上理论学习 第1讲 第1节 （3）：成人初显期
心理健康教育（上）（2026学年秋季学期）（3）：成人初显期
完成 完成
暂停
2:16
/
4:21
流畅
全屏
我的播放进度
88.5%
我的观看时长
231秒
需要达到100%的观看进度，才为完成该活动，当前状态为未完成
跳至...
跳至...
（4）：发展中的你我 ►`;

test("parsePage 解析视频活动进度、时长与未完成状态", () => {
  const page = parsePage(sampleVideo);
  assert.equal(page.video, true);
  assert.equal(page.complete, false);
  assert.equal(page.progress, 88.5);
  assert.equal(page.playing, true);
  assert.equal(page.time, "2:16 / 4:21");
  assert.equal(page.elapsedSec, 136);
  assert.equal(page.durationSec, 261);
  assert.equal(page.title, "心理健康教育（上）（2026学年秋季学期）（3）：成人初显期");
});

test("parsePage 识别已完成视频即使没有播放进度数字", () => {
  const page = parsePage("页面路径\n个人主页 心理健康教育（上） 引言\n心理健康教育（上）引言\n完成\n播放\n当前状态为已完成\n跳至...");
  assert.equal(page.video, false);
  assert.equal(page.complete, true);
  assert.equal(page.playing, false);
  assert.equal(page.title, "心理健康教育（上）引言");
});

test("locatePhrase 在 OCR 分散单字中定位短语", () => {
  const words = [
    { text: "在", x: 210, y: 695, w: 20, h: 18 },
    { text: "线", x: 230, y: 694, w: 19, h: 18 },
    { text: "教", x: 249, y: 694, w: 20, h: 20 },
    { text: "学", x: 269, y: 695, w: 19, h: 17 },
    { text: "平", x: 289, y: 696, w: 19, h: 17 },
    { text: "台", x: 308, y: 695, w: 20, h: 18 },
    { text: "体", x: 552, y: 685, w: 20, h: 18 }
  ];
  const hit = locatePhrase(words, "在线教学平台");
  assert.ok(hit);
  assert.equal(hit.text, "在线教学平台");
  assert.equal(hit.x, 269);
  assert.equal(locatePhrase(words, "心理健康"), null);
});
