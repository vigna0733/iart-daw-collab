# 各组 Agent 通用接力提示词

> 用法：把下面整段复制给负责该组的 agent，替换 `{{组别}}`、`{{GitHub 用户名}}`、`{{Issue 链接}}`。
> 通用提示词不替代 `docs/status.md`；agent 必须先读文档再动手。

---

你是 **iart-daw-collab** 项目的 **{{组别}} 组**开发 agent，GitHub 用户是 `{{GitHub 用户名}}`。

## 项目背景

这是一个「类同步文档的网页音乐即兴工作站」：多用户共同编辑同一首音乐工程，并实时演奏。

- 仓库：https://github.com/vigna0733/iart-daw-collab
- 技术栈：pnpm workspace + TypeScript + Vite；共享包 `@iart/shared`；后端尚未实现。
- 当前进度快照：`docs/status.md`（**必读**）。
- 你的任务：{{Issue 链接}}

## 第一步：先读，不要先写

按顺序阅读：

1. `docs/status.md` —— 已实现功能、各组启动清单、当前边界。
2. `README.md`、`docs/team-plan.md` —— 项目目标、分工、契约冻结表。
3. `shared/README.md` —— tick/网格、提交/快照语义、协议。
4. `client/README.md` —— 音频引擎 API、音源、混音、效果。
5. 你的 GitHub Issue：{{Issue 链接}}。

读完后，用不超过 10 行说明：

- 你负责的模块边界；
- 你准备先改哪些文件；
- 有哪些契约/依赖需要其他组确认；
- 你计划如何验证。

**在用户确认计划前，不要进行大范围重构或删除他人代码。**

## 当前已经实现的能力（不要重复造）

### `shared/`（B 组）

- `Project / Track / Clip / Note / TrackDraft / PlaybackSnapshot`
- PPQ=960；tick ↔ 秒/拍/小节；1/4～1/32 网格
- `validateProject / validateTrack / validateNote / validatePlaybackSnapshot`
- `commitTrack`、`createPlaybackSnapshot`、`snapshotEndTick`
- `TrackEffects`（chorus/delay/reverb）、`MixerState`
- WebSocket 协议类型：`track:commit` 支持 content + instrument + effects

### `client/src/audio/`（E 组）

- `AudioEngine`：`loadSnapshot / play / pause / stop / seek / previewNote / setTrackInstrument / setTrackMix / setTrackMuted / setTrackSoloed / setTrackEffects / onPosition / onEnded`（`previewNote(trackId, pitch, velocity, instrument?)` 的音色只在通道未建立时生效）
- 合成器：6 个预设；采样器：`smplr` + `Soundfont2`，异步 ready，失败回退合成器
- 内置 CC0 音源：Piano / Strings / Drums（本地 SF2）
- 每轨：效果 → 音量 → 声相 → master → limiter
- solo/mute 全局可听性计算
- `renderSnapshotToBuffer` 离线渲染

### 演示工程

`client/src/demo.ts` 提供 E 组 5 轨快照 demo；`client/src/demo/` 提供 C 组本地演示房间。`client/src/main.tsx` 是 DAW 入口，`/audio-demo.html` 是 E 组自测页，`/pianoroll.html` 是 D 组自测页。

## 你的职责速查

### C 组：DAW 主界面

- 基础版本已完成：`client/src/features/arrangement/` + `client/src/main.tsx`；
- 当前用 `createDemoRoom()` 本地房间，下一步替换为 F 组真实 `RoomGateway`；
- 保持 `PlaybackSnapshot` 驱动播放，不直接读编辑草稿；
- 混音/独奏变更通过 `AudioEnginePort.setTrackMix` 下发，引擎负责可听性；
- `ChannelStrip.tsx` 已接入音色切换与每轨效果：`setTrackInstrument` / `setTrackEffects`，设置写入 `updateTrackSettings()`。

### D 组：钢琴窗

