# 企业微信在线教学平台 · 自动播放助手

> **入口更正（v1.1.1）**：企业微信官网首页和网页登录页面向企业管理员，不是个人企业微信登录。默认启动方式已改为唤起本机 **企业微信桌面客户端**（WXWork.exe），不再打开官网宣传页。

本项目现在分为两部分：

- **桌面端自动播放（默认，launchMode = "wxwork"）**：唤起企业微信桌面客户端，进入 工作台 > 在线教学平台 > 心理健康教育，自动检查课程活动；已完成视频跳过，未完成的视频按正常倍速播放到 100%，再用页面底部“下一节”链接继续。
- **网页版自动播放（可选，launchMode = "browser"）**：基于 Playwright 的普通网页课程助手，按 1 倍速播放 `<video>`、自动翻节、保存进度、遇到测验停下。

**实现方式**：中山大学“在线教学平台”的课程运行在企业微信桌面客户端内的小程序容器 WeChatAppEx 里。桌面端模式通过 Windows 自带的 OCR 定位“在线教学平台 / 章节资料 / 跳至”等控件，用点击和键盘操作小程序，并用剪贴板（Ctrl+A / Ctrl+C）读取 H5 活动页的播放进度、视频时长与完成状态。

## 网页版能力范围（launchMode = "browser"）

- 打开持久化浏览器（复用本机 Edge），手动扫码登录后保存会话
- 自动寻找页面及其 iframe 中的 `video` 元素并播放
- 以正常速度播放；若页面速度超过 `1x` 会恢复为 `1x`
- 视频结束后等待自动跳转，或点击“下一节 / 下一章 / 下一课”
- 本地记录完成章节（`.data/state.json`）
- 检测到“开始答题 / 单选题 / 判断题”等测验内容时停止并提示
- `discover` 输出页面 Frame、视频和按钮结构，用于按实际页面调整选择器

不包含：账号密码存储、验证码绕过、倍速/拖动进度、自动答题、自动提交考试、反检测或绕过平台限制。

## 环境要求

- Windows 10/11
- Microsoft Edge（配置 `browser.channel = "msedge"`；也可改为 `"chrome"`）
- Node.js 20 及以上；便携包已自带 Node 运行时，源码目录首次启动时也会自动补齐

## 点击即用（默认：企业微信桌面端）

直接双击项目根目录的 **[启动助手.bat](<启动助手.bat>)**。

默认 `launchMode = "wxwork"` 时的行为：

1. 自动寻找便携 Node 或本机 Node；找不到时从 nodejs.org 下载官方 LTS 便携版到 `runtime/`。
2. 如果缺少 `node_modules`，自动执行一次依赖安装，不需要手动输入 npm 命令。
3. 自动寻找并唤起本机 **企业微信桌面客户端**（`WXWork.exe`）；需要先在企业微信里登录好。
4. 自动点击 工作台 > 在线教学平台 > 心理健康教育，打开“章节资料”并进入 H5 活动页。
5. 从课程第一个活动开始逐个检查：非视频活动跳过，已完成视频跳过，未完成视频按正常倍速播放到 100% 后点底部“下一节”继续。

`重新登录.bat` 会唤起企业微信桌面端并给出登录/进入课程提示；`查看进度.bat` 继续查看本地完成记录。

运行期间请保持企业微信窗口打开、电脑解锁，尽量不要同时移动鼠标或操作键盘。Windows 需要安装“中文（简体）”OCR 语言组件（中文 Windows 默认自带）。窗口不要最小化。

## 网页版自动播放（可选）

如果你有普通的网页课程地址（不是企业微信小程序），把 [config.json](<config.json>) 的 `launchMode` 改为 `"browser"`，并在 `courseUrl` 填课程完整地址，然后双击启动助手或运行 `node scripts/launch.mjs`。之后流程与旧版一致：扫码登录、自动播放、自动下一节、本地记录进度。

## 便携压缩包

仓库 Release 提供 `wecom-course-assistant-win-x64.zip`。下载解压后双击里面的 `启动助手.bat` 即可，压缩包内已经带有 Node 运行时和依赖。

本地重新打包：

```bash
npm run package
```

产物在 `dist/wecom-course-assistant-win-x64.zip`。

## 命令行（可选）

