# 星启Ai · 前端修改指南（FRONTEND.md）

> 目的：让你快速找到「想改的东西在哪个文件的哪一行」，并知道改完之后和 后端 API 的契约。
> 行号以当前版本 `public/app.js`（约 3530 行，ES Module，**无构建、无打包器**）为准；改动后行号会偏移，**以函数名为准搜索**。

---

## 1. 前端由什么组成

```
public/
├─ login.html          登录页（独立页面；内含 CSS + ~850 行内联 <script type="module">）
├─ workspace.html      工作台（主页面；所有面板都在这一份 HTML 里，靠 hidden 切换）
├─ app.js              ★ 主逻辑（3530 行，136 个函数；原站明文代码，星启Ai 未改其内容）
├─ face-review.mjs     人脸检测/姿态/关键点/度量（MediaPipe，纯前端）
├─ reference-profile.mjs 参考脸档案的 landmarks/标记投影
├─ automatic-mask.mjs  自动蒙版/人像区域分割
├─ video-references.mjs 视频抽帧做参考
├─ hairstyle-catalog.mjs 发型预设目录（纯数据）
├─ xingqi-admin.js     ★ 星启Ai 新增：管理员弹窗（账户管理 + AI 接口状态）
├─ xingqi-theme.css    ★ 星启Ai 新增：星空主题（覆盖 style.css 的绿色主题）
├─ style.css          原站基础样式（已把绿色字面量重映射为蓝紫色）
└─ vision/v1/…        MediaPipe 模型 + wasm 资源（约 43MB，浏览器加载）
```

★ = 星启Ai 自研/改过的文件。**其余（app.js / 4 个 .mjs / style.css 结构）来自原站逆向，不建议大改。**

加载关系（`workspace.html` 末尾）：
```html
<script src="/app.js" type="module"></script>
<script type="module" src="/xingqi-admin.js"></script>
```
`app.js` 用原生 `import` 引入 5 个本地模块（无需打包）。`login.html` 的脚本是内联的，不依赖 app.js。

---

## 2. 页面结构（workspace.html）

三个模式（顶部 `data-mode` 按钮 + `navigate(step)` 切换 `hidden`）：

| 模式 | data-mode | 面板（`data-pane` / id） | 说明 |
|---|---|---|---|
| AI 换脸 | `swap` | `target` / `profile` / `prompt` / `review`（在 `#swap-flow` 里） | 目标图 → 参考档案 → 提示词 → 成品验收 |
| AI 生图 | `create` | `#create-compose`（生图）、`#hair-edit`（换发型）、`#portrait-edit`（换背景/衣服）、`#create-history-panel`、`#create-result` | 创意工作台 |
| 风格库 | `styles` | `#style-cards` | 风格卡管理 |

其它关键区域：
- 右侧 `.settings` 面板（`#provider` 下拉、`#compatible-settings` 兼容 API 表单、换脸条件/发型/参考图、额度）— **line 292+**
- `#output-jobs` 顶部任务条（出图队列状态）— line 18
- `#xq-admin` 管理员 `<dialog>` — line 348，由 `xingqi-admin.js` 控制
- 标题/品牌：`.brand`（line 11）：`<h1>星启Ai</h1><span class="brand-sub">星启创作台</span>`

**常用 DOM id 一览**（改样式/加元素时用）：
- 换脸：`#target-file` `#stage` `#ref-file` `#refs` `#prompt` `#reference-prompt` `#final-prompt` `#analyze-target` `#analyze-reference` `#generate` `#review-title` `#result` `#save` `#swap-download`
- 生图：`#create-idea` `#create-style` `#create-angle` `#create-plan` `#create-summary` `#create-prompt` `#create-locks` `#create-generate` `#create-revision` `#create-refine` `#create-review` `#create-history` `#create-image` `#create-result`
- 切换：`.workflow [data-mode]`、`#swap-flow [data-step]`、`[data-pane]`
- 管理/接口：`#xq-admin-open` `#xq-admin` `#xq-users-body` `#xq-ai-status`；`#provider` `#compatible-settings` `#compatible-test` `#compatible-status` `#codex-connection`

---

## 3. app.js 全景：从「用户点一下」到「出图」

