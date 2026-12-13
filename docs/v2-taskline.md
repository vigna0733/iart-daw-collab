# v2 画谱编辑器 · 开工任务线

> 写作时间：2026-12-12 之后（基于 `main` = `326d9cb`，即 PR #7 合并后的仓库状态）
> 依据：[需求规格 v2](./requirements.md)、[团队分工](./team-plan.md)、`shared/`、`client/src/{features,audio}`、GitHub Issues/PR 现状
> 用途：这一份可以直接当「Issue 正文 + 本周排期」用；与 `requirements.md` 冲突时以规格为准，本文件只负责**排序、落点、验收**。
>
> **实现状态（2026-12-12 之后）**：M0–M3 已实现并验收（M3 含协议层自动化与双浏览器人工），
> M4 的压测页与静态审计已完成、真机待测；v2.1 起追加 **工程级调式** `Project.key?`，
> v2.5 起笔迹成为数据 `Clip.strokes?`，其余契约零改动，逐条审阅见
> [契约审阅单](./drawboard-contract-review.md)。

---

## 0. 现状判定（先对齐事实，再谈任务）

| 事实 | 证据 |
| --- | --- |
| `main` 已包含 v2 规格文档 | `main` = `326d9cb`（Merge PR #7，2026-12-12 07:04），其父提交 `8c65b22` 就是「adopt the draw-board editor as the v2 requirement」 |
| 工作分支与 `main` 同树，已无独立内容 | 本地 `HEAD` 指向 `feat/arrangement-workspace-rebased`；远端该分支尖端 `8c65b22` 的 tree `2af9fc4` 与 `main` 的 tree 相同 |
| v2 代码**一行都没开始** | `client/src/features/drawboard/` 不存在；`client/drawboard.html`、`client/src/drawboard-dev.ts` 不存在；全仓搜索 `drawboard / DrawBoard / 画谱` 无命中 |
| 注入点只有一处，且已就绪 | `client/src/main.tsx:21` `PianoRoll={PianoRollView}` → `RoomWorkbench` → `ArrangementPage.tsx:327-328`；`contracts.ts:70` `PianoRollProps` 已按 `mode` 判别联合 |
| 可复用的纯函数层完整 | `pianoroll/grid.ts`（`tickToX / xToTick / pitchToY / yToPitch / snapToGrid / scrollBy / zoomAt / KEYBOARD_WIDTH`）、`pianoroll/undoStack.ts`（`EditHistory`）、`pianoroll/commands.ts`（写入全部过 `validateClip`） |
| 看板落后于代码 | Issues #1–#5 全部仍 open，且都是 **v1 文案**（#4 状态被拖到 In review 但 PR #8 未合）；**没有 v2 issue、没有 v2 milestone** |
| 文档版本漂移 | `docs/status.md` 快照仍是 2026-12-11「83 passed / 钢琴窗已完成」；交接文档写 86 个测试。两者都不是 v2 口径 |
| 未合入的并行 PR | #8 `feat/performance-sensors`（G，`f92b816`），与 v2 无代码冲突，但会占着 `client/` 的入口与文档 |

结论：**任务线不是「继续写功能」，而是「v2 从 M0 起步 + 把看板和文档拉回与代码一致」**。
`requirements.md` 的 M0→M4 就是主线，缺的只是可执行的落点、决策和顺序。

> 说明：本次分析只读了工作树与 GitHub API。当前环境的命令沙箱在本工作区授予写权限失败
> （`SetNamedSecurityInfoW ... grantWrite`），所以**没有**跑 `git status` / `pnpm test`。
> 开工第一步请自行确认 `pnpm test` 基线（预期 86 个）与工作树是否干净。

---

## 1. 开工前必须先定的 5 个决策（D1–D5）

规格里有 4 处会在 M0 立刻卡住实现；先定，再写 `path.ts`，否则纯函数会返工。

