#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cmdLogin, cmdDiscover, cmdRun, cmdStatus, cmdDoctor } from "../src/commands.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const defaultConfig = path.join(projectRoot, "config.json");

const args = process.argv.slice(2);
let command = args.shift() || "help";
let configPath = defaultConfig;
const rest = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--config" && args[i + 1]) {
    configPath = path.resolve(args[i + 1]);
    i += 1;
  } else {
    rest.push(args[i]);
  }
}

const help = `
企业微信在线教学平台 · 自动播放助手

用法：
  node bin/wecom-course.js login     打开浏览器，手动登录并保存心理课页面地址
  node bin/wecom-course.js run       按正常倍速自动播放视频并进入下一节
  node bin/wecom-course.js discover  输出当前页面视频/按钮/Frame 结构，便于调整配置
  node bin/wecom-course.js status    查看本地完成记录
  node bin/wecom-course.js doctor    检查 Node、依赖、配置和浏览器

选项：
  --config <path>  指定配置文件，默认 ./config.json

流程：
  1. npm install
  2. npm run login   （在弹出的浏览器里登录企业微信，进入心理课视频页，回终端按 Enter）
  3. npm run doctor  （可选）
  4. npm run run     （自动播放；遇到测验/登录失效会停下并保存截图）
`;

try {
  if (command === "login") await cmdLogin(configPath);
  else if (command === "discover") await cmdDiscover(configPath);
  else if (command === "run") await cmdRun(configPath);
  else if (command === "status") cmdStatus();
  else if (command === "doctor") await cmdDoctor(configPath);
  else {
    console.log(help);
    process.exitCode = command === "help" || command === "--help" ? 0 : 1;
  }
} catch (error) {
  console.error("执行失败：" + error.message);
  process.exitCode = 1;
}