```
登录成功 (cookie face_session)
   │   workspace.html 加载 → app.js 顶层 await：
   ├─ await readAccount() → GET /api/account/current（无会话 → 跳登录）
   ├─ loadProviderConfig() → GET /api/config（codex/compatible/swapHair）
   ├─ loadCompatibleForm() → GET /api/compatible-api（仅 owner/customer 且选了兼容 API 时）
   ├─ restoreWorkspace() → 恢复草稿/历史/参考档案
   └─ setInterval(refreshOutputJobs, 3000)   ← 顶部任务条轮询
```

### 3.1 公共基础（app.js 开头）
| 行号 | 符号 | 作用 |
|---|---|---|
| 8 | `byId(id)` | `document.getElementById` 简写（全文件大量使用） |
| 9 | `cloud` | 读 `<meta name="face-studio-cloud">`，本版本恒为 true |
| 10-11 | `readAccount()` | `GET /api/account/current` |
| 12 | `returnToLogin()` | 跳 `/?session-ended` |
| 111 | `navigate(step, sharedProfile=false)` | 切模式/切 pane，写 `sessionStorage` 记住上次 pane |
| 304 | `report(message, error)` | 底部 `#status` 状态提示 |
| 341 | `setBusy(value)` | 生成期间禁用所有按钮（用 `busy` 全局量） |
| 368 | `show(view)` | 换脸画布 原图/编辑 视图切换 |
| 1165 | `send(path, data, key, provider, signal)` | **所有 JSON API 的统一请求入口**（加 `X-Face-Account` 头、`provider` 字段、401 跳登录） |
| 1351 | `uploadJSON(...)` | XHR 大文件上传（进度条、超时、断线判定） |
| 1417 | `submitOutput(id,data,context,key,progress)` | 提交出图任务，断线自动用同一 id 重试 |
| 1437 | `queueOutput(...)` | 提交 + 每 2 秒轮询直到 done/failed |
| 1188 | `getOutputJob(id, includeResult)` | `GET /api/output-jobs/:id[?result]` |

### 3.2 换脸流程（功能↔代码）
| 用户动作 | 前端入口（函数，行号） | 调用的 API |
|---|---|---|
| 上传目标图 | `loadTarget` (435) / `#target-file` change (2171) / 拖入 `#empty` | —（本地 canvas） |
| 在图上圈选人脸 | `drawSelection` (486)、`point`/`dragShape`/`redraw` | — |
| 上传参考自拍（档案） | `importReferencePhotos` (2200) / `#ref-file` (2192) | —（IndexedDB + MediaPipe） |
| 「AI 分析目标图」 | `analyze('target')` (1456) → `uploadAnalysis` (1396) | `POST /api/analyze` |
| 「AI 分析参考」 | `analyze('reference')` | `POST /api/analyze` |
| 生成前的脸部/几何检查 | `inspectTargetRegion`（face-review.mjs）、`measureView`、`skinProfile` (1156) | —（本地） |
| 点「生成 / 开始出图」 | `generate(optimized, previous)` (1632) → 蒙版 `automaticCoverage`(automatic-mask.mjs)/`buildMaskImages` (1533) → `queueOutput` | `POST /api/output-jobs`（`create` 为空 → kind=swap） |
| 结果回来以后 | `reviewSwapAttempt` (1752) → `compareSwapGeometry`、`/api/visual-check`（视觉复核） | `POST /api/visual-check` |
| 视觉复核/修改草稿 | `reviewSwapAttempt` 内用 `/api/visual-check` 返回 `draft`；`withProportionGuidance` (1742) | `POST /api/visual-check` |
| 下载成片 | `downloadResult` (2291) / `#swap-download` (2302) | `/api/output-jobs/:id?download` |
| 保存成片到 outputs | `save` 按钮 (2307) | `POST /api/save` |
| 保存草稿 | `saveSwapDraft` (184) → `snapshotSwapDraft` (176) | `POST /api/swap-draft` |
| 页面刷新恢复 | `restoreWorkspace` (3508) → `restoreSwapDraft` (240) | `GET /api/swap-draft` |
| 「开始处理/自动处理」(compose) | `#compose` (2339) | 以上串联 |

**换脸提交给 `/api/output-jobs` 的 `data` 关键字段**（后端 `processJob` 会读）：
`original`（目标原图 dataURL）、`markup`（带圈选标记的图）、`references[]`（参考自拍 dataURL 数组）、`finalPrompt`（最终提示词）、`prompt`、`referencePrompt`、`changeHair`、`hairDescription`、`quality`。`context` 为 `{}`（cloud=true 时）。

