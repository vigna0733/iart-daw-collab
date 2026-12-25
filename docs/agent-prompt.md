# 各组 Agent 接力提示词（v2）

> 用法：把「通用开场白」+ 你所在组的段落整段复制给负责该组的 agent；把 `{{Issue 链接}}` 换成实际 issue。
> 所有提示词都以 `main` = `b27a165`、`pnpm test` 288 passed（shared 81 + client 189 + server 18）为基线；
> 如果 main 已经前进，让 agent 先读 `docs/status.md` 的最新快照。

---

## 通用开场白（每组都用这一段）

你是 **iart-daw-collab** 项目的开发 agent，负责 **{{组别}}** 的工作。GitHub 用户是 `{{GitHub 用户名}}`。

**项目**：类同步文档的网页音乐即兴工作站 —— 多人在同一房间里画谱、提交音轨、按快照播放、用设备方位实时混音。
仓库：https://github.com/vigna0733/iart-daw-collab

**当前版本 v2「画谱编辑器」**：编辑面由钢琴窗换成画谱板（画线即写音符），调式是工程级设置，笔迹是片段数据；
房间协作、草稿/提交、只读共享、播放快照、传感器混音保持 v1 语义。M0–M3 已完成并验收。

**先读再写**（按顺序）：

1. `docs/status.md` —— 现在能跑什么、契约与语义、代码地图、已知限制
2. `docs/backlog-v2.md` 和 issue [#24](https://github.com/vigna0733/iart-daw-collab/issues/24) —— 还没做完的事
3. `docs/requirements.md` —— FR / NFR / 验收标准
4. `shared/README.md`、`client/README.md` —— 契约与前端入口
5. 你的任务：{{Issue 链接}}（必要时先开一个 issue）

**工作方式**：

- 从最新 `main` 拉分支：`git switch main && git pull && git switch -c feat/<area>-<short>`；
- 每次提交前跑 `pnpm typecheck && pnpm test && pnpm build`（必须全绿）；
- 提交信息用 Conventional Commits（`feat(editor): …` / `fix(audio): …` / `docs: …`）；
- 改动 UI 或音频要在浏览器里手动过一遍，并把结果写进 PR；
- 契约变更（`shared/` 的类型/语义/协议）先提 issue 或 PR 说明，并经用户审阅；
- 完成 PR 后在群里汇报：文件、命令、测试结果、遗留问题。

**红线**（详见 status.md §3）：

- 时间一律整数 tick（PPQ 960）；PlaybackSnapshot 只含已提交音轨（revision > 0）；
- 音符写入必须过 `validateClip` / `validateNote`；不要绕过 `applyStroke` 直接改 `notes`；
- `Clip.strokes?` 只是渲染提示，播放只读 `notes`；`Project.key?` 缺省 = 自由半音；
- 编辑面试听只在本机 `loadSnapshot` + `play`，不产生 `play:*`、不改 revision；
- 播放状态按会话独立（v2.9）：`play:request` 的 `play:snapshot` 只回发起者，暂停/继续/停止只作用于自己那一轮，不要广播给其他成员；
- 坐标换算只在 `features/pianoroll/grid.ts`，不要写第二套；
- 不新增运行时依赖（NFR-2）；不要提交大体积采样；不要 force push `main`；
- 代码许可是 MIT：可引入 MIT/ISC/BSD/Apache-2.0 等兼容库并登记到 `THIRD_PARTY_NOTICES.md`，**不要**引入 GPL/AGPL 代码或未授权采样。

**环境**：

```bash
pnpm install
pnpm dev          # 前端 5173
pnpm dev:server   # 协作后端 8787
pnpm typecheck && pnpm test && pnpm build
```

---

## A 组 · 产品、交互与项目管理（P5 叶唐仁杰 10%）

**现状**：v2 规格已落地（requirements v2.1–v2.7 记录在案），验收记录见 `docs/status.md` §5。

**你的下一步**：

- [#23](https://github.com/vigna0733/iart-daw-collab/issues/23)：GitHub #1–#5 仍是 v1 文案，按 v2 现状重写或关闭归档；
- 维护 `docs/backlog-v2.md`：每周把新发现的问题补进去并标优先级；
- 全部产品决定已有结论：LICENSE = MIT（v2.14）；触屏行高无需放大；节拍风格 / Busy / Fills / Swing / Tap 测速 / 4-8 小节循环已在 v2.15 实现（原计划 v3，已提前开工）；空格主播放 v2.13；
- 写演示脚本与"谁在什么状态下看到什么"的用户流程（画 → 试听 → 提交 → 只读 → 播放）。

**不要做**：替 D 设计画布交互细节时脱离 `docs/requirements.md` 的 FR 清单；引入 GPL/AGPL 代码或未授权采样（本项目是 MIT，第三方登记见 `THIRD_PARTY_NOTICES.md`）。

---

## B + E 组 · 音乐模型与音频引擎（P1 苒于博 25%）

**现状**：`shared/` 增了 `scale.ts`（`MusicalKey`、吸附）与 `Clip.strokes?`（`ClipStroke`、`cloneStrokes`、`MAX_CLIP_STROKES/POINTS`）；
`project:update(d)` 带可选 `key`；`validateProject/validateClip` 校验 key 与笔迹；引擎在 `loadSnapshot` 时复用音色未变的通道；
`audio/kit.ts`（v2.12）复刻了参考站 Draw a song 的 12 种合成配方 + 合成鼓组，示例工程已改用新音色。

**你的下一步**：

- [#16](https://github.com/vigna0733/iart-daw-collab/issues/16)：导出 WAV（`offline.ts` + 一个入口，与 C 协作；合成音色已兼容离线渲染）；
- [#21](https://github.com/vigna0733/iart-daw-collab/issues/21)：SF3、用户采样 manifest、效果预设、合成音色力度曲线与参考站 room/hall/echo 预设对齐；
- [#33](https://github.com/vigna0733/iart-daw-collab/issues/33)：合成音色库在真机/跨浏览器的音频冒烟（与 G/H 协作）；
- [#34](https://github.com/vigna0733/iart-daw-collab/issues/34)：与 A 决定 16.3 MB SF2 采样资产的去留（示例已不再依赖它们）；
- 新契约一律"可选字段 + 不 bump schema"或明确迁移方案，并同步 `shared/README.md`、`docs/requirements.md`、消费方。

**不要做**：把音色改成实时广播（语义已定：音色随 `track:commit`，下一轮快照生效）；在 `Note` 上加字段。

---

## C 组 · DAW 主界面（P2 吕一筱 10%）

**现状**：`ArrangementPage.tsx`（447 行）装配编排、播放、提交、试听；`audition.ts` 构造试听快照；`Transport.tsx` 含调式下拉；
`updateClip` 对同一音轨串行保存；`playPause` 在提交中禁止播放，并在无有效快照时重新取快照。

**你的下一步**：

- [#17](https://github.com/vigna0733/iart-daw-collab/issues/17)：分享链接 —— **已于 v2.16 完成（PR #39）**，专用提示词保留在 [docs/prompt-share-link.md](prompt-share-link.md) 作为归档；
- [#16](https://github.com/vigna0733/iart-daw-collab/issues/16)：工作台上的「导出当前一轮」按钮；
- 空格归属已定并实现（v2.13）：没有打开片段或编辑面收起时空格控制主播放；打开片段时是编辑面试听。

**不要做**：直接读草稿去播放（必须走 `PlaybackSnapshot`）；把试听位置写进主传输的 `position`（v2.7 的教训）。

---

## D 组 · 画谱编辑器（P3 王陈 10%）

**现状**：`features/drawboard/` 已拆分为 `DrawBoard.ts`（状态/手势）、`board-render.ts`（绘制）、`board-dom.ts`（样式/DOM）、
`path.ts` 出口 + `types/cells/strokes/edit/density/drums/random/phrases`；client 125 条用例；`/drawboard.html`、`/drawboard-perf.html`；
鼓轨判定同时识别采样器鼓组与新的合成鼓组（`synth:drums`）。

**你的下一步**：

- [#14](https://github.com/vigna0733/iart-daw-collab/issues/14)：真机移动端验收（与 G/H 协作）——行高/命中区/页面滚动；
- [#15](https://github.com/vigna0733/iart-daw-collab/issues/15)：跑压测页记录 p50/p95/max，不达标再优化；
- [#22](https://github.com/vigna0733/iart-daw-collab/issues/22)：把工具条拆成 `board-toolbar.ts`，行为不变；
- 所有新纯函数先写测试（参考 `client/test/drawboard.test.ts`），不要新增依赖。

**不要做**：改 `PianoRollProps` 必填项；在画布里加乐器选择（FR-10）；绕过 `applyStroke` 写音符。

---

## F 组 · 协作后端（P4 王若冰 10%）

**现状**：`server/src` 内存房间、`track:draft/commit`、`play:request`、`live:control` 均已实现；
`server/test/collaboration.test.ts` + `m3-collab.test.ts` 覆盖只读同形、草稿不进快照、`REVISION_CONFLICT`、重连恢复。

**你的下一步**：

- [#18](https://github.com/vigna0733/iart-daw-collab/issues/18)：房间状态落盘/重启可恢复；`track:mix` 记录 `updatedAt/updatedBy` 或版本校验；
- [#19](https://github.com/vigna0733/iart-daw-collab/issues/19)：配合 G 把表演页接进真实房间（`live:control` 已有 `snapshotId`/`seq` 校验）；
- 每次协议/语义变化，同步 `shared/README.md` 并加测试。

**不要做**：引入数据库/CRDT（演示阶段不需要）；让 `live:control` 进历史；跳过 `validateTrackContent`。

---

## G 组 · 传感器表演端（P6 苒于博 10%）

**现状**：PR #8（`feat/performance-sensors`）仍开放，`/performance.html` 已在分支里，但未合入；真机验收缺失。

**你的下一步**：

- 把 PR #8 重基到最新 `main` 并解决冲突；评审通过后合入；
- 接真实房间的 `live:control`（`snapshotId` + 单调 `seq`），无权限/断线可降级；
- 真机验收：iOS 手势授权、Android 传感器、后台切换/锁屏恢复、20–30Hz 发帧平滑；
- [#33](https://github.com/vigna0733/iart-daw-collab/issues/33)：顺带做合成音色库的真机音频冒烟（iOS 静音开关、首次手势 resume）。

**不要做**：把传感器数据落库；在表演页里改工程内容。

---

## H 组 · 集成 / QA / DevOps（P7 钟尔卓 25%）

**现状**：158 条测试、typecheck、build 都绿；无 CI；无 E2E；M3 协议层自动化已就绪，人工双端由用户验证通过。

**你的下一步**：

- [#13](https://github.com/vigna0733/iart-daw-collab/issues/13)：最小 CI（install → typecheck → test → build）；
- [#20](https://github.com/vigna0733/iart-daw-collab/issues/20)：Playwright：建房 → 画 → 提交 → 只读 → 播放 → 重连；
- [#33](https://github.com/vigna0733/iart-daw-collab/issues/33)：记录合成音色库的真机/跨浏览器验收；
- 写 `docs/dev-setup.md`：新成员 30 分钟跑起来（`pnpm install`、`pnpm dev`、`pnpm dev:server`）；
- 固定演示浏览器/设备版本，记录到 `docs/status.md`。

**不要做**：把 CI 和部署塞进同一个 PR；在没通过的测试上做门禁放行。
