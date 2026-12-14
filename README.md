# 企业微信在线教学平台 · 自动播放助手

一个基于 Playwright 的本地浏览器助手：登录一次后，按 **1 倍速**自动播放课程视频、检测视频结束并点击“下一节”，把完成记录保存在本地。遇到测验、考试、登录失效或播放停滞时会停下来并保存页面截图与结构。

## 能力范围

- 打开持久化浏览器（复用本机 Edge），手动扫码登录企业微信后保存会话
- 自动寻找页面及其 iframe 中的 `video` 元素并播放
- 以正常速度播放；若页面速度超过 `1x` 会恢复为 `1x`
- 视频结束后等待自动跳转，或点击“下一节 / 下一章 / 下一课”
- 本地记录完成章节（`.data/state.json`）
- 检测到“开始答题 / 单选题 / 判断题”等测验内容时停止并提示
- `discover` 输出页面 Frame、视频和按钮结构，用于按实际页面调整选择器

不包含：账号密码存储、验证码绕过、倍速/拖动进度、自动答题、自动提交考试、反检测或绕过平台限制。

## 环境要求

- Windows 10/11
- Node.js 20 及以上
- 已安装 Microsoft Edge（配置 `browser.channel = "msedge"`；也可改为 `"chrome"` 或留空使用 Playwright Chromium）

## 快速开始

```bash
npm install
npm run login
```

`login` 会打开浏览器：

1. 用企业微信扫码登录。
2. 进入 **工作台 > 在线教学平台 > 心理课**。
3. 点开任意一节，确认能看到视频播放器或章节列表。
4. 回到终端按 Enter，程序会保存当前页面地址到 `.data/state.json`，并把页面结构写入 `.cache/last-login.json`。

然后运行：

```bash
npm run doctor   # 可选：检查依赖、配置和浏览器
npm run run      # 开始自动播放
```

停止：在终端按一次 `Ctrl+C`，当前视频播完后退出；再按一次立即退出。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `node bin/wecom-course.js login` | 打开浏览器手动登录并保存课程页面地址 |
| `node bin/wecom-course.js run` | 开始自动播放 |
| `node bin/wecom-course.js discover` | 导出当前页面结构到 `.cache/discover.json` |
| `node bin/wecom-course.js status` | 查看本地进度 |
| `node bin/wecom-course.js doctor` | 环境自检 |
| `node bin/wecom-course.js run --config my.json` | 使用另一份配置 |

## 配置说明（config.json）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `startUrl` | `https://work.weixin.qq.com/` | `login` 打开的入口 |
| `courseUrl` | 空 | 可直接填课程完整地址；留空则使用 `login` 保存的地址 |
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