**返回约定**：`GET /api/output-jobs/:id?result` → `{ result: { image: "data:image/png;base64,...", jobId } }`；前端 `queueOutput` 返回这个 `.result`。

### 3.3 AI 生图 / 换发型 / 换背景换衣服（创意流程）
| 用户动作 | 前端入口 | API |
|---|---|---|
| 输入想法 → 「生成拍摄方案」 | `makeCreativePlan(key)` (2701) → `creativeTask` (2565) | `POST /api/creative-plan {kind:'plan'}` |
| 选风格卡 | `renderStyleChoices` (2538)、`#create-style` change | — |
| 「生成图片」 | `generateCreative(revise=false)` (2849)，内部调 `queueOutput(request, snapshot)` | `POST /api/output-jobs`（`data.create=true` → kind=creative） |
| 「按要求修改」（V2/V3…） | `generateCreative(true)` | 同上（带 `baseImage`） |
| 换发型（`#hair-edit`） | `#hair-generate` (3081) → `creativeTask('hair', ...)` | `POST /api/output-jobs` |
| 换背景/换衣服（`#portrait-edit`） | `runPortraitEdit(generate)` (3284) → `portrait-plan` 先 `POST /api/creative-edit-plan`，生成走 `queueOutput` | `POST /api/creative-edit-plan`、`POST /api/output-jobs` |
| 视觉复核（对照风格图） | `reviewCreative(focus)` (3363) | `POST /api/creative-plan {kind:'review'|'light-review'|'hair-review'}` |
| 版本历史 | `renderCreativeHistory` (2772) / `showCreativeVersion` (1270) | `GET /api/creative-history` |
| 恢复历史版本 | `restoreCreativeWorkspace` (3474) | `GET /api/creative-history` |
| 继续修改（采纳复核建议） | `#create-revision` (2849 里的 `revision`)、`#create-adopt-review` | —（然后再次 `generateCreative(true)`） |

**前端对 `/api/creative-plan` 的返回结构要求**（后端已实现，改前端时不要破坏）：
- `kind:'plan'` → `{ styleId, summary, prompt, angle: 'front'|'left'|'right', features: [{key,name,detail}] }`
- `kind:'style'` → `{ title, tags, prompt, notes, angle }`
- `kind:'review'|'light-review'|'hair-review'` → `{ findings: [{name, issue}], revision }`

**生图任务返回约定**：`GET /api/output-jobs/:id?result` → `{ result: { version: { id, series, image, title, prompt, stylePrompt, angle, locks, stylePhoto, parentId, ... } } }`；
`generateCreative` 内部就是 `({ version: saved } = await queueOutput(request, snapshot, ...))`。

### 3.4 风格库
- `renderStyles` (2637) 渲染 `#style-cards`；`analyzeStyleCard` (2605) 调 `POST /api/creative-plan {kind:'style'}`；`styleSave` (2551) 调 `POST /api/style-library`；删除 `POST /api/style-library/remove`；`outlineRatios`/`readOutline`/`rankStylesByFace` 做按脸型匹配（纯本地）。

### 3.5 管理员（独立文件 `xingqi-admin.js`）
- 仅 `account.role === 'owner'` 时显示 `#xq-admin-open` 并挂载事件（`boot()`，第 84 行）。
- 打开弹窗 → `GET /admin/users` 列账户、`GET /api/compatible-api` 显示 AI 状态；按钮调 `POST /admin/user`（action: create/quota/set-password/disable/enable/delete）与 `POST /api/compatible-api/test-analysis`。
- 要加新的管理功能，直接往这个文件加（与 app.js 无耦合；只有 DOM 上的 `#xq-admin` dialog 在 workspace.html）。

### 3.6 登录页（login.html）
内联脚本自己处理 `/api/account/login` 等；星启Ai 在文件末尾加了两段让「账号密码」为默认、隐藏激活码入口：
```html
<script type="module" id="xq-default-password">document.getElementById("use-password")?.click();</script>
<script type="module" id="xq-hide-activation">document.getElementById("use-activation")?.closest("button")?.setAttribute("hidden","");</script>
```
要改登录页样式：`xingqi-theme.css` 的 `login page` 段；要改文案：login.html 里的 HTML。