| 命令 | 作用 |
| --- | --- |
| `node scripts/launch.mjs` | 按 launchMode 启动：默认唤起企业微信桌面端；browser 模式自动登录并播放 |
| `node bin/wecom-course.js login` | 默认唤起企业微信桌面端；browser 模式下打开浏览器保存课程页面地址 |
| `node bin/wecom-course.js run` | 开始自动播放 |
| `node bin/wecom-course.js discover` | 导出当前页面结构到 `.cache/discover.json` |
| `node bin/wecom-course.js status` | 查看本地进度 |
| `node bin/wecom-course.js doctor` | 环境自检 |
| `node bin/wecom-course.js run --config my.json` | 使用另一份配置 |

## 配置说明（config.json）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `launchMode` | `wxwork` | `wxwork` 唤起企业微信桌面客户端；`browser` 使用网页自动播放 |
| `wxwork.exePath` | 空 | 企业微信桌面端路径；留空自动在 Program Files 中查找 |
| `desktop.pollMs` | 10000 | 播放时轮询进度的间隔 |
| `desktop.stallTimeoutSec` | 180 | 播放进度停滞多久算卡住 |
| `desktop.maxItems` | 200 | 单次最多检查的活动数 |
| `desktop.materialActivityTexts` | 见文件 | 从“章节资料”列表进入 H5 页时尝试点击的活动标题 |
| `desktop.entryActivityTexts` | 见文件 | 备选入口标题，页面结构变化时调整 |
| `startUrl` | `https://work.weixin.qq.com/login` | browser 模式 `login` 打开的入口 |
| `courseUrl` | 空 | browser 模式可直接填课程完整地址；留空则使用 `login` 保存的地址 |
| `browser.channel` | `msedge` | 浏览器通道；`msedge` / `chrome` / 空字符串 |
| `browser.headless` | `false` | 必须保留有头模式，登录和播放都需要界面 |
| `navigation.entryText` | `在线教学平台` | 找不到视频时尝试点击的文字入口 |
| `navigation.courseText` | `心理课` | 第二步点击的课程文字 |
| `course.videoSelector` | `video` | 视频元素选择器 |
| `course.chapterLabelSelector` | 空 | 章节标题选择器，用于区分视频地址相同的章节 |
| `course.nextSelectors` | 见文件 | “下一节”按钮候选选择器，按顺序尝试 |
| `course.playSelectors` | 见文件 | `video.play()` 失败时尝试点击的播放按钮 |
| `course.quizPatterns` | 见文件 | 出现这些文本时停止，视为测验 |
| `course.skipCompleted` | 未设置 | 设为 `true` 时，起始位置已完成章节会先尝试跳过 |
| `timing.pollMs` | 5000 | 轮询播放进度的间隔 |
| `timing.nextWaitMs` | 8000 | 视频结束后等待自动跳转或新视频加载的时间 |
| `timing.stallTimeoutSec` | 240 | 进度多久没变化算卡住 |
| `timing.maxRuntimeMin` | 300 | 单次运行最长分钟数 |

## 页面结构不一样时怎么调

不同学校/企业的“在线教学平台”可能是独立站点或自建页面，按钮文字和 DOM 会不同。先运行：

```bash
node bin/wecom-course.js discover
```

打开 `.cache/discover.json`，查找：

1. 视频所在 frame 的 URL，以及 `videos[*].src`
2. 可见按钮里“下一节 / 下一章 / 继续学习 / 下一课”的实际文字
3. 章节标题元素，把它的 CSS 选择器填入 `course.chapterLabelSelector`

然后把实际按钮文字加入 `course.nextSelectors`，例如：

```json
"nextSelectors": [
  "button:has-text(\"下一节\")",
  "button:has-text(\"继续学习\")",
  ".chapter-next"
]
```

若视频在 iframe 内，程序会自动遍历所有 Frame 查找，无需额外配置。

## 文件与隐私

- `.data/profile/`：浏览器登录态（**不要提交到 Git**）
- `.data/state.json`：课程地址与完成记录（**不要提交到 Git**）
- `.cache/`：`login` / `discover` 结构快照和异常截图（**不要提交到 Git**）
- 以上目录均已写入 `.gitignore`

## 测试

```bash
npm test          # 单元测试
npm run test:e2e  # 可选：无头浏览器端到端播放测试（需要 ffmpeg）
```

## 已知限制

- 无法在未登录的情况下直接访问课程；首次必须由本人在浏览器里扫码登录。
- 平台如果使用自定义播放器、加密视频流、Canvas 渲染或强制人脸/随机弹题，视频元素可能不存在或无法自动继续，需要按 `discover` 的输出调整选择器，或手动完成该部分。
- 平台若将课程进度上报绑定到互动、测验、作业，本工具只负责播放视频与翻节，不处理这些任务。
- 平台规则可能要求学习时长由本人完成；是否使用、在什么范围内使用，由使用者自行判断。
