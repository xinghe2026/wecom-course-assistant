import { cmdDoctor, cmdLogin, cmdRun, cmdStatus, cmdDiscover, makeContext, STATE_FILE } from "../src/commands.js";
import { ProgressStore } from "../src/state.js";
import { openWeComDesktop } from "../src/wecom-desktop.js";
import { createLogger } from "../src/logger.js";

const mode = (process.argv[2] || "auto").toLowerCase();

function printDesktopGuide() {
  console.log("");
  console.log("请在企业微信桌面端里操作：");
  console.log("  工作台 > 在线教学平台 > 心理健康教育（上） > 进入课程");
  console.log("");
  console.log("说明：心理课运行在企业微信的小程序容器里（WeChatAppEx），不是网页。");
  console.log("已切换到正确的企业微信桌面端入口，不再跳转官网宣传页。");
  console.log("网页版自动播放引擎仅适用于普通网页课程；桌面端小程序的自动播放需要独立的桌面控制层。");
}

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
      await openWeComDesktop(config, createLogger());
      printDesktopGuide();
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