| 编号 | 问题 | 建议结论 | 影响 |
| --- | --- | --- | --- |
| **D1** | FR-6 要求「音阶与主音由**工程调性**推导」，但 `Project` 没有 key/scale 字段，§11 又禁止新增字段 | 音阶吸附 = **纯本地 UI 状态**（`localStorage` 记 `root + scale`，默认关闭），不进 `Project`、不进协议；规格补一句「本期不持久化到工程」 | 不破 §3.2 回归红线；否则要么改共享模型、要么这条 FR 无法验收 |
| **D2** | FR-4「覆盖中段 → 旧音符变成两段**（或按语义合并）**」两种都算过 | 定为**拆分**：`[a,b)` 被 `[c,d)` 覆盖 → 旧音符拆成 `[a,c)` 与 `[d,b)`；任何长度 < 1 网格的残段直接丢弃 | 决定 `applyStroke` 的返回是否可预测；也是 M0 测试的第一条 |
| **D3** | FR-8「一笔一 undo、`pointerup` 提交一次 `onChange`」，但 `ArrangementPage.updateClip`（L194-204）是 `void run(...)` 异步 fire-and-forget | `ArrangementPage` 增加**串行保存队列**（同 track 后写覆盖前写、按序 await）；编辑器侧仍只在一笔结束时 `onChange` 一次 | 否则快速连画两笔时 `room.saveClip` 可能乱序，协作端收到旧 clip |
| **D4** | FR-5「力度由指针速度映射」没有给公式与常量 | 在 `path.ts` 里落一个**纯函数** `velocityForStroke(speed)`：夹在 40–120，固定模式恒 100，并把常量导出供测试 | 可单测、可回归；避免把速度采样散落在指针回调里 |
| **D5** | FR-1 编辑器开关放在哪、切回钢琴窗会不会丢状态 | `main.tsx` 启动时读一次 `?editor=pianoroll`，只决定注入哪个组件；**不写 localStorage、不进房间状态** | 切回只在下次挂载生效，草稿与房间不受影响 |

产出一份 `docs/decisions-drawboard.md`（半页即可），把 D1–D5 写成「结论 + 理由 + 不可逆点」，
和 `requirements.md` 的对应条目互相引用。**A 组确认后再写 `path.ts`。**

---

## 2. 任务线总览

主线 = 规格的 M0–M4；每行都能在 1–3 天内独立合并。

| 阶段 | 任务 | Owner | 依赖 | 产出（文件/提交） | 退出条件 |
| --- | --- | --- | --- | --- | --- |
| **T0 收敛** | 分支、看板、CI、决策 | H + D + A | 无 | `feat/drawboard-v2`、Issue #v2、`docs/decisions-drawboard.md`、最小 CI | `main` 可构建；issue 里有 FR 勾选清单；决策已定 |
| **M0** | 纯函数与契约冻结 | D | T0 | `drawboard/path.ts` + `path.test.ts` + `theme.ts` | `path.ts` 测试绿；`PianoRollProps` 用法冻结 |
| **M1** | 独立可用（不接房间） | D | M0 | `DrawBoard.ts`、`DrawBoardView.tsx`、`drawboard-dev.ts`、`drawboard.html` | `/drawboard.html` 能画、能听、能撤销、只读不写 |
| **M2** | 接入主界面 | D + C | M1 | `main.tsx`、`ArrangementPage.tsx`、`audio-adapter.ts` | 选轨 → 画 → 存草稿 → 播放 全链路通 |
| **M3** | 协作回归 | F + H | M2 | 验收记录、E2E 草案 | 双浏览器提交/只读/快照一致 |
| **M4** | 打磨 | G + H | M3 | 性能记录、移动端记录 | 200 音符 ≥ 50fps；iOS/Android 可连续画 |

---

## 3. 任务卡

### T0 收敛（半天，可与其他任务并行）

**T0.1 分支**
从 `main` 新开 `feat/drawboard-v2`；`feat/arrangement-workspace-rebased` 已与 `main` 同树，PR #7 合并后不再需要，可在 #8 处理完后删除。
不要把画谱代码继续堆在旧分支上（旧分支的头是 v1 留档点 `archive/pre-drawboard`）。

**T0.2 看板**
新建 Issue「[D] 画谱编辑器 v2：绘制即写音符」，正文直接抄 `requirements.md` §10 的 DoD 勾选清单，
标签 `area:editor` `type:feature` `priority:P0`，挂一个 **v2** milestone，把 M0–M4 写成 4 个子任务。
顺手把 #1/#2/#3/#5 的正文加一行「v2 期状态见 docs/requirements.md」，避免后面的人按 v1 文案干活。

**T0.3 决策**
落 `docs/decisions-drawboard.md`（见 §1）。这是唯一能挡住 M0 的事项。

**T0.4 最小 CI（H，独立）**
现状没有 CI，而 v2 的关键红线全在「`pnpm typecheck` 0 error / `pnpm test` 全绿 / 不新增依赖」。
先加一条最小流水线：`pnpm install --frozen-lockfile` → `pnpm typecheck` → `pnpm test` →
`pnpm --filter @iart/client build`。Playwright 与部署仍留在 Issue #5，不要混进来。

### M0 纯函数与契约（1–1.5 天）

先测试后实现，顺序照下面来（`path.test.ts` 先绿，再写 UI）：

**M0.1 `path.ts` 的数据形状**

