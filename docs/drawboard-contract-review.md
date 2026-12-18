# 画谱编辑器 v2 · 契约审阅单

> 分支：`feat/arrangement-workspace-rebased`（基于 `main` = `326d9cb`）
> 结论：v2 阶段**没有改动任何既有契约**；v2.1 按你的要求把「调式」升级为**工程级设置**，
> 这是本分支唯一一处模型/协议改动，逐行列在 §0，其余契约（`PianoRollProps`、音频引擎、房间、快照）仍然零 diff。
> 下面列出：② v2 阶段我放弃的改动及理由；③ 不涉及类型但会改变默认行为的改动；④ 需要你签字的清单。

---

## 1. 契约接触面核对

| 文件 | v2 | v2.1 | 说明 |
| --- | --- | --- | --- |
| `shared/src/scale.ts` | — | ✅ 新增 | 调式的唯一真相源（枚举、标签、集合、吸附） |
| `shared/src/model.ts` | ❌ 无 | ✅ 改 | 只加 `Project.key?`；`Clip` / `Note` 仍未新增字段 |
| `shared/src/validation.ts` | ❌ 无 | ✅ 改 | `validateProject` 校验 key，新增 `INVALID_KEY`；音符校验未放松 |
| `shared/src/time.ts` | ❌ 无 | ❌ 无 | 网格/吸附换算全部沿用 `ticksPerGrid`、`snapTick` |
| `shared/src/protocol.ts` | ❌ 无 | ✅ 改 | 只在 `project:update(d)` 上加可选 `key`；未新增消息类型 |
| `features/arrangement/contracts.ts` | ❌ 无 | ✅ 改 | `Timing` 加 `key?`；`PianoRollProps` / `AudioEnginePort` / `RoomGateway` 方法签名未变 |
| `client/src/audio/*` | ❌ 无 | ❌ 无 | 只调用既有 `previewNote(trackId, pitch, velocity, instrument?)`，引擎签名未动 |
| `server/*` | ❌ 无 | ✅ 改 | `project:update` 处理 key；房间、revision、快照逻辑未变 |

也就是说：**编辑面完全落在 `PianoRollProps` 这个既有插槽里，音色/引擎一行没碰**；v2.1 的改动
全部集中在「工程的调式」这一条纵向链路上（模型 → 校验 → 协议 → 服务端 → 传输栏 → 画谱板吸附）。

## 2. 我复核过「V2 到底需不需要改契约」——逐条对账

| FR | 依赖的既有契约 | 是否需要改 |
| --- | --- | --- |
| FR-1 注入与回退 | `PianoRollProps` + `main.tsx` 的 `PianoRoll` 插槽 | 不需要 |
| FR-2 绘制即写音符 | `grid.ts` 换算 + `validateClip` | 不需要 |
| FR-3 五种工具 | 纯客户端（`path.ts`） | 不需要 |
| FR-4 合并与覆盖 | `Note.start/duration` 语义 | 不需要（覆盖=拆分，见 §4） |
| FR-5 力度 | `Note.velocity` 0–127 | 不需要 |
| FR-6 音阶吸附 | `Project.key?`（v2.1 已加） | **已按你的决定改为工程级**（见 §0） |
| FR-7 试听 | `onPreview` → `previewNote(..., instrument)` | 不需要 |
| FR-8 撤销 | `EditHistory` | 不需要 |
| FR-9 只读 | `mode` 判别联合（readonly 分支**没有** `onChange`） | 不需要，编译期就挡住了 |
| FR-10 一轨一音色 | `Track.instrument` + `ChannelStrip` | 不需要；画布内没有乐器控件 |
| FR-11 协作链路 | `onChange → updateClip → saveClip → commitTrack` | 不需要 |
| FR-12 移动端 | CSS `touch-action` + 画布 | 不需要 |
| FR-13 空态 | 画布自绘 | 不需要 |

## 0. v2.1 契约改动：调式工程化（已应用，需你审阅）

动机：项目被反馈「太专业、门槛高」。把音高限制在工程调式内，新手随手画一条线也是调内音。
因此调式不能再是编辑器本地偏好，必须由工程拥有、所有客户端一致。