---

## 4. 后端 API 契约（前端能改的前置）

所有 `/api/*` 走 fetch JSON，带 Cookie `face_session`；写操作带 `X-Face-Account: <account.id>` 头（`accountHeaders`，见 app.js 顶部）。**统一请求走 `send(path, data, key, provider, signal)`**（app.js:1165）。

| 方法 | 路径 | 前端调用点 | 请求 → 响应（关键字段） |
|---|---|---|---|
| GET | `/api/account/current` | `readAccount()` | `{id,name,role,disabled,mustChange,imageQuota:{...}}` |
| POST | `/api/account/login` | login.html | `{name,password,remember}` |
| POST | `/api/account/logout` | `#sign-out` (49) | — |
| GET | `/api/config` | `loadProviderConfig()` (1877) | `{configured,codex,codexOwnerLogin,compatible,cloud,swapHair}` |
| GET/POST | `/api/compatible-api` | `loadCompatibleForm` (1125)、form submit (1960) | 字段 `baseURL,vision('responses'|'chat/completions'),analysisModel,imageModel,key,enabled`；GET 只回 `hasKey`，不回 key |
| POST | `/api/compatible-api/test-analysis` | `compatibleTest` click (1981) | 发一张 1×1 样图；`{ok:true,result:{...}}` |
| POST | `/api/analyze` | `analyze()` (1456) | 请求 `{kind:'target'|'reference',image 或 references[],hairReference?,changeHair,hairDescription}` → `{prompt,hairDescription}` |
| POST | `/api/creative-plan` | `makeCreativePlan` / `reviewCreative` / `analyzeStyleCard` | 见 3.3 |
| POST | `/api/creative-edit-plan` | `runPortraitEdit` (3284) | `{editKind:'background'|'outfit',garmentPart,description,editReference?,baseImage}` → `{prompt,clarification}` |
| POST | `/api/visual-check` | `reviewSwapAttempt`/`face-review.mjs` `draftRetry`（经 `compactVisualReview` 压缩图片） | `{prompt,original,markup,candidate,reference,hairReference,shape,marks,expectedMarks,measurements,swapProportion,...}` → `{checks:[{group,item,decision:'保留'|'修正',reason}],unmeasurable[],draft,feedback}` |
| POST | `/api/output-jobs` | `submitOutput` (1417) | `{id,data,context,provider}` → job `{id,kind,state,created,updated}`；**data.create=true 即 creative** |
| GET | `/api/output-jobs` | `refreshOutputJobs` (1222) | 最近 20 条 job 列表 |
| GET | `/api/output-jobs/:id` | `getOutputJob` (1188) | `?result` 见 3.2/3.3；`?preview`/`?download` 返回图片字节 |
| POST | `/api/edit` | （cloud 模式少用） | 直接出图 `{image}` |
| POST | `/api/save` | `save` 按钮 (2307) | `{image}` → `{filename}` |
| GET/POST | `/api/swap-draft` | `restoreSwapDraft`/`saveSwapDraft` | 整份草稿 JSON（含图片 dataURL，体积大） |
| GET/POST | `/api/style-library`（+`remove`） | `renderStyles` 等 | 风格卡数组 / 卡片对象 |
| GET/POST | `/api/creative-history`（+`favorite`） | `restoreCreativeWorkspace` 等 | 版本数组（含 `image`、`series`、`parentId` 等） |
| GET/POST | `/admin/users`、`/admin/user` | `xingqi-admin.js` | 仅 owner；`{action:'create'|'quota'|'set-password'|'disable'|'enable'|'delete'|'role', ...}` |
| GET | `/api/default-reference` | `#default-pick` | 本机版返回 400（未实现） |
| POST | `/api/side-landmarks`、`/api/target-view` | 边缘功能 | 本机版返回空结构（简化实现） |

---

## 5. 常见改动配方（照着改）

