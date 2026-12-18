# 分享链接（#17）· 给 C 组的 Agent 提示词

> 用法：把下面整段（从「你是 iart-daw-collab 项目的开发 agent」开始）复制给负责 C 组分享链接的成员 agent。
> 对应 issue：[#17 feat(client): share a clip through a URL](https://github.com/vigna0733/iart-daw-collab/issues/17)。

---

你是 **iart-daw-collab** 项目的开发 agent，负责 **C 组（DAW 主界面）的「分享链接」功能**（GitHub issue [#17](https://github.com/vigna0733/iart-daw-collab/issues/17)）。

## 项目背景

- 仓库：https://github.com/vigna0733/iart-daw-collab
- 类同步文档的网页音乐即兴工作站：多人在同一房间画谱（画线即音符）、提交音轨、按快照播放、用设备方位实时混音。
- 技术栈：pnpm monorepo —— `shared/`（模型/校验/协议，无运行时依赖）、`client/`（React 19 + Vite + TypeScript strict）、`server/`（WebSocket 房间，内存权威）。
- 当前状态：`main` 约为 `2b5494c`（v2.15 之后），`pnpm test` 174 passed（shared 64 + client 98 + server 12），`typecheck` / `build` 通过。**开始前先 `git switch main && git pull` 拿最新 `main`，并读 `docs/status.md` 的最新快照；以仓库为准，本提示词只是起点。**

## 必读（按顺序）

1. `docs/status.md` —— 能跑什么、契约与语义、代码地图、测试基线
2. `docs/requirements.md`（FR 清单、红线、变更记录）
3. `shared/README.md` —— tick/网格、`Project.key`、`Project.rhythm` / `loopBars`、`Clip.strokes`、提交/快照语义
4. `client/README.md` —— 工作台、编辑器、自测页入口
5. issue #17 正文与本文件

读完后，用不超过 10 行说明：你的设计（分享范围、URL 格式、还原方式）、要改的文件、是否影响契约、怎么验证。**没有契约影响；不需要服务器或协议改动。**

## 任务目标

把当前工作台的内容编码进 URL，另一台机器打开链接就能还原并立即播放，对齐参考站 [Draw a song](https://prakashcollective.com/draw-a-song/) 的 Share。

**推荐范围**（细节可以在 PR 里说明取舍）：

- 分享**当前选中的片段**：`Clip`（含 `notes` 与可选的 `strokes?`）+ 所属音轨的 `instrument` 与名称 + 工程设置子集（`bpm`、`timeSignature`、`grid`、`ppq`、`key?`、`rhythm?`、`loopBars?`）。带上工程设置是为了还原后音色/调式/节拍/循环都一致。
- 编码进 URL：`?song=<版本前缀 + 载荷>`（例如 `?song=v1.<base64url>`），URL 安全、UTF-8 安全；不要把原始 JSON 直接放 URL。
- 打开带 `song` 的链接时：
  1. 解析并校验（`validateClip` / `validateTrackContent` / `validateProject`）；
  2. **替换本地示例工作区**（`createDemoRoom()` 读到的 `DemoState`），把分享轨 `commitTrack` 成 `revision > 0`，这样按播放即可听到；
  3. 用 `persistDemoState` 写回（storage key `iart:night-signals:arrangement-v6`），并用 `history.replaceState` 去掉 URL 里的 `song` 参数（保留 `?editor=pianoroll` 等其它参数），避免刷新重复导入；
  4. 失败时给出可读提示，保留原工作区，不抛未捕获异常。
- UI：在工作台（`ArrangementPage` 的 `workspace-actions`）放「分享」按钮（如 `Share2` 图标，lucide-react 已是依赖），样式复用现有 `.secondary-button` 胶囊风格；当前片段无音符或未选中时禁用；点击生成链接并复制到剪贴板（`navigator.clipboard.writeText`，失败回退为提示里显示链接），用现有 `notice` 报「分享链接已复制」。
- **不做**：服务端/协议改动、房间协作分享、新增运行时依赖（NFR-2）。

## 要改 / 要参考的文件

- 模型与校验（`shared/src/`）：`model.ts`（`Clip`、`Note`、`ClipStroke`、`Project`、`createPlaybackSnapshot`）、`validation.ts`（`validateClip`、`validateTrackContent`、`validateProject`）、`rhythm.ts`（`ProjectRhythm`、`loopBars`）
- 本地示例工作区（`client/src/demo/`）：
  - `project.ts`：`createSeed()`、`selfId`、`trackPalette`、`DemoState = { project, drafts, bars, colors? }`、`demoInstrument`
  - `room.ts`：`createDemoRoom()`、`toView()`（`canEdit = track.ownerId === selfId`）
  - `storage.ts`：`readDemoState()` / `persistDemoState()` / `isValidDemoState()`；**`isValidDemoState` 要求 `project.id === 'night-signals'` 且 `bars > 0`**，并会清理/迁移旧存档（v2.12 合成音色迁移、v2.14 解锁钢琴轨）——不要破坏这些迁移
- 入口与 UI（`client/src/`）：
  - `main.tsx`：启动时创建 `createDemoRoom()`；建议在这里（或首次挂载）先应用 URL 里的分享内容，再创建房间
  - `features/arrangement/ArrangementPage.tsx`：`workspace-actions`、`notice`、当前选中片段（`track` / `clip` / `visibleClips`）、`editable`
  - `features/arrangement/contracts.ts`、`project-view.ts`、`arrangement.css`（用现有 `var(--…)` 令牌，不要换皮）
- 新增建议：`client/src/features/share/share.ts`（纯 encode/decode，不依赖 DOM）、`client/src/features/share/apply.ts`（把载荷变成 `DemoState` 并写入 storage），测试 `client/test/share.test.ts`（vitest，**node 环境、纯函数**，不要引入 DOM 测试库）。
- 注意可注入点：`Project` 校验要求 `schemaVersion` 与 `ppq` 等字段齐全，请用 `createProject`、`createTrack`、`commitTrack`、`createClip`、`createNote` 工厂而不是手拼对象。

## 实现建议（可以按你的判断调整，但要在 PR 说明）

- **序列化**：把需要的字段整理成紧凑 JSON（例如 `notes` 用 `[start, duration, pitch, velocity]` 数组、`strokes` 保留 `tool`/`points`，可选裁掉不必要字段）→ `TextEncoder` 得 UTF-8 字节 → base64url（`+`→`-`、`/`→`_`、去掉 `=`；`btoa` 不能直接编码中文，需先用字节构造二进制字符串）。不引入压缩库（NFR-2）；若用浏览器内置 `CompressionStream` 要处理 async 与解码兼容，简单起见可先只做 base64url。
- **长度目标**：8 小节 / 200 音符的链接长度要「可接受」，写一条测试断言并记下实际大小（例如 token ≤ 12000 字符；紧凑格式应能明显小于这个数）。
- **校验与边界**：限制 token 最大长度（如 64 KB）；未知版本、截断、base64 错误、JSON 非法、`validateClip`/`validateTrackContent` 报错都走可读错误路径；分享片段不得含非法 `strokes`（`tick ∈ [0, clip.duration]`、`pitch ∈ [0,127]`、tool 白名单、≤ 64 笔 × 512 点）。
- **还原 `DemoState`**：
  - `createProject({ id: 'night-signals', name: '分享 · ' + clip.name, bpm, timeSignature, grid, ppq, key, rhythm, loopBars, tracks })`
  - 轨：`createTrack({ name: trackName || clip.name, ownerId: selfId, instrument, mixer: { volume: 0.8 } })` → `commitTrack(track, { clips: [clip] }, selfId)`（`revision` 变 1+，播放快照才包含它）→ `ownerId: selfId` 让本地用户可编辑
  - `bars = Math.max(1, Math.ceil((clip.start + clip.duration) / ticksPerBar(timeSignature, ppq)))`
  - `colors = { [track.id]: 'amber' }`（或按内容选 `trackPalette`）；`drafts: []`
  - 用 `persistDemoState` 写入；如果浏览器禁用 localStorage，要优雅降级（可扩展 `createDemoRoom` 接收初始状态，或在 `apply` 里返回内存 state），并在 PR 里说明
  - `rhythm` / `loopBars` 会随 `createPlaybackSnapshot` 进入播放快照（v2.15），还原后节拍/循环应一致
- **入口位置**：优先在 `main.tsx` 里「先解析 URL → 写入/返回 state → 再 `createDemoRoom()`」，把副作用集中在可单测的 `apply.ts`；清 URL 用 `history.replaceState`。注意 `main.tsx` 里 `?editor=pianoroll` 的读取不受影响。
- **UI**：按钮放在 `workspace-actions`（在「新建片段」「提交音轨」附近），加入禁用条件（无片段 / 片段没有音符 / 正在提交）；复制成功/失败用 `setNotice` 反馈；不要改其它按钮行为。
- **手动验收**：
  1. `pnpm dev`，选中一个有音符的片段，点「分享」，拿到 URL；
  2. 开无痕窗口（或另一浏览器）打开该 URL：工作区换成分享内容、可以立即按播放，音色/调式/BPM/节拍/循环一致；
  3. 刷新后仍是分享内容（已持久化）；URL 里 `song` 参数已被清掉；
  4. 不带 `song` 时行为与原来完全一致（本地 `Dorian Sketch` 示例 / 你之前的本地存档）；
  5. 截断 / 乱码 / 版本不符的 token 给出可读错误且不动原工作区。
- **测试建议**（`client/test/share.test.ts`，纯函数）：
  - 往返：含 `notes` + `strokes` 的片段、中文工程/片段名、`key` / `rhythm` / `loopBars` 保留；
  - 8 小节 200 音符长度断言；
  - 非法输入：截断、非 base64url、未知版本、非法 `pitch`/`tick`/工具、超长；
  - `apply` 生成的 `DemoState` 通过 `isValidDemoState`、`revision > 0`、`ownerId === selfId`、`bars` 正确、`requestPlayback` 可生成快照。

## 红线（不能违反）

- 所有写入路径必须过 `validateClip` / `validateNote` / `validateProject`；不要绕过校验。
- **不新增运行时依赖**（NFR-2）；不需要改 `shared` 契约；不要动 `Note` 字段、协议、服务器、房间协作逻辑、播放引擎/节拍逻辑。
- 不要复制 `shared` 的类型/常量，从 `@iart/shared` 引入。
- 不提交 `dist/`、`node_modules`、大体积文件；UI 文案中文；样式用现有 CSS 变量与组件类。
- 不破坏现有 174 条测试与示例工作区；`pnpm typecheck && pnpm test && pnpm build` 必须全绿。
- `main` 只能通过分支 + PR 合入：`git switch main && git pull && git switch -c feat/share-link`；提交用 Conventional Commits（如 `feat(client): share a clip through a URL`）。
- PR 描述写清：改了什么、怎么验证、是否影响契约（无）、截图/录屏（UI 类）、`Closes #17`。若与其它同事同时改了 `ArrangementPage.tsx`（例如 #16 导出按钮），先 rebase 并最小化冲突。

## 交付清单与回报

- 代码 + `client/test/share.test.ts`；
- 文档：`client/README.md`（分享入口）、`docs/requirements.md`（新增/补充 FR 与变更记录 v2.16，如果适用）、`docs/status.md` 快照/测试数、`docs/backlog-v2.md`（把 #17 行更新为已完成或留 PR 说明）；
- 合入后在 issue #17 评论：分支、PR、手动验证步骤与链接长度示例；
- 向用户汇报：改动文件、`pnpm typecheck` / `pnpm test` / `pnpm build` 结果、手动验证结果、留用风险/未做项。