| 文件 | 改动 | 兼容性 |
| --- | --- | --- |
| `shared/src/scale.ts`（新增） | `ScaleMode`、`MusicalKey`、`SCALE_INTERVALS/LABELS`、`PITCH_CLASS_NAMES`、`scalePitchSet`、`snapToScale`、`keyLabel/keyValue/parseKeyValue`、`isMusicalKey` | 纯新增 |
| `shared/src/model.ts` | `Project.key?: MusicalKey`；`CreateProjectInput.key?`；`createProject` 透传 | 可选字段，**`SCHEMA_VERSION` 仍为 1**；旧文档无 key 即「自由半音」 |
| `shared/src/validation.ts` | `validateProject` 校验 key；新增错误码 `INVALID_KEY` | 只在 key 存在时生效 |
| `shared/src/protocol.ts` | `project:update` 与 `project:updated` 增加 `key?: MusicalKey \| null`（`null`=清除） | 同类型消息，可选字段；协议版本仍为 1 |
| `server/src/commands.ts` | `project:update` 应用/清除 key，广播回 `project:updated` | 仍限房主（原有 `FORBIDDEN` 语义） |
| `client/features/arrangement/contracts.ts` | `Timing` 增加 `key?: MusicalKey \| null` | 编辑器插槽 `PianoRollProps` 未动；v1 钢琴窗忽略该字段 |
| `client/features/arrangement/Transport.tsx` | 传输栏新增「调式」下拉（自由 + 4 调式 × 12 主音） | 只有 `canEditTiming` 可改 |
| `client/demo/{project,room,storage}.ts` | 种子写 `D 多利亚`（8 小节）；`setTiming` 应用 key；storage 升到 v6 | 旧 v1–v5 演示数据在读入时清除（清空工作区） |
| `client/features/drawboard/*` | 吸附改为读 `Project.key`，默认开启；工程内不再有独立的音阶下拉 | 编辑者仍可临时关掉吸附 |

设计要点：

1. **缺省自由**：没有 key 的工程与 v1 完全一致，不做任何音高限制，老房间不会被强行改调。
2. **吸附默认开**：只要工程有 key，画谱板一打开就是吸附状态——这是「降低门槛」的核心；
   想画半音时点一下「调式吸附」即可，不影响别人的工程设置。
3. **一个人能画调外音，但不会污染别人**：吸附是编辑器行为，key 才是工程契约；二者分离。
4. **不 bump schema**：可选字段对旧 JSON 是天然兼容的，`validateProject` 只在字段存在时检查。

## 0.1 v2.2 追加：编辑面试听 / 密度 / 鼓区（已应用，需你审阅）

| 文件 | 改动 | 兼容性 |
| --- | --- | --- |
| `features/arrangement/contracts.ts` | `PianoRollProps` 追加可选 `instrument?: InstrumentRef` 与 `transport?: EditorTransport` | 纯可选字段；v1 钢琴窗忽略，实现方无需改动 |
| `features/drawboard/*` | 每拍 1/2/4 密度、块/笔迹/叠加三态、鼓三段、试听传输、扫过与点亮、随机、清空 | 编辑器内部 |
| `features/arrangement/ArrangementPage.tsx` | 生成「全轨 + 当前草稿 clip」的试听快照，本地播放 | 不请求房间快照、不广播、不改 revision |
| `audio/engine.ts` | `rebuildChannels` 复用音色未变的通道 | 行为修复：不再每次 `loadSnapshot` 重建采样器 |

设计要点：

1. **试听与房间播放彻底分开**：试听只用同一个 `PlaybackSnapshot` 形状驱动本机引擎，不调用 `play:request`、
   不广播 `play:*`、不产生 revision；房间正在播放时试听按钮禁用，避免两套播放争用同一个 AudioContext。
2. **只有编辑者能试听**：`transport` 只注入 `mode="edit"` 的编辑器，只读视图保持静止。
3. **通道复用是"提交后没声音"的直接修复**：之前每次 `loadSnapshot` 都把全部 `TrackChannel` 重建，
   等于每次播放都重新解析钢琴 9MB + 弦乐 5.6MB + 鼓 1.6MB；现在音色未变就沿用已解码的采样器。
4. **播放不再抢跑提交**：`playPause` 在 `commitPending` 时直接提示；主传输按钮在提交期间禁用，
   避免"快照比 commit 早到 → 该轨被排除 → 静音"。
5. **试听与主传输分离（v2.7）**：`audio.onPosition` 在试听期间只更新 `auditionPosition`，
   主传输保持停止；主播放只在「引擎仍持有当前快照」时续播，否则一律重新 `requestPlayback`，
   因此试听后不会再把旧快照/草稿内容当成主播放。
6. **空格是文档级绑定（v2.7）**：捕获阶段处理，输入框/下拉/文本域内不拦截；`preventDefault`
   同时挡住页面滚动与聚焦按钮的默认激活。

## 0.2 v2.5 追加：笔迹成为数据（已应用，需你审阅）

动机：真相源是 `Note[]`、笔迹是反推的，一旦出现和弦，"按时间串成一条折线"必然横跳。
参考站的笔迹是原始数据，所以不会乱；我们把笔迹也存下来，但**只作为渲染提示**。