### 5.1 改品牌名 / 文案 / 标题（最常做）
- 页面标题：`workspace.html` line 6（`<title>星启Ai · 星启创作台</title>`）；`login.html` line 6（`<title>登录 · 星启Ai</title>`）。
- 顶部品牌：`workspace.html` line 11：`<h1>星启Ai</h1>`、`<span class="brand-sub">星启创作台</span>`；登录页 `.account-shell h1`。
- 管理员弹窗小标题：`workspace.html` 的 `<small>星启Ai · 管理员</small>`；`xingqi-admin.js` 里的状态文案（如 `已启用 · …`）。
- 按钮/空状态文案：全局搜索 `workspace.html` 里的中文。
- ⚠️ 不要改这些 id/class（app.js 依赖）：`#provider`、`.brand`、`data-mode`、`data-step`、`data-pane`、`#empty`、`#stage` 等；只改文字内容或新增不带旧 id 的节点。

### 5.2 改颜色 / 主题（星空主题）
全部在 `public/xingqi-theme.css`：
```css
:root {
  --base:#070a1a; --panel:#0e1330; --edge:#2a3266; --ink:#eef1ff;
  --accent:#8b9cff; --accent2:#c084fc; --accent3:#4cc9f0; --ok:#7ee7c7; --warn:#ffb454; --danger:#ff8fa3;
  --glow: 0 0 0 1px rgba(139,156,255,.25), 0 0 24px rgba(139,156,255,.22);
}
```
- 想换主色（比如金色/青色）：改 `--accent`、`--accent2`、`--accent3` 和 `--glow` 里的 RGB 值即可，全套渐变/发光/导航 pill/按钮/滚动条都跟着走。
- 想关掉星空：删 `body::before, body::after` 那条规则（约 line 37-77）。
- `style.css` 是原站基础样式（占位色已由绿→蓝紫），一般不需要动；要动就记得 `xingqi-theme.css` 加载在它之后（会覆盖）。

### 5.3 加/改一个按钮或功能（示例：在生图面板加一个「重新生成方案」按钮）
1. `workspace.html` 里在 `#create-brief` 附近加 `<button id="create-replan" type="button">重新生成方案</button>`。
2. `app.js` 里搜索 `byId('create-plan').addEventListener`（约 line 3358，同一处绑定 `create-generate`、`create-refine`），照抄一行，把 id 换成新按钮，调用 `() => creativeTask('create', '正在匹配风格并生成方案…', async (key) => { await makeCreativePlan(key); return '已重新生成。'; })`。
3. 不改后端的话，直接用现成 API（`/api/creative-plan`）。要新接口再改 `server.mjs` 加 route。
4. 新元素 id 别和旧的冲突；**这是给文件末尾事件区加代码**，不要动原有函数。

### 5.4 想换/加 AI 功能（前端视角）
后端只有两个调用入口（`chatJSON` 和 `imageGenerate`），前端**只和 `/api/*` 说话**：
- 加一个「AI 帮我想提示词」功能 → 在 `app.js` 里用 `send('/api/creative-plan', {kind:'plan', idea, ...})` 或新增 `POST /api/xxx`（在 server.mjs 里加）。
- 想换模型/换服务商：**不用动前端**，改网页「兼容 API」表单或 `.env`（见 README「接入 AI 接口」）。前端里的 `#provider` 只决定显示哪张表单（`compatible` → 显示 `#compatible-settings`）和把 `provider` 字段传给后端（后端目前**不看**这个字段，永远用同一份配置）。
- ⚠️ 如果要在前端直接 fetch 第三方 API 拿 key：**别这么做**（key 会暴露给浏览器）；都走后端。

### 5.5 想改 AI「提示词风格」/ 生图方案内容
- 生成提示词的系统提示词在 `server.mjs`（搜 `你是 AI 影像编辑的提示词工程师`、`你是 AI 人像摄影策划`、`你是 AI 生图的质检员` 等），改那里；前端只是抛输入、显示输出。
- 纯前端的提示词拼接在 `generate()`（1632）：`finalPrompt = [finalPrompt.value.trim() || '把参考自拍的面部特征换到圈选人物上…', promptFields.target.value, promptFields.reference.value, marks && ...]`；生图在 `generateCreative`（2849）的 `stylePrompt/description`。
- 「拍摄方案」的 4 个锁定要点 `features` 来自 `/api/creative-plan` 的返回，`renderCreativeLocks`（2751）渲染。