```ts
export interface Cell { step: number; pitch: number }        // step = tickLocal / gridUnit
export interface StrokePoint { x: number; y: number; t: number } // 画布像素 + 时间戳
export type DrawTool = 'free' | 'line' | 'steps' | 'dots' | 'erase';

cellsFromStroke(points, viewport, tool, opts): Cell[]        // 唯一入口，内部只调 grid.ts
cellsFromNotes(notes, gridUnit): Cell[]                      // 反推，保证只读端同形
mergeRuns(cells): { pitch: number; startStep: number; lengthSteps: number }[]
applyStroke(clip, cells, opts): { ok: true; clip: Clip } | { ok: false; errors }
```

**M0.2 必测用例（NFR-4）**
1. 4 格横线 → 恰好 1 个 `Note`，`duration === 4 * gridUnit`；
2. 斜线：`free` 连续、`line` 插值、`steps` 只在换格时写入，三者格子集合可区分；
3. `dots` 单击 → 1 格时长；
4. 覆盖中段 → 拆成两段，无 < 1 网格碎片（D2）；
5. 擦除经过格 → 整音删除，不留长度 0 的音符；
6. `cellsFromNotes` ∘ `mergeRuns` 往返一致（误差 ≤ 半格，对应 §10 第 3 条）；
7. 越界裁剪：`duration` 不越过 `clip.duration`；非法输入返回 `{ok:false}` 而不是抛错；
8. `velocityForStroke` 单调、夹在 40–120、固定模式 100（D4）。

**M0.3 硬约束**
- 只用 `grid.ts` 的换算（NFR-6）；`path.ts` 里**不许出现** `pxPerTick` 的第二种算法；
- 所有写入经 `validateNote`（走 `validateClip` / `commands.ts` 的既有路径），不手写校验；
- 不新增 npm 依赖（NFR-2）。

**M0.4 `theme.ts`**
只把 `TrackColor`（`amber|teal|lilac|rose`）映射成画布调色板；画布内**不出现**乐器选择（FR-10）。

### M1 独立可用（2–3 天）

**T1.1 `DrawBoard.ts`（命令式内核）**
`mountDrawBoard(el, options) → { destroy, setClip, setReadonly, getClip, setTool, ... }`，
结构与 `pianoroll/PianoRoll.ts` 对齐（同样的 `onChange` / `onPreview` 契约）：

- 一个 `rAF` 渲染循环，脏标记驱动；`ResizeObserver` 只改视口尺寸；
- `pointerdown` 时 `setPointerCapture`，`pointermove` 只累积 `StrokePoint` 并画预览（**不写模型**），
  `pointerup` 才 `applyStroke` + `EditHistory.push` + `onChange` 一次（D3/FR-8）；
- `pointermove` 期间按 pitch 限频 50ms 调 `onPreview`（FR-7），同一音高不重复触发；
- 滚轮/双指平移调用 `scrollBy`，缩放调用 `zoomAt`，不自己算坐标；
- `touch-action: none`（FR-12）；`destroy()` 必须清掉 listener / observer / rAF / style 节点（NFR-3）；
- 只读模式：不挂指针交互，`onChange` 永不调用（FR-9），光标 `not-allowed`。

**T1.2 工具栏**
五种工具 + 「固定力度 100」开关 + 「音阶吸附」开关（默认关，D1）+ 当前音高行读数 + 空态提示
「在这里画一条线」（FR-13）。工具栏只是 `DrawBoard.ts` 的薄封装，不改 `PianoRollProps`。

**T1.3 自测入口**
`client/drawboard.html` + `client/src/drawboard-dev.ts`，并在 `client/vite.config.ts:17` 的
`input` 数组里加 `"drawboard.html"`（否则 build 不会产出该页）。

**M1 验收**：打开 `/drawboard.html`，画一条上升线 → 音符 pitch 单调不减、全部对齐网格；
4 格横线 → 1 个音符；擦除整音；撤销/重做覆盖新增/覆盖/擦除；固定力度恒 100；
静态检查：无 `console` 报错，`destroy()` 后无残留。

### M2 接主界面（1–2 天）

**T2.1 `DrawBoardView.tsx`**
照 `PianoRollView.tsx` 的写法实现 `PianoRollProps`：
`key={clip.id}` 由父层给；只在 `props.clip !== handle.getClip()` 时 `setClip`（否则会清空撤销栈）；
`mode === 'readonly'` 时只 `setReadonly(true)`，不传 `onChange`（类型层面就挡住了）。

**T2.2 注入开关**
`main.tsx` 读 `new URLSearchParams(location.search).get('editor')`，`pianoroll` 时注入 `PianoRollView`，
否则注入 `DrawBoardView`（D5）。同时在 `ArrangementPage` 的编辑器标题上把「钢琴窗」按实际组件显示
（画谱板 / 钢琴窗），空态文案跟着 FR-13 改。

**T2.3 保存串行化（D3）**
`ArrangementPage.updateClip` 改成 per-track 队列：同一 track 的 `room.saveClip` 串行、后写胜出；
`updateClip` 里的 `validateClip` 保留（画谱已校验，但这是最后一道闸）。