| 文件 | 改动 | 兼容性 |
| --- | --- | --- |
| `shared/src/model.ts` | `ClipStroke` / `ClipStrokePoint` / `ClipStrokeTool` 类型；`Clip.strokes?`；`cloneStrokes`；`createClip` 接收；`cloneContent` 深拷贝；`MAX_CLIP_STROKES = 64` / `MAX_STROKE_POINTS = 512` | 可选字段，`SCHEMA_VERSION` 仍为 1；旧片段无笔迹即回退反推 |
| `shared/src/validation.ts` | 校验笔迹（id 唯一、工具白名单、点数为 1–512、tick ∈ [0, clip.duration]、pitch ∈ [0,127]），新增 `INVALID_STROKE` | 只在字段存在时生效 |
| `features/drawboard/path.ts` | `strokeFromPoints`（按手采样，`line` 两点、`dots` 一点、鼓存鼓垫）、`appendStroke`（上限丢最旧）、`removeStrokesAt`、`strokeCoversRun` | 纯函数，有测试 |
| `features/drawboard/DrawBoard.ts` | 每笔写入笔迹；橡皮删相交笔迹；清空/随机清空笔迹；渲染优先画存储笔迹，未覆盖的音符按 run 补线 | 编辑器内部 |
| `features/arrangement/ArrangementPage.tsx` | 用钢琴窗编辑时丢弃笔迹（音符优先，避免笔迹与音符不一致） | 回退到反推 |
| 协议 / 服务端 | **未改**；笔迹随 `Clip` 走既有 `track:draft` / `track:commit` | `PROTOCOL_VERSION` 仍为 1 |

设计取舍：

1. **音符是唯一播放真相**：`createPlaybackSnapshot` 依旧只读 `content.clips[].notes`，笔迹不参与播放。
2. **有上限**：64 笔 × 512 点，超限丢最旧的一笔，避免 `localStorage` 与 WS 帧无限膨胀。
3. **不一致由"音符优先"兜底**：钢琴窗改音符 → 清空笔迹；随机生成没有真实手势 → 清空笔迹；
   旧片段没有笔迹 → 用单声部链反推（v2.4 的规则仍在）。
4. **只读端看得到作者的手**：笔迹随草稿/提交同步，和弦是并行线段，不再乱麻。

## 3. v2 阶段放弃、v2.1 才做的契约改动

**A. 把 key/scale 加进 `Project`** —— 见 §0，现已按你的要求实施。当时的顾虑（schemaVersion 迁移、
旧 `localStorage` 反序列化、协议载荷）实际都落在可控范围内：字段可选、不 bump 版本、旧数据按「无 key」处理。

**B. 给 `PianoRollProps` 加 `snap` / `preview` 配置**
代价：把「吸附策略」从编辑器抛给 C，v1 钢琴窗也得跟着改接口；
收益：小。→ 不做，编辑器自决。

**C. 给 `Note` 加 `stroke` / `path` 字段**
规格 §11 明确禁止，而且 `cellsFromNotes` 已能无损反推，没有信息丢失。→ 不做。

**D. 给协议加 `canvas:stroke` 消息**
整笔在 `pointerup` 落成 `Clip`，走既有 `track:draft` 已能满足「草稿仅本人可见 + 提交」；
新增消息要同时改服务端与所有客户端，且会绕过 `validateClip` 这道闸。→ 不做。

## 4. 已做、但不涉及类型的行为改动（**需要你点头**）

| 位置 | 改动 | 影响 | 回退方式 |
| --- | --- | --- | --- |
| `client/src/main.tsx` | 默认注入 `DrawBoardView`；`?editor=pianoroll` 回到 v1 | 打开 `/` 默认就是画谱板 | 改回一个三元表达式 |
| `ArrangementPage.updateClip` | 同轨**串行保存队列**（后写胜出），替代原来的 `void run(...)` | 连画两笔不会再乱序；错误仍进 notice | 恢复原实现 |
| `ArrangementPage` | 编辑器标签按 URL 显示「画谱板 / 钢琴窗」；帮助文案改成画线说明 | 纯文案 | 改字符串 |
| `client/vite.config.ts` | `input` 增加 `drawboard.html` | 多产出一个自测页 | 删数组项 |
| `arrangement.css` | 追加 `.drawboard-host` 尺寸规则（对齐 `.piano-roll-host`） | 编辑器最小高度 280px | 删两行 |

语义取舍（已按规格实现，若你有不同意见我再改）：