### 5.6 调 UI 布局 / 响应式
- 整体布局在 `style.css`（`.workspace` 网格、`.panel`、`.settings`）；`xingqi-theme.css` 里对 `.workspace` 等有覆盖。
- 你想**真正换一种排版**（之前你说过和原站一样），建议新建 `public/my-layout.css`，在 `workspace.html` 的 `xingqi-theme.css` 之后再加一行 `<link rel="stylesheet" href="/my-layout.css">`，按新布局覆盖 `.workspace`、`.panel`、`.settings`、`.workflow` 等类。不要改 app.js 的 id/结构，否则 JS 找不到元素。
- 隐藏不需要的面板：直接在 HTML 给对应元素加 `hidden` 属性即可（但 app.js 可能把它设回显示，优先用 CSS `display:none !important`）。

### 5.7 登录页
- 默认账号密码登录 + 隐藏激活码：由 `login.html` 底部两段 `<script type="module" id="xq-...">` 完成，删掉就回到原站默认（激活码）。**本机 mock 的激活码接口返回 400**，所以建议保留。
- 登录逻辑：`login.html` 内联脚本 `bind(form, action)`（line 176）、`perform(button, action)`（184）。
- 原站 login.html 内联脚本还有 `initActivations`(239)、`initImageCards`(429)、管理面板 `openPanel`(842) 等大段代码——本机版后端对 `/api/account/activation`、`image-card` 一律返回 400，这些是死代码，不要误以为能用。

---

## 6. 必须知道的坑（改之前请读）

1. **`app.js` 是原站 1:1 明文**（SHA256 `1F143CF7…` 与抓取件一致），单文件 3500 行、全局变量强耦合（`references/history/versions/styleCards/creativePlan/creativeResult/busy/selection…`）。**不建议大规模拆文件重写**；正确做法是：改文案/样式 → 直接在 HTML/CSS 里改；加功能 → 在文件末尾或事件绑定处加函数，调用已有 `send()` / `queueOutput()`；要新模块 → 新建 `.mjs` 用 `import` 引进来。
2. **`cloud = true` 是原站模式**：`app.js` 里大量 `cloud ?` 分支（如 `usesOfficialAPI()` 永远 false、`#api-key` 会被 `.remove()`）。你在 local 模式看到的 `api` 选项代码是死分支，别改它。
3. **「服务器 Codex」是占位名**：`#provider` 初始只有 `codex` 一个 option，`loadProviderConfig` 后才 `add` 上 `compatible`。后端 `/api/config` 写死 `codex:'ready'`，服务端没有 Codex 逻辑；**真正生效的是「兼容 API」**。⚠️ 已知 UX 陷阱：刷新页面后 `#provider` 回到 `codex`，要手动改成「兼容 API」（或管理员填 `compatible` 设置）。见 5.8 可选修复。
4. **`sessionStorage` 记 pane**：`navigate` 用 `face-studio-swap-pane:<account.id>` 记住上次 pane；调试时清掉这个键可回默认。
5. **`X-Face-Account` 头**：写请求要带；用 `send()` 自动带。自己写 fetch 时别忘了 `accountHeaders`。
6. **大图片走 JSON dataURL**：`send()` 会 `JSON.stringify`——上传大图用 `uploadJSON()`/`uploadAnalysis()`，不要用 fetch 直接传巨大 body。前端分析前会用 `analysisPreview` 把图缩到 960/1536（省流量、省钱）。
7. **出图是异步队列**：`queueOutput` 每 2 秒轮询（最长到完成/失败）；**不要直接 await `/api/output-jobs` 的结果**。任务 id 由客户端生成（`crypto.randomUUID`），断线重连沿用同 id。
8. **api key 永远在后端**：`GET /api/compatible-api` 只返回 `hasKey`；「测试分析」由服务端发 1×1 样图。前端表单里的 key 输入框 submit 后由 `showCompatibleSettings` 清空。
9. **DOM id 是 JS 的契约**：改 `workspace.html` 结构时保持所有 `id`（app.js 用 `byId('...')` 199 个不同 id）。若真要改 id，就必须同步改 app.js 的 `byId('旧id')`。
10. **`data-pane`/`data-step`/`data-mode` 属性**：`navigate()`/初始绑定依赖它们，不要重命名。
11. **测试脚本** 依赖特定 id（`test-xingqi.mjs` 用 `#xq-admin-open`、`#provider`、`#xq-users-body`、`#xq-ai-status` 等）。改这些会影响测试。
12. `app.js` 顶部有 **top-level await**（`await readAccount()`）——只能作为 module 加载（`type="module"` 已有）；`xingqi-theme.css` 必须在 `style.css` 之后加载。

