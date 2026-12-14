import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const folderName = "wecom-course-assistant-win-x64";
const outDir = path.join(dist, folderName);
const zipPath = path.join(dist, `${folderName}.zip`);
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const name of [
  "启动助手.bat", "重新登录.bat", "查看进度.bat",
  "config.json", "package.json", "package-lock.json", "LICENSE", "README.md",
  "bin", "src", "scripts", "node_modules"
]) {
  const source = path.join(root, name);
  if (!fs.existsSync(source)) throw new Error(`打包缺少文件：${name}`);
  fs.cpSync(source, path.join(outDir, name), { recursive: true });
}

// 拷贝便携 Node 运行时（优先使用项目 runtime/，否则使用当前运行的 node.exe 所在目录）。
const runtimeDir = path.join(outDir, "runtime");
fs.mkdirSync(runtimeDir, { recursive: true });
const localRuntime = path.join(root, "runtime");
const nodeSourceDir = fs.existsSync(path.join(localRuntime, "node.exe")) ? localRuntime : path.dirname(process.execPath);
fs.copyFileSync(path.join(nodeSourceDir, "node.exe"), path.join(runtimeDir, "node.exe"));
for (const name of ["npm.cmd", "npm", "npx.cmd", "npx"]) {
  const source = path.join(nodeSourceDir, name);
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(runtimeDir, name));
}
const npmSource = path.join(nodeSourceDir, "node_modules", "npm");
if (fs.existsSync(npmSource)) {
  fs.cpSync(npmSource, path.join(runtimeDir, "node_modules", "npm"), { recursive: true });
}
const licenseCandidates = [
  path.join(nodeSourceDir, "LICENSE"),
  path.join(localRuntime, "NODE_LICENSE.txt")
];
const licenseSource = licenseCandidates.find((file) => fs.existsSync(file));
if (licenseSource) {
  fs.copyFileSync(licenseSource, path.join(runtimeDir, "NODE_LICENSE.txt"));
} else {
  fs.writeFileSync(
    path.join(runtimeDir, "NODE_LICENSE.txt"),
    "Node.js is licensed under the MIT License.\nCopyright Node.js contributors. All rights reserved.\nLicense text: https://github.com/nodejs/node/blob/main/LICENSE\n",
    "utf8"
  );
}

// 便携包不需要 e2e/打包脚本，减少体积。
for (const extra of ["scripts/package-win.mjs", "scripts/e2e.mjs"]) {
  fs.rmSync(path.join(outDir, extra), { force: true });
}
fs.mkdirSync(path.join(outDir, ".data"), { recursive: true });
fs.writeFileSync(path.join(outDir, ".data", ".keep"), "", "utf8");

fs.rmSync(zipPath, { force: true });
execFileSync("tar.exe", ["-a", "-c", "-f", zipPath, "-C", dist, folderName], { stdio: "inherit" });

const size = fs.statSync(zipPath).size;
const sha256 = crypto.createHash("sha256").update(fs.readFileSync(zipPath)).digest("hex");
console.log(`打包完成：${zipPath}`);
console.log(`版本：${pkg.version}  大小：${(size / 1024 / 1024).toFixed(1)} MB`);
console.log(`SHA256：${sha256}`);
