# 项目进度与交接说明

> 快照日期：2026-12-11
> 基线提交：`40557da`，本地 C/F 集成分支 `feat/local-daw-collaboration`
> 测试：**83 passed**（shared 45 + client 34 + server 4）

本文用于让 F / G / H 组直接接手当前成果。E 组（BE）完成了模型、音频引擎、采样/合成音源、混音和效果；C 组的 DAW 工作台与 D 组的钢琴窗已合并进同一前端。

---

## 1. 当前可运行的东西

```bash
pnpm install
pnpm dev
# http://127.0.0.1:5173
```

三个入口：

| 页面 | 地址 | 内容 |
| --- | --- | --- |
| DAW 工作台 | `/` | C 组编排界面 + D 组钢琴窗 + E 组音频引擎 |
| 音频自测 | `/audio-demo.html` | E 组临时自测页：5 轨、M/S、FX、音色、音量/声相 |
| 钢琴窗自测 | `/pianoroll.html` | D 组画布编辑器独立页 |

DAW 工作台（`Blue Hour`，12 小节爵士蓝调，132 BPM）：

- 时间轴、播放指针、缩放、定位、BPM/拍号/网格；
- 4 条音轨：Brush Kit / Walking Bass / Comp Piano（只读）/ Blue Vibes（草稿）；
- 片段创建、移动、缩放，双击打开钢琴窗；
- 钢琴窗左侧带 C 标签的键盘：点击/滑过琴键试听，创建音符、抓取音符、拖动换音高时都会试听目标音；
- 草稿保存、提交、revision、只读查看；
- 播放快照只包含已提交音轨；播放中提交不影响本轮；
- 每轨音量、静音、独奏；引擎按全局 solo/mute 计算可听性。

协作联调另开终端运行 `pnpm dev:server`，再打开工作台的「协作房间」。本地可建房、用邀请码加入、私有编辑、提交和只读订阅。播放由发起端出声，其他端显示快照状态。[联调步骤](module-2-arrangement.md)

---

## 2. 已实现功能

### 2.1 共享模型与契约（`shared/`）

| 能力 | 文件 | 说明 |
| --- | --- | --- |
| 工程/音轨/块/音符类型 | `src/model.ts` | `Project → Track → Clip → Note` |
| tick / 秒 / 拍 / 小节换算 | `src/time.ts` | PPQ=960，网格 1/4～1/32 |
| 音符/Clip/工程校验 | `src/validation.ts` | 稳定错误码 + JSON path |
| 提交与播放快照 | `src/model.ts` | `commitTrack`、`createPlaybackSnapshot` |
| 每轨音色/效果 | `src/model.ts` | `InstrumentRef`、`TrackEffects` |
| WebSocket 协议类型 | `src/protocol.ts` | 客户端/服务端消息联合类型 |
| 单元测试 | `test/*.test.ts` | 45 个 |

关键语义：

- `Clip.start` 是工程绝对 tick；`Note.start` 是相对 Clip 的 tick；
- 音符长度必须是网格整数倍，默认起点也对齐；
- `Track.content` 只存**已提交**内容；草稿在 `TrackDraft`；
- `revision = 0` 表示从未提交，`PlaybackSnapshot` 自动排除；
- 快照包含每轨的 `instrument / mixer / effects`，且深拷贝；
- `track:commit` 可带可选 `instrument` / `effects`；
- 暂不引入 CRDT，服务端 `baseRevision + commit` 足够。

### 2.2 音频引擎（`client/src/audio/`）

| 能力 | 文件 | 说明 |
| --- | --- | --- |
| 播放控制 | `engine.ts` | play/pause/stop/seek、位置回调、结束回调 |
| 调度 | `scheduler.ts` | 25ms 扫描未来 120ms，按音频时钟排程 |
| 合成器 | `synth.ts` | PolySynth、ADSR、滤波、声部淘汰 |
| 采样器 | `sampler.ts` | smplr + Soundfont2，异步 ready，失败回退合成器 |
| 音源工厂 | `instruments.ts` | 按 `InstrumentRef` 创建 synth/sampler |
| 混音/独奏/静音 | `channel.ts` | 增益、声相、全局 solo/mute 计算 |
| 每轨效果 | `effects.ts` | Chorus / Delay / Reverb，程序生成 IR |
| 离线渲染 | `offline.ts` | `renderSnapshotToBuffer`，支持采样/合成/效果 |
| 测试 | `test/*.test.ts` | 34 个 |

音频链路：

```
Instrument
  → TrackEffectsChain (Chorus / Delay / Reverb)
  → Gain
  → StereoPanner
  → master
  → limiter
  → destination
```

能力细节：