- **覆盖 = 拆分**：旧音符被中段覆盖时拆成两段；`< 1 网格`的残段直接丢弃。
- **橡皮 = 整音删除**：轨迹碰到哪个音符就整条删掉，不留碎片。
- **力度公式**：`clamp(round(40 + 80 * min(1, speed / 2)), 40, 120)`；固定模式恒 100；「点」工具因没有速度固定 100。
- **一次笔迹 = 一个 undo 步 = 一次 `onChange`**，拖拽期间只画**实时笔迹**（不画音符、不写模型），松手才落成音符。

## 5. 新增文件（全部在 `client/`，无新增依赖）

| 文件 | 职责 | 覆盖 FR |
| --- | --- | --- |
| `features/drawboard/path.ts` | 纯函数：`cellAt / cellsFromStroke / cellsFromNotes / mergeRuns / applyStroke / velocityForStroke / snapToScale` | FR-2/3/4/5/6，NFR-4/6 |
| `features/drawboard/theme.ts` | `TrackColor` → 画布调色板（FR-10：颜色=音轨） | FR-10 |
| `features/drawboard/DrawBoard.ts` | 命令式画布：渲染、指针笔迹、五工具、撤销、试听限频、滚动缩放、`destroy()` | FR-1/7/8/9/12/13，NFR-3 |
| `features/drawboard/DrawBoardView.tsx` | 实现 `PianoRollProps` 的 React 适配（与 `PianoRollView` 同构） | FR-1/11 |
| `client/drawboard.html`、`src/drawboard-dev.ts` | 独立自测页 `/drawboard.html` | M1 |
| `client/test/drawboard.test.ts` | 23 条纯函数用例 | NFR-4/5 |

## 6. 验证结果（本地实跑）

```text
pnpm --filter @iart/client typecheck   ✅ 0 error
pnpm test                              ✅ 144 passed（shared 57 + client 83 + server 4）
                                       新增：path 23 条、scale 5 条、key 校验/协议 6 条
pnpm build                             ✅ 产出 dist/drawboard.html
Vite dev 冒烟                          ✅ /、/src/main.tsx、drawboard 模块均 200
```

**没有做浏览器手测**（本环境没有 Playwright 之类的自动化浏览器）。需要你在 `pnpm dev` 后逐条过：

1. `/drawboard.html`：画一条上升线 → 音高单调不减、全部对齐网格；
2. 4 格横线 → 恰好 1 个音符；
3. 中段覆盖 → 旧音符拆成两段，无碎渣；
4. 橡皮划过 → 整音消失；
5. Ctrl+Z / Ctrl+Shift+Z 覆盖新增/覆盖/擦除三类；
6. `?editor=pianoroll` 能切回钢琴窗，`/` 默认是画谱板；
7. 工作台里选 `Blue Vibes` → 画 → 刷新还原 → 提交 → 播放出声；
8. `Comp Piano`（只读）画布不可写、形状与提交者一致。

## 7. 需要你签字的 5 行

- [ ] 接受「`/` 默认画谱板，`?editor=pianoroll` 回退」（`main.tsx`）
- [ ] 接受 `ArrangementPage.updateClip` 的串行保存队列
- [ ] 接受**调式工程化**（`Project.key?` + `project:update`，见 §0）
- [ ] 接受 v2.2 的编辑器可选扩展（`instrument` / `transport`）与音频通道复用
- [ ] 接受 v2.5 的 `Clip.strokes?`（笔迹仅作渲染提示，音符仍是播放真相）
- [ ] 接受「覆盖=拆分、橡皮=整音删除」
- [ ] 接受力度公式与固定 100

## 8. v2.1 实际落地的调式契约

```ts
// shared/src/scale.ts
export type ScaleMode = "major" | "minor" | "pentatonic" | "blues";

export interface MusicalKey {
  /** Pitch class 0-11 (0 = C, 5 = F). */
  root: number;
  mode: ScaleMode;
}

// shared/src/model.ts
export interface Project {
  // ...既有字段
  /** 可选工程调式；缺省 = 自由半音，等同 v1 行为。 */
  key?: MusicalKey;
}

// shared/src/protocol.ts
export interface ProjectUpdateMessage {
  // ...
  /** `null` 清除调式；省略保持原值。 */
  key?: MusicalKey | null;
}
```

配套：`createProject` 透传 `key`；`validateProject` 校验 `root ∈ 0…11` 且 `mode` 属于枚举（`INVALID_KEY`）；
demo 种子 `{ root: 5, mode: "blues" }`；storage 升到 v5 并给旧载荷补 key；传输栏用
`project:update` 同步；画谱板读 `Timing.key`，默认吸附，编辑者可临时关闭。

**没有 bump `SCHEMA_VERSION`**：字段可选，旧工程 JSON 缺 key 就是「自由半音」，无需迁移；
协议消息类型不变，只加可选字段，`PROTOCOL_VERSION` 仍为 1。
