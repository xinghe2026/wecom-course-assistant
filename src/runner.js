import { chapterKey } from "./state.js";

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function videoSignature(snap) {
  if (!snap?.found) return "";
  const base = `${snap.frameUrl || ""}|${snap.videoUrl || ""}|${snap.chapterLabel || ""}`;
  return chapterKey({ pageUrl: base });
}

async function waitForNextVideo({ driver, previousSignature, previousKey, timeoutMs, pollMs, sleep }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(pollMs);
    const snap = await driver.snapshot();
    if (!snap.found) continue;
    const signature = videoSignature(snap);
    const key = chapterKey(snap);
    const changed = signature !== previousSignature || key !== previousKey;
    if (changed && !snap.ended) return snap;
  }
  return null;
}

async function watchOneVideo({ driver, config, logger, sleep, now }) {
  const { pollMs, stallTimeoutSec } = config.timing;
  let lastTime = -1;
  let lastProgressAt = now();
  let snap = await driver.snapshot();

  if (!snap.found) return { status: "missing", snap: null };

  while (true) {
    if (snap.ended || (snap.duration > 0 && snap.currentTime >= snap.duration - 0.8)) {
      return { status: "completed", snap };
    }
    if (snap.duration <= 0) {
      if (now() - lastProgressAt > stallTimeoutSec * 1000) {
        return { status: "stall", snap, reason: "视频时长始终为 0" };
      }
    } else if (snap.currentTime > lastTime + 0.2) {
      lastTime = snap.currentTime;
      lastProgressAt = now();
    }

    if (snap.paused) {
      const played = await driver.play();
      if (!played) logger.warn("播放未启动，将在下一轮重试");
    }
    if (snap.playbackRate && snap.playbackRate > config.safety.maxPlaybackRate) {
      await driver.setPlaybackRate(config.safety.maxPlaybackRate);
      logger.warn(`播放速度超过 ${config.safety.maxPlaybackRate}x，已恢复`);
    }

    if (now() - lastProgressAt > stallTimeoutSec * 1000) {
      return { status: "stall", snap, reason: "播放进度长时间没有变化" };
    }

    await sleep(pollMs);
    snap = await driver.snapshot();
    if (!snap.found) return { status: "missing", snap: null };
  }
}

/**
 * 依次播放当前视频，结束后点击下一节；不会自动答题。
 */
export async function runCourse({ driver, store, config, logger, shouldStop = () => false, sleep = defaultSleep, now = () => Date.now() }) {
  const startedAt = now();
  const { pollMs, maxMissingPolls, maxRuntimeMin } = config.timing;
  let missing = 0;
  let completed = 0;
  let skipped = 0;
  let lastSnap = null;

  while (!shouldStop()) {
    if ((now() - startedAt) / 60000 > maxRuntimeMin) {
      return { status: "timeout", completed, skipped, snap: lastSnap, reason: "超过最大运行时长" };
    }

    let snap = await driver.snapshot();
    if (!snap.found) {
      missing += 1;
      if (missing >= maxMissingPolls) {
        await driver.capture?.("no-video");
        return { status: "no-video", completed, skipped, snap: lastSnap, reason: "页面上没有找到可见视频" };
      }
      await sleep(pollMs);
      continue;
    }
    missing = 0;
    lastSnap = snap;

    const key = chapterKey(snap);
    const signature = videoSignature(snap);

    if (config.course.skipCompleted && store.isCompleted(key) && snap.currentTime < 1 && !snap.ended) {
      logger.info(`跳过已完成章节：${snap.title || snap.chapterLabel || key}`);
      skipped += 1;
    } else {
      logger.info(`开始播放：${snap.title || snap.chapterLabel || key}（时长 ${Math.round(snap.duration || 0)} 秒）`);
      const result = await watchOneVideo({ driver, config, logger, sleep, now });
      if (result.status === "missing") {
        missing += 1;
        await sleep(pollMs);
        continue;
      }
      if (result.status === "stall") {
        await driver.capture?.("stalled");
        store.markRun({ status: "stalled", completed, skipped, reason: result.reason, key });
        return { status: "stalled", completed, skipped, snap: result.snap, reason: result.reason };
      }
      store.markCompleted(key, result.snap);
      completed += 1;
      logger.info(`本章节播放完毕：${result.snap.title || result.snap.chapterLabel || key}`);
      snap = result.snap;
    }

    const advanced = await waitForNextVideo({
      driver,
      previousSignature: signature,
      previousKey: key,
      timeoutMs: config.timing.nextWaitMs,
      pollMs,
      sleep
    });
    if (advanced) {
      logger.info("已自动进入下一节");
      continue;
    }

    if (config.safety.stopOnQuiz) {
      const quiz = await driver.detectQuiz?.(config.course.quizPatterns || []);
      if (quiz) {
        await driver.capture?.("quiz");
        store.markRun({ status: "quiz", completed, skipped, quiz });
        return { status: "quiz", completed, skipped, snap, quiz, reason: `检测到测验内容：${quiz}` };
      }
    }

    const click = await driver.clickNext?.(config.course.nextSelectors || []);
    if (!click?.clicked) {
      await driver.capture?.("finished");
      store.markRun({ status: "finished", completed, skipped });
      return { status: "finished", completed, skipped, snap, reason: "没有找到下一节按钮，可能已到最后一节或页面需要手动处理" };
    }
    logger.info(`点击下一节：${click.selector || ""}`);

    const afterClick = await waitForNextVideo({
      driver,
      previousSignature: signature,
      previousKey: key,
      timeoutMs: config.timing.nextWaitMs,
      pollMs,
      sleep
    });
    if (afterClick) {
      logger.info("已进入下一节");
      continue;
    }

    if (config.safety.stopOnQuiz) {
      const quiz = await driver.detectQuiz?.(config.course.quizPatterns || []);
      if (quiz) {
        await driver.capture?.("quiz");
        store.markRun({ status: "quiz", completed, skipped, quiz });
        return { status: "quiz", completed, skipped, snap, quiz, reason: `检测到测验内容：${quiz}` };
      }
    }

    await driver.capture?.("next-timeout");
    store.markRun({ status: "next-timeout", completed, skipped });
    return { status: "next-timeout", completed, skipped, snap, reason: "点击下一节后没有检测到新视频" };
  }

  return { status: "stopped", completed, skipped, snap: lastSnap, reason: "收到停止信号" };
}
