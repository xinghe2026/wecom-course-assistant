import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HELPER = path.resolve(HERE, "..", "scripts", "desktop-ui.ps1");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PS_EXE = [
  path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
  "powershell.exe"
].find((file) => file === "powershell.exe" || fs.existsSync(file));

export function desktopCall(action, payload = {}) {
  const tmpDir = path.resolve(HERE, "..", ".data", "tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const raw = execFileSync(
    PS_EXE,
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", HELPER, "-Action", action, "-Payload", JSON.stringify(payload)],
    {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, TEMP: tmpDir, TMP: tmpDir }
    }
  );
  return raw.trim() ? JSON.parse(raw) : null;
}

export function findWeComExe(config = {}) {
  const candidates = [
    config.wxwork && config.wxwork.exePath,
    process.env.WXWORK_PATH,
    path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "WXWork", "WXWork.exe"),
    path.join(process.env.ProgramFiles || "C:\\Program Files", "WXWork", "WXWork.exe"),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "WXWork", "WXWork.exe") : ""
  ].filter(Boolean);
  return candidates.find((file) => fs.existsSync(file)) || "";
}

export function listWeComWindows() {
  const windows = desktopCall("windows");
  return {
    main: windows.find((w) => w.process === "WXWork" && w.title === "企业微信"),
    miniProgram: windows
      .filter((w) => w.process === "WeChatAppEx" && w.title)
      .sort((a, b) => b.w * b.h - a.w * a.h)[0] || null,
    all: windows
  };
}

export async function openWeComDesktop(config, logger) {
  let { main: win } = listWeComWindows();
  if (!win) {
    const exe = findWeComExe(config);
    if (!exe) {
      throw new Error("没有找到企业微信桌面客户端。请先安装企业微信桌面版（WXWork.exe），不要再使用官网首页登录。");
    }
    logger.info("正在启动企业微信桌面客户端：企业微信（不是官网宣传页）...");
    spawn(exe, [], { detached: true, stdio: "ignore" }).unref();
    for (let i = 0; i < 30 && !win; i += 1) {
      await sleep(1000);
      win = listWeComWindows().main;
    }
  }
  if (!win) throw new Error("企业微信桌面客户端启动后没有找到主窗口，请手动打开企业微信后重试。");
  desktopCall("focus", { hwnd: win.hwnd });
  logger.info("已切换到企业微信桌面客户端。");
  return win;
}