- **音色切换**：`setTrackInstrument(trackId, ref)`，保留音量/声相/效果；播放中会从当前 tick 继续；
- **solo/mute**：任一轨 solo 时，只播放 solo 且未静音的轨；
- **效果**：`setTrackEffects(trackId, effects)`，参数平滑；
- **异步音源**：`play()` 等待所有采样 ready；
- **失败回退**：采样加载失败自动用合成器，播放流程不中断；
- **离线渲染**：与实时播放共用音源/通道/效果逻辑。

### 2.3 内置音源（全部 CC0 / 公共领域）

| id | 音源 | 授权 | 位置 |
| --- | --- | --- | --- |
| `piano` | FreePats Upright Piano KW | CC0 | 本地 SF2，9.0MB |
| `strings-cc0` | FreePats Synth Strings #1 | CC0 | 本地 SF2，5.6MB |
| `drums-cc0` | FreePats Synth Percussion | CC0 | 本地 SF2，1.6MB |
| synth 预设 | Basic Saw / Square / Triangle / Sine / Pluck / Pad | 自有代码 | 无采样 |

许可证汇总见 `THIRD_PARTY_NOTICES.md`。

### 2.4 已验证的场景

- 5 轨同时播放、暂停、停止、seek；
- 5 轨分别 mute / solo；
- 播放中切换音色（Piano ↔ Strings ↔ Synth）；
- 每轨 Chorus / Delay / Reverb 实时调整；
- 切音色保留当前效果；
- 离线渲染（4.5 秒约 250ms，峰值正常）；
- DAW 工作台加载、播放、暂停、停止、BPM/拍号显示；
- 播放中 M/S 实时改变通道增益，solo 只保留目标轨；
- 工作台通道条切换音色，播放中从当前 tick 继续并保留混音/效果；
- 工作台调整音量/声相与合唱/延迟/混响，写入 `Track` 并实时生效；
- 只读音轨锁定音色和效果，音量/声相仍可本地监听；
- D 组画布钢琴窗在 DAW 编辑器区域挂载，点击空白格写入草稿；
- 钢琴窗带标签的左侧键盘可试听（C1–C6 标签、指针所在音高读数），左键创建/拖动音符时试听目标音高；
- 试听走 `previewNote(trackId, pitch, velocity, instrument?)`，通道未建立时用传入音色创建（草稿轨也能听到自己的音色）；
- `/audio-demo.html` 与 `/pianoroll.html` 独立入口；
- 无 console 错误（真实用户操作路径）。

---

## 3. 尚未实现

| 组 | 未实现 |
| --- | --- |
| C / D | 本地房间联调已通过。正式部署与团队集成验收待进行。 |
| F | 已实现内存房间。进程重启后状态恢复待完善。 |
| G | 手机表演页正式接入房间及真机验收待进行。 |
| H | CI、E2E、开发环境文档、部署、兼容性测试 |
| E | SF3、用户采样 manifest、音色/效果预设、移动端性能测试 |

当前限制：

- 协作房间广播基础混音，音色与效果随音轨提交，下一轮快照生效；
- 房间状态在服务端内存中，播放由发起端渲染；
- 效果顺序固定为 Chorus → Delay → Reverb 并联，没有旁通/预设；
- 没有音频轨（AudioClip），只有 MIDI/音符轨；
- 已有本地服务器集成测试和双浏览器验收，浏览器 CI 与音频质量测试待补。

---

## 4. 各组启动清单

### C 组：DAW 主界面

**状态**：入口在 `client/src/main.tsx`。默认打开本地演示，从「协作房间」使用 `WebSocketRoomGateway` 接入 F 组服务。

先读：

- `shared/README.md`
- `client/README.md`
- `client/src/audio/types.ts`
- `shared/src/model.ts`

可直接使用：

```ts
engine.loadSnapshot(snapshot);
engine.onPosition((tick) => { /* 播放指针 */ });
engine.onEnded(() => { /* 回到起点 */ });

engine.setTrackMix(trackId, { volume, pan });
engine.setTrackMuted(trackId, muted);
engine.setTrackSoloed(trackId, soloed);
engine.setTrackEffects(trackId, effects);
await engine.setTrackInstrument(trackId, ref);
```

最小验收：

1. 时间轴（至少 8 小节）与刻度；
2. 播放指针与音频同步；
3. BPM / 拍号显示（编辑可后置）；
4. 音轨列表 + 块式 Clip 窗；
5. 播放/暂停/停止/定位；
6. 点击音轨进入 D 的钢琴窗；
7. 只读查看他人已提交音轨的入口。

建议先选择 React / Svelte / 原生 TS 之一，再建 `client/src/features/` 目录；不要复制 `main.ts` 的临时布局。

### D 组：钢琴窗

**状态**：已完成并合并（PR #6），通过 `client/src/features/pianoroll/PianoRollView.tsx` 注入 DAW，已在两个本地浏览器会话中验证编辑与只读。左侧键盘槽、音高读数和试听已接入，下一步补充 E2E。

