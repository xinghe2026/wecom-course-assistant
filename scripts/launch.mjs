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
    if (config.launchMode === "wxwork") {
      await cmdRun();
    } else {
      let store = new ProgressStore(STATE_FILE);
      if (!store.data.courseUrl && !config.courseUrl) {
        console.log("============================================================");
        console.log("网页版模式：请在弹出的浏览器中扫码登录，并进入课程页面。");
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
  }
} catch (error) {
  console.error("执行失败：" + error.message);
  process.exitCode = 1;
}