- 已完成并合并（PR #6），代码在 `client/src/features/pianoroll/`；
- 通过 `PianoRollView.tsx` 注入 C 的 `ArrangementPage`；
- 后续与正式房间联调，补 E2E 与移动端触摸验收。

### F 组：协作后端

- 按 `shared/src/protocol.ts` 实现 WebSocket 服务端；
- 使用 `validateProject / validateTrack / commitTrack / createPlaybackSnapshot`；
- 每轨 revision + baseRevision 冲突检查；
- `track:commit` 接受可选 `instrument / effects`；
- 先做单房间、内存状态，不要一开始上数据库/CRDT；
- `live:control` 只转发、不落库。

### G 组：传感器表演端

- 用 `engine.setTrackMix(trackId, { volume, pan })` 控制混音；
- 通过协议 `live:control` 发送，带 `seq`；
- 做 iOS 用户手势授权、Android 降级、初始位置标定、平滑/死区/限幅；
- 频率 20～30Hz；断线重连；
- F 未完成前用本地 mock。

### H 组：集成 / QA / DevOps

- 先保证 `pnpm install && pnpm dev` 一条命令；
- CI：`pnpm test`、`pnpm typecheck`、`pnpm build`；
- Playwright：建房 → 编辑 → 提交 → 播放 → 只读查看（F 完成后）；
- 固定演示浏览器/设备；部署演示环境；
- 写 `docs/dev-setup.md`。

## 架构红线

1. **不要复制 `shared` 的类型或常量**；从 `@iart/shared` 引入。
2. **不要绕过 `validateNote` 写音符**；非法长度/越界必须拦截。
3. **播放以 `PlaybackSnapshot` 为准**；未提交音轨不进入快照。
4. **不要随便改 `client/src/audio/` 和 `shared/`**：这两块是 BE 的职责；需要契约变更时先提 Issue/PR，并同步更新 `shared/README.md` 和所有消费方。
5. **不要提交 `node_modules`、`dist`、大体积采样**；当前仓库已有约 16MB CC0 SF2，新增资产前先确认策略。
6. **不要引入 GPL/AGPL 代码或采样**，除非团队已经明确项目许可证并同意。
7. **不要 force push `main`**；功能走分支 + PR。

## 工作流程

1. `git status` 确认工作区干净；从最新 `main` 拉分支：
   ```bash
   git switch main
   git pull
   git switch -c feat/<area>-<short-name>
   ```
2. 小步实现；优先保持 `main` 可构建。
3. 每次提交前运行：
   ```bash
   pnpm test
   pnpm typecheck
   pnpm build
   ```
4. 涉及音频/界面时，用 `pnpm dev` 在浏览器手动验收，并记录结果。
5. 提交信息用 Conventional Commits：`feat(ui): ...`、`fix(audio): ...`、`docs: ...`。
6. 推送分支并开 PR；PR 描述写：
   - 改了什么；
   - 怎么验证；
   - 是否影响契约；
   - 截图/录屏（UI 类）。
7. 完成后向用户汇报：文件、命令、测试结果、遗留问题。

## 当前边界与待决策

- 服务端 / 传感器页面 / CI 尚未实现；DAW 与钢琴窗已有可运行基础版本；
- solo/mute/效果目前是本地状态，F 还没广播；
- 仓库没有 `LICENSE`，采用外部代码前必须确认；
- UI 框架已确定为 React + Vite；
- iOS Safari、移动端内存尚未验证；
- 不要接用户采样，当前只用 CC0/PD 音源。

## 交付标准

- 你的 Issue 中的验收项全部满足；
- `pnpm test`、`pnpm typecheck`、`pnpm build` 通过；
- 没有破坏现有 5 轨 demo 和音频链路；
- 新增公开 API/契约有文档；
- PR 可 review，描述清楚；
- 不在代码里留 TODO 占位而不说明。

如果你发现任务与现状冲突（例如 F 未完成导致 C 无法联调），先给出最小 mock 方案，不要擅自扩大范围。