先读：

- `shared/src/model.ts`（`Note`、`Clip`、`grid`）
- `shared/src/time.ts`（`ticksPerGrid`、`snapTick`）
- `shared/src/validation.ts`（`validateNote`）
- `client/src/features/pianoroll/grid.ts`（`KEYBOARD_WIDTH`、`pitchName`、`scrollYForPitch`）
- `engine.previewNote()`

最小验收：

1. 网格渲染与缩放/滚动；
2. 绘制/拖动/改长度/删除；
3. 吸附到网格，所有写入经过 `validateNote`；
4. 力度编辑；
5. 撤销/重做；
6. 只读模式查看他人提交内容；
7. 左侧键盘带 C 八度标签，指针所在音高在工具栏显示；
8. 点击琴键、创建/抓取/拖动音符时试听目标音高（同一音高不重复触发）。

### F 组：协作后端

**目标**：实现 `shared/protocol.ts` 的服务端。

先读：

- `shared/src/protocol.ts`
- `shared/src/model.ts`（`commitTrack`、`createPlaybackSnapshot`）
- `shared/src/validation.ts`

最小验收：

1. 创建/加入房间；
2. WebSocket 连接、心跳、断线重连；
3. 每轨 `revision` 与 `baseRevision` 冲突处理；
4. `track:commit` 接收 `content` + 可选 `instrument/effects`；
5. `play:request` 生成 `PlaybackSnapshot` 并广播；
6. 只读订阅；
7. `live:control` 转发（不落库）。

本地已实现内存房间。HTTP 签发编辑、只读和表演令牌，WebSocket 负责房间状态与事件。详见 [运行与接口](../server/README.md)。

### G 组：传感器表演端

**目标**：移动端页面，用设备方位实时控制混音。

先读：

- `client/src/audio/types.ts`（`setTrackMix`）
- `shared/src/protocol.ts`（`live:control`）

最小验收：

1. iOS 用户手势授权 / Android 降级；
2. 初始位置标定；
3. 相对姿态 → pan/volume；
4. 20～30Hz 发送，平滑/死区/限幅；
5. 后台切换后恢复；
6. 无权限时给出可用降级。

### H 组：集成 / QA / DevOps

**目标**：让任何人 30 分钟内跑起来，并保证 `main` 可构建。

最小验收：

1. `pnpm install && pnpm dev` 一条命令；
2. CI：typecheck + test + build；
3. Playwright：建房 → 编辑 → 提交 → 播放 → 只读查看；
4. 固定演示浏览器/设备；
5. 部署演示环境；
6. `docs/dev-setup.md`。

---

## 5. 需要团队决定的事

1. **项目 LICENSE**：仓库目前没有 LICENSE；这会影响是否能采用 GPL/AGPL 的音源/效果代码。
2. **UI 框架**：C/D 需要统一（当前 client 是原生 TS + Vite）。
3. **提交范围**：solo/mute/效果是否进入 `track:commit`（协议已给 `effects` 留了可选字段，mixer 还没有）。
4. **同步方案**：确认服务端权威 revision + 快照，还是引入 CRDT。
5. **目标设备**：桌面优先还是移动端优先；iOS Safari 需要最早验证。
6. **资产策略**：当前仓库已有约 16MB SF2；继续加音源时用 Git LFS 还是外部 CDN。

---

## 6. 命令与检查

```bash
pnpm test        # 83 tests
pnpm typecheck
pnpm build
pnpm dev
```

目录：

```
shared/          模型、时间、校验、协议
client/          音频引擎、音源、效果、自测页
client/public/   CC0 SF2 资产
docs/            分工、调研、采样规格、进度
server/          内存房间、WebSocket、版本与实时混音（F 组）
```

---

## 7. 交接原则

- **不要复制 `shared` 的类型**；所有组从 `@iart/shared` 引入。
- **不要绕过 `validateNote` 写音符**；编辑器所有写入路径都要校验。
- **播放以 `PlaybackSnapshot` 为准**；不要在播放时直接读编辑中的草稿。
- **契约变更走 Issue/PR**，同时更新 `shared/README.md` 和消费方。
- **`client/src/main.ts` 是临时自测页**，C/D 正式 UI 应替换它，而不是在它上面堆功能。

## 8. 对应 GitHub Issues

- [#1 C：DAW 主界面](https://github.com/vigna0733/iart-daw-collab/issues/1)
- [#2 D：钢琴窗编辑器](https://github.com/vigna0733/iart-daw-collab/issues/2)
- [#3 F：协作后端](https://github.com/vigna0733/iart-daw-collab/issues/3)
- [#4 G：传感器表演端](https://github.com/vigna0733/iart-daw-collab/issues/4)
- [#5 H：CI / E2E / 部署](https://github.com/vigna0733/iart-daw-collab/issues/5)
