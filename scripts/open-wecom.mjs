import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";
import { openWeComDesktop } from "../src/wecom-desktop.js";

try {
  const config = loadConfig();
  await openWeComDesktop(config, createLogger());
  console.log("");
  console.log("请在企业微信桌面端里操作：");
  console.log("  工作台 > 在线教学平台 > 心理健康教育（上） > 进入课程");
  console.log("");
  console.log("说明：该课程运行在企业微信的小程序容器里（WeChatAppEx），不是网页。");
  console.log("本次启动只负责把你送到正确的企业微信桌面端入口，不再跳转官网宣传页。");
} catch (error) {
  console.error("启动企业微信失败：" + error.message);
  process.exitCode = 1;
}