**M2 验收**：工作台选 `Blue Vibes` → 画 → 自动存草稿 → 刷新还原 → 提交 → 播放听到新内容；
`Comp Piano`（只读）画布不可写，形状与提交者一致。

### M3 协作回归（1 天）

- 双浏览器：A 画 → 提交 → B 只读看到**同一条折线**（`cellsFromNotes` 反推一致性）；
- A 未提交时 B 播放**听不到**该轨（快照语义不变）；
- 并发提交 → `REVISION_CONFLICT`，不静默覆盖；
- 断线重连 → `session:joined` 后画布与房间一致；
- 本地演示房间与真实房间的语义差异（`canMix` / `soundDrafts`）在验收记录里写清楚，不改协议。

### M4 打磨（1–2 天）

- **性能**：200 音符片段拖拽 ≥ 50fps（DevTools Performance 记录一段即可）。若不达标，优先把
  笔画预览改成「格子 → 折线几何」增量绘制，而不是每次 `applyStroke` 全量重建；
- **移动端**：iOS Safari + Android Chrome 连续绘制不触发页面滚动/回弹；命中区域 ≥ 44px；
- **文档**：更新 `client/README.md`（新增 `/drawboard.html` 与开关说明）、`docs/status.md`
  加 v2 段落（顺便把 83/86 的测试数与「钢琴窗已完成」改成 v2 口径）、`docs/archive/README.md`
  补一条「v2 开工点」以外的下一步记录。

---

## 4. 排期建议

以「一个人（P1/P3 兼 D）+ 半个 H」计：

| 日 | 上午 | 下午 |
| --- | --- | --- |
| D1 | T0.1 分支 + T0.2 issue + T0.3 决策稿 | T0.4 CI；`path.ts` 类型骨架 |
| D2 | `path.test.ts` 8 条用例跑绿 | `applyStroke` 实现 + `theme.ts` |
| D3 | `DrawBoard.ts` 渲染/指针/笔迹提交 | 五种工具 + 撤销 |
| D4 | `/drawboard.html` 自测页 + vite 入口 | M1 自查（只读/销毁/试听限频） |
| D5 | `DrawBoardView` + `main.tsx` 开关 | 保存队列（D3）+ 全链路手测 |
| D6 | M3 双浏览器回归 | 记录问题，决定 M4 取舍 |

**关键路径**：`D1 决策 → path.ts（先测后写）→ DrawBoard.ts 内核 → DrawBoardView 注入`。
其他都能并行，唯独 `applyStroke` 的语义不能边写 UI 边改。

---

## 5. 并行线（不挡主线，但本周应该动）

| 线 | 事项 | 理由 |
| --- | --- | --- |
| **H** | 最小 CI（T0.4）→ 再谈 Playwright | 没有 CI，「不新增依赖 / typecheck 0 error」这两条红线无人守 |
| **H** | `docs/dev-setup.md` + 30 分钟跑起来（Issue #5） | 现在 `pnpm dev` 与 `pnpm dev:server` 分两个终端，新人不看 README 会以为房间坏了 |
| **F** | Issue #3 剩余项：进程重启恢复、`track:mix` 版本字段 | v2 明说不改协议，趁现在补语义而不动消息类型 |
| **G** | PR #8 评审与合入决定（真机验收仍缺） | 拖久了会和 `main.tsx` / `client` 入口产生小冲突 |
| **A** | 评审 `requirements.md`（状态仍是「待评审」）+ D1–D5 | 规格里唯一会破契约的两处（D1、D2）必须先落字 |

---

## 6. 红线检查表（每个 PR 都过一遍）

- [ ] 没有改 `shared/` 数据模型，`Clip` 上没有新增 `path` 字段；
- [ ] 没有新增协议消息、没有改 `server/`；
- [ ] `PianoRollProps` 未被改动（`contracts.ts` 无 diff）；
- [ ] 只有 `grid.ts` 一套坐标数学（diff 里搜 `pxPerTick`）；
- [ ] 所有写入过 `validateClip` / `validateNote`；
- [ ] 没有新增 npm 依赖；
- [ ] `pnpm typecheck` / `pnpm test` 全绿；
- [ ] 编辑器 `destroy()` 后无 listener / rAF / observer 残留。

---

## 7. 现在就能做的第一小时

1. `git switch main && git pull`，确认 `pnpm test` 基线（预期 86 个）与工作树干净；
2. `git switch -c feat/drawboard-v2`；
3. 把本文件 §1 的 D1–D5 抄成 `docs/decisions-drawboard.md`，找 A 组签字；
4. 建 v2 Issue（§3 T0.2），把 §6 红线表贴进 PR 模板；
5. 写 `path.ts` 的类型 + 第一条测试（4 格横线 → 1 个音符），让它先红。