### 5.8 （可选）让「兼容 API」成为默认选项（修 UX 陷阱）
当前：`loadProviderConfig()` 只把 `compatible` 加进下拉，但不会自动选中。
如果想默认选兼容 API（配置已启用时），在 `loadProviderConfig()` 里（约 line 1886 之后）加：
```js
if ((compatible || canConfigureCompatible) && providerSelect.querySelector('option[value="compatible"]') && !providerSelect.dataset.userPicked) {
  // 只在用户没手动改过时切过去；保存一次用户选择到 sessionStorage 即可
}
```
> 注意：`providerSelect` 的 change 现在只调用 `renderProvider`；要持久化就 `sessionStorage.setItem('xq-provider', value)` 并在 `loadProviderConfig` 末尾读回。**改动前先备份 app.js（或用 git）；改后跑 `test-xingqi.mjs` 验证。**
> 这个修复我**没有**替你改（为保持原站 app.js 不变），需要可以让我来做。

---

## 7. 修改后怎么验证

```powershell
# 1) 启动（本机，监听 127.0.0.1:8787）  —— 可在项目目录双击 start.bat
cd C:\Users\35185\Documents\deepseek-harness\default-workspace\local-face-studio
node server.mjs

# 2) 无头 Chrome（只做 UI 冒烟，不调用真实 AI 费用）
# 起一个带 CDP 的 Chrome：
#   chrome --headless=new --remote-debugging-port=9333 --user-data-dir=<临时目录> about:blank
node test-xingqi.mjs <截图输出目录>        # 登录页主题 / 工作台 / 管理员弹窗 / 创建账户；会新建 testuser
# 3) 按需：test-ai-ui.mjs（测兼容 API 表单+测试分析，要已配置 AI）、test-creative-ui.mjs（AI 生图 plan，要真调用 API）
```
- 改了 `app.js` 语法错：浏览器控制台（CDP 的 `Runtime.exceptionThrown`）会报；也可 `node --check public/app.js`（ESM 语法能查一部分，但 `node --check` 对 module 需要 `.mjs`/package type=module——项目 `package.json` 有 `"type":"module"`）。
- 改了 HTML：确认所有 `id` 未丢（可跑 `test-xingqi.mjs`，它检查 `#provider`、`#xq-admin-open` 等）。
- 改了 CSS：开页面看 computed style / 截图（`xingqi-theme.css` 是最后加载，覆盖 `style.css`）。

---

## 8. 一张图总结「想改 X 去哪里」

| 想改 | 文件 | 位置 / 符号 |
|---|---|---|
| 标题/品牌/文案 | `workspace.html`、`login.html` | `<title>`、`.brand`、各按钮文字 |
| 颜色/星空/玻璃效果 | `xingqi-theme.css` | `:root` 变量、`body::before` 星空 |
| 布局/两栏/排版 | `style.css` + 新建覆盖 css | `.workspace`、`.panel`、`.settings` |
| 管理后台（账户/额度/AI状态） | `xingqi-admin.js` + `workspace.html` 的 `#xq-admin` | `boot()`、`renderUsers`、`loadAiStatus` |
| 换脸流程/提示词拼接 | `app.js` | `analyze`(1456)、`generate`(1632)、`reviewSwapAttempt`(1752) |
| 生图流程/方案 | `app.js` | `makeCreativePlan`(2701)、`generateCreative`(2849)、`renderCreativeResult`(2808) |
| 出图队列/轮询 | `app.js` | `submitOutput`(1417)、`queueOutput`(1437)、`refreshOutputJobs`(1222) |
| 人脸检测/姿态/蒙版 | `face-review.mjs`、`automatic-mask.mjs`、`reference-profile.mjs` | 纯本地算法 |
| 发型预设列表 | `hairstyle-catalog.mjs` | 纯数组数据 |
| 接口（新增/改字段） | `server.mjs` | `route('POST', '/api/...')`、`chatJSON`、`imageGenerate`、`processJob` |
| AI 提示词/模型/接口地址 | `server.mjs` 的提示词 + 网页兼容 API 表单/`.env` | 搜「你是 AI」「/api/compatible-api」 |
