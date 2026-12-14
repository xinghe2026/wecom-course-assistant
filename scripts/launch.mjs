import { cmdDoctor, cmdLogin, cmdRun, cmdStatus, cmdDiscover, makeContext, STATE_FILE } from "../src/commands.js";
import { ProgressStore } from "../src/state.js";

const mode = (process.argv[2] || "auto").toLowerCase();

try {
  if (mode === "status") {
    cmdStatus();
  } else if (mode === "doctor") {
    await cmdDoctor();
  } else if (mode === "login") {
    await cmdLogin();
  } else if (mode === "discover") {
    await cmdDiscover();
  } else if (mode === "run") {
    await cmdRun();
  } else {
    const { config } = makeContext();
    let store = new ProgressStore(STATE_FILE);

    if (!store.data.courseUrl && !config.courseUrl) {
      console.log("============================================================");
      console.log("首次使用：请在弹出的浏览器中扫码登录企业微信，并进入");
      console.log("工作台 > 在线教学平台 > 心理课 的课程页面（能看到视频）。");
      console.log("进入后回到本窗口按 Enter，助手会自动保存并开始播放。");
      console.log("============================================================");
      await cmdLogin();
      store = new ProgressStore(STATE_FILE);
      if (!store.data.courseUrl) {
        console.error("没有保存到课程页面，请重新双击启动助手完成登录。");
        process.exitCode = 1;
      }
    }

    if (!process.exitCode) {
      await cmdRun();
    }
  }
} catch (error) {
  console.error("执行失败：" + error.message);
  process.exitCode = 1;
}
