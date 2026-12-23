# 项目进度与交接说明（v2）

> 快照：`main` = `b27a165`（PR #55 合并后）
> 测试：**288 passed**（shared 81 + client 189 + server 18）
> 构建：`pnpm typecheck` 0 error，`pnpm build` 通过

这是 v2「画谱编辑器」的进度与交接说明，取代 v1 的同类文档。完整规格见
[需求规格 v2](requirements.md)，本期的实现取舍见 [契约审阅单](drawboard-contract-review.md)，
排期与任务线见 [开工任务线](v2-taskline.md)。

> 还没做完的事与待决策项见 [收尾待办与完善清单](backlog-v2.md)（总览 issue #24）；
> 各组 agent 的接力提示词见 [agent-prompt.md](agent-prompt.md)。

---

## 1. 现在能跑什么

```bash
pnpm install
pnpm dev          # 前端 5173
pnpm dev:server   # 协作后端 8787（房间功能需要）
```

| 页面 | 地址 | 内容 |
| --- | --- | --- |
| Modal 16 实时音序器（v3.0 默认） | `/` | 16 步 × 8 轨协作即兴：初始自动生成、加入某轨操控、未占用轨自动演化 |
| DAW 工作台（v2） | `/daw.html` | 编排时间轴 + 画谱板 + 音频引擎 + 房间（原默认入口） |
| 打开分享片段 | `/daw.html?song=v1.…`（旧 `/?song=…` 自动转发） | 校验并导入本地工作台，持久化成功后清除 `song` 参数 |
| 画谱板自测 | `/drawboard.html` | 独立编辑器：五工具、显示切换、鼓区、随机 |
| 200 音符压测 | `/drawboard-perf.html` | 合成 200 音符 + 脚本拖动，输出 p50/p95/max 与 fps |
| v1 钢琴窗 | `/daw.html?editor=pianoroll` | 回退用，验证注入可切换 |
| 钢琴窗自测 | `/pianoroll.html` | v1 画布编辑器独立页 |
| 音频自测 | `/audio-demo.html` | 合成器/采样、M/S、FX、换音色 |

v3 默认页面没有房间时是本地自动演奏（点击任意处即开声）；在「协作房间」里创建房间（`kind: "jam"`）或凭房间 ID + 邀请码加入。默认工程说明（`/daw.html`）：`Dorian Sketch` —— 8 小节 D 多利亚、104 BPM、四轨（Dorian Kit / Dorian Bass / Dorian Keys 可编辑（已解锁） / Dorian Lead 草稿）。

---

## 2. 本期已实现

### 2.1 画谱板（D 组，M0–M2）

- 画线即写音符：横向是时间、纵向是音高；一笔 = 一个 undo 步 = 一次 `onChange`。
- 五种工具：自由 / 直线 / 阶梯 / 点 / 橡皮；拖拽中显示**实时笔迹**，松手才落音符。
- 每笔**单声部**：同一步只写一个音（取该步平均高度后吸附），竖直笔迹是音高跳进而不是和弦。
- 横向分辨率按参考站：**每拍 1/2/4 个音**；密度只会比工程网格粗，裁剪按 tick 边界。
- 画布显示三态：**音符块 / 笔迹 / 叠加**；和弦在笔迹视图里是并行线段。
- **笔迹是数据** `Clip.strokes?`（v2.5）：随草稿/提交同步，只读端看到作者真实笔画；
  上限 64 笔 × 512 点，超限丢最旧。
- 鼓轨纵向三段：踩镲 / 军鼓 / 底鼓（42/38/36），画布标注段名。
- 力度：按笔画速度映射 40–120，可切固定 100；试听按音高 50ms 限频。
- 随机生成、清空、只读模式；`destroy()` 释放监听、ResizeObserver 与 rAF。

### 2.2 工程级调式（v2.1 / v2.8）

- `Project.key?`：传输栏选主音 + 调式 —— 常用四种（大调 / 小调 / 五声 / 布鲁斯）+
  五种中古调式（多利亚 / 弗里吉亚 / 利底亚 / 混合利底亚 / 洛克里亚），大调=伊奥尼亚、小调=爱奥利亚；
  房主可改，经 `project:update` 同步；缺省「自由」= 全部半音。
- 新建房间默认 **C 五声**（最不容易出错），房主可换或清空。
- 画谱板默认吸附；调外行变暗、主音行高亮；编辑者可临时关闭吸附。
- `validateProject` 校验 key（`INVALID_KEY`），服务端拒绝非法值。

### 2.3 编辑面试听（v2.2 / v2.7）

- 编辑面自带 ▶/❚❚/■，播放**含草稿**的整首工程；不请求房间快照、不广播、不改 revision。
- 试听位置与主传输**分离**：主界面播放按钮与指针保持停止，只有画布有扫过光带与音符点亮。
- 主播放只有在引擎仍持有当前快照时才续播，否则重新取快照 —— 不再重放试听/旧内容。

### 2.4 音频与协作（v1 底子，v2 修补）

- lookahead 调度、每轨通道（Chorus/Delay/Reverb → Gain → Pan → master → limiter）。
- **通道复用**：`loadSnapshot` 时音色不变就沿用已解码采样器，提交后播放不再重解析 SF2。
- 房间：创建/加入、编辑与只读码、`track:draft` / `track:commit` / `play:request` / `live:control`。
- **播放状态按会话独立（v2.9）**：`play:request` 的 `play:snapshot` 只回发起者；暂停/继续/停止只作用于自己那一轮；
  `session:joined` 只恢复自己的 `playback`；别人的播放不会锁住你的主传输或编辑面试听。
- **只读成员也能播放（v2.10）**：听不是编辑，viewer 可发起/控制自己的播放；编辑、提交、`live:control` 仍限权限。
- 播放与提交不再抢跑：提交期间禁用主传输，`playPause` 会提示。
- **合成音色库（v2.12）**：复刻参考站 Draw a song 的纯合成路径（振荡器 + 滤波 + 包络，
  鼓组用滤波噪声 + 扫频），新增 12 种配方：piano / guitar / strings / flute / trumpet / marimba /
  bell / chime / synth / choir / bass / drums；示例工程改用新音色，旧存档里的采样器自动迁移；
  采样器版本留在 tag `backup/sampler-v2.11`。
- **空格（v2.13）**：没有打开片段或编辑面收起时，空格播放/暂停主传输；打开片段时仍是编辑面试听。
- **UI（v2.13）**：中性深色 + 黄色强调（参考站配色），胶囊按钮、大播放键、圆角卡片、统一音色面板。
- **产品决定（v2.13 / v2.14）**：节拍风格 / 加花 / Swing / Tap 速度放进后续版本（v3）；**LICENSE = MIT**（根目录 `LICENSE` + `THIRD_PARTY_NOTICES.md`）；**触屏行高无需放大**。
- **节拍与循环（v2.15）**：`Project.rhythm?`（9 种节拍风格 + Busy + Fills + Swing 0–0.6）由合成鼓组自动演奏；
  `Project.loopBars?`（4/8 小节）循环播放；传输栏可调，含 Tap 测速；`project:update` 同步，新建房间默认 `pop + fills`。
  编辑面试听不循环；离线渲染一遍并包含节拍。
- **片段分享（v2.16，#17）**：本地工作台「分享」把选中有音符片段（音符 + 笔迹 + 轨道名/音色 + 工程 bpm/拍号/网格/PPQ/调式/节拍/循环）
  编码为 `?song=v1.<base64url>`（8 小节 200 音符约 5.4 千字符）；打开链接校验后替换本地工作区（已提交可播放）、持久化并清除 `song` 参数，
  失败给可读提示并保留原工作区；仅本地工作台有分享入口（房间协作分享不做）。
- **随机乐句（v2.17，#40）**：画谱板工具栏「随机」改为「风格」（旋律/贝斯线/分解和弦/长音铺底/爵士乐句/布鲁斯乐句；鼓轨=鼓点）+「密度」（稀疏/适中/密集）+ 随机按钮；
  生成按乐器音域/中心、调式稳定/特征/终止度数、乐句语法（动机→应答→变奏→收束、休止、重音）进行，4/4 下旋律/爵士/布鲁斯优先拼接原创种子 cell（`features/drawboard/phrases.ts`），
  鼓轨按 `Project.rhythm` 风格复用 `BEAT_STYLES` groove；同日节拍风格新增 `jazz`（ride 八分 + 轻 kick/rim，默认 swing 0.55，反拍八分摆动），节拍风格共 10 种。
- **Modal 16 实时即兴音序器（v3.0）**：默认入口 `/` 改为协作 16 步音序器（10 旋律 / 8 和弦 / 7 贝斯音色目录中的全部 modal-16 音色 + 5 种合成鼓）；
  每轨在 `SequencerState.seats` 里有一个座位，成员 `jam:join` 后独占该轨的步进/音高/音色/电平/密度/LP/混响/延迟/展开/静音/随机，`jam:leave` 或断线自动释放；
  未占用轨由服务器每小节时钟调用 `advanceSequencerBar` 自动生成/漂移（pattern drift、harmonic drift、冻结）；房主可调全局与随机自动轨；
  客户端 `/` 首次手势即自动演奏（本地模式由浏览器内同一 bar 时钟演化），协议新增 `jam:*`（`PROTOCOL_VERSION` 仍为 1），`POST /rooms` 接受 `kind: "daw" | "jam"`（缺省 daw）；
  原 v2 工作台完整保留在 `/daw.html`，旧 `/?song=v1…` 自动转发。实现见 `shared/src/sequencer.ts`、`server/src/jam.ts`、`client/src/features/jam/`、`client/src/audio/jam*.ts`。
- **步进钢琴窗与音色微调（v3.1，#46）**：旋律/和弦/贝斯的 16 步下拉改为受当前调式约束的步进钢琴窗（`StepPianoRoll`）：点选落音/和弦根音（再点取消）、按住拖动自由绘制（跨列插值、按 Density 步距 4/2/1 抽稀、首尾保留、覆盖列重写且跳过列清空、实时预览松手提交一次）；行集合并入已存调外音符并标记；只读成员可看不可改，鼓轨保持点击开关。音色：MonoSynth 类（Supersaw/Juno/Acid303 + 全部 7 贝斯）单音快速换音，Fretless 0.07s / Acid 0.08s 滑音；ELECTRIC 改用 modal-16 三角波 MonoSynth；PIANO 改为更亮多分音 jam 钢琴；复用 kit 的 Rhodes/Vibes/Bells/Melltron/Wurly/Kalimba/暖垫做电平配平。实现见 `shared/src/sequencer.ts`（`applySequencerDraw` / `sequencerDrawStride`）、`client/src/features/jam/StepPianoRoll.tsx`、`client/src/audio/jam-voices.ts`。
- **演化时序对齐与音色/鼓组重做（v3.2，#48）**：生成/漂移公式与 modal-16 一致，问题在生效时序 —— `client/src/audio/jam-patterns.ts` 的 `planSequencerPatternSync` 区分已占轨（即时）与自动轨（排队到下一小节），`JamEngine` 在调度小节第 0 步前应用排队 pattern，本地 `LocalJamRoom` 只在播放时走 bar 时钟（tick 提前 250 ms，`JamRoom.setPlaying`），`advanceSequencerBar` 和声位置在漂移点始终推进。`audio/jam-voices.ts` 不再借用 kit，按 Tone.js 14.7.77 细节自写全部 25 音色（部分波 PeriodicWave、fat 堆叠、−24 dB 双二阶级联、真 FM/AM、11 分音钢琴）；鼓组 808/909 化（kick 52 Hz 鼓体 + 215→52 Hz/60 ms 下潜 + 580 ms 衰减 + 3 ms 敲击 + tanh，旧 4.2 kHz 扫频“激光”根因是误用 Tone `MembraneSynth.octaves` 的 2^octaves 而非倍数；snare 双模态 + 噪声；hat 6 个非谐方波；clap 4 连击 + 空气层；`JAM_DRUM_PROFILES`）。
- **操控轨调外音修复（v3.3，#50）**：`shared/src/sequencer.ts` 的 `repairOffModeMelodicNotes` 在根音/调式变化时（`advanceSequencerBar` 和声漂移、`driftSequencerHarmonic`、`patchSequencerGlobal` 的 Key/Scale/和声进行/位置、`regenerateSequencerPatterns` 的 RANDOM auto/all 回卷和声）对已占音高轨保留 `active`、`vel`、清空步与调内音，仅替换调外音：melody 正常随机池、bass 前五低音池、chords `pickChord` 整步重建；未占轨仍全量重掷，单轨 RANDOM 不触发修复。`StepPianoRoll` 不再为操控轨显示调外行。
- **移动端 UI 与音频修复（v3.4，#52）**：≤760px 保留纵向堆叠，Transport/Drift/FX 全局面板可折叠（走带默认展开、演化/FX 默认折叠，桌面始终展开）；走带吸顶 + safe-area、房间栏/音轨头/触控目标 ≥44px、步进钢琴窗触控滚动与提示、隐藏键盘图例。`audio/audio-compat.ts` 提供 `createStereoPannerCompat`（旧移动内核降级单声道）、`warmUpAudioContext`（静音 buffer 预热）与 `resumeAudioContext`（1.8 s 超时/状态校验/中文提示）；首次手势支持桌面 pointerdown + touchend/click/keydown，`startPlayback` 并发解锁不互相阻塞，播放中触摸/点击与 `visibilitychange`/`focus` 自动恢复；`engine.getAudioState()` 驱动「继续声音」条与手机静音提示；`/daw.html` 共用恢复逻辑与 panner 降级。
- **体感指挥实时叠加（v3.5，#52）**：`features/jam/sensor.ts`（`SensorGestureTracker`：β/γ 倾斜 + 线性加速度融合、校准中性、260 ms 活动锁存、快甩 520°/s 或 26 m/s²、700 ms 冷却；`sensorNoteForLane`、`sensorSidechainValue`）、`sensor-device.ts`（iOS 权限 + 事件监听）与 `SensorPanel.tsx`；仅对当前已操控音高轨生效、只叠加实时演奏不写 `SequencerState.patterns`；`JamEngine.setSensorNoteProvider` 在每个 lookahead 调度步触发 2 步长音符（静止即休止），左右控制本地侧链（默认 Lo-fi / Wobble / Vinyl，`setLiveFx` 不广播），快甩按目录循环下一音色并 `room.updateTrack({ instrument })` 同步；关闭/离开操控轨/卸载清理 provider、监听与本地 FX。
- **移动端音频加固与诊断（v3.6，#54）**：`audio-compat.ts` 新增 `primeAudioContext`（创建 context 后先静音预热并同步 `resume()` 再构图）与 `awaitAudioContextRunning`、移动 UA 混响秒数封顶 `capReverbSecondsForMobile`（上限 1.8 s；桌面/离线不变）；`audio/jam.ts` 的 `unlock()` 先 prime 再构图，lookahead 120→240 ms 并由 `audio/jam-clock.ts` 的 `recoverLateStepClock` 跳过迟到整步避免补发爆发；`master.ts` 与各轨卷积混响共用封顶；走带新增「试音」按钮（`JamEngine.probeAudio()` 直通 660 Hz + 状态/采样率/延迟 toast）、启动失败 `audioError` 详情条与重试；自动起播不再抢占按钮/下拉/输入/步进格（只空白处或 ▶）；HTTP 非安全环境点击体感改为立即提示需要 HTTPS/localhost（`adb reverse` / Chrome 受信任来源），不再误报不支持。
- **Modal 16 参考版（v2.18，#42）**：音色与听感设计参考 [modal-16](https://github.com/madmonk13/modal-16)（MIT，已在 `THIRD_PARTY_NOTICES.md` 登记）；
  新增 8 种合成音色（vibes / rhodes / wurly / kalimba / bells / mellotron / warm-pad / electric-bass，FM/AM/三角波 + modal-16 包络/滤波/音量）；
  主控链改为低通 8.2k → 轻 tanh 饱和 → 房间混响（3.2s / 14%）→ 磁带抖动（0.55Hz）→ 压缩（-16dB 4:1）→ 0.82 增益 → 安全限幅（引擎与离线共用 `audio/master.ts`）；
  示例工程改用 vibes 主奏 + Rhodes 和弦 + 电贝斯 + 合成鼓，旧 v6 存档一次性迁移内置轨音色（自定义音色与分享导入不动）；
  `drawboard/harmony.ts` 从其他已提交非鼓轨推断每小节和弦（最低音根音 + 调式叠三度七和弦 + avoid 音；五/六声调式不加约束），
  随机生成按和弦重配强拍/长音、贝斯跟根音、arp 用当前和弦、pad 为 2–3 音 voicing；`swingTickOffset` 让所有音符轨播放/离线渲染跟随 `Project.rhythm.swing`（存储 tick 仍网格对齐）。

---

## 3. 契约与语义（不要绕过）

| 规则 | 说明 |
| --- | --- |
| 时间是整数 tick | PPQ 960；`Clip.start` 绝对、`Note.start` 片段内相对、长度是网格整数倍 |
| 播放只取已提交 | `PlaybackSnapshot` 只含 `revision > 0` 的音轨；草稿不发声 |
| `revision === 0` | 表示从未提交；服务端权威 revision，不用 CRDT |
| 笔迹只是渲染 | `Clip.strokes?` 不参与播放；音符是唯一真相；不一致时以音符为准 |
| 试听不碰房间 | 编辑面试听只在本机 `loadSnapshot` + `play`，不产生 `play:*` |
| 播放按会话独立 | 每个客户端持有自己的 `PlaybackSnapshot` 与传输状态；`play:request/pause/resume/stop` 只回发起者，不广播给其他成员 |
| 一轨一音色 | 音色在通道条，画布内没有乐器选择 |
| solo/mute | 引擎算全局可听性，mute 优先于 solo |
| v3 房间（jam） | `kind: "jam"` 的房间使用独立 `sequencer` 状态；`jam:join` 占座后才能编辑该轨（房主可对任意轨发静音）；未占用轨由服务器 bar 时钟自动生成/漂移；`jam:state` 全量广播，客户端乐观更新、失败回滚 |
| v3 默认页 | `/` 为 Modal 16 实时音序器；`/daw.html` 保留 v2 工作台与分享；`PROTOCOL_VERSION` 仍为 1 |

---

## 4. 代码地图

```
shared/src/
  model.ts         Project / Track / Clip / Note / ClipStroke，commit / snapshot
  scale.ts         MusicalKey、音阶集合、吸附、标签与选择值解析
  validation.ts    validateProject / validateClip / validateNote（含 key、strokes）
  sequencer.ts     v3 实时音序器：SequencerState、生成/漂移/随机、patch、校验、座位权限（modal-16 生成规则）
  protocol.ts      WS 消息类型（project:update 带可选 key；jam:join/leave/track/global/randomize/state）

client/src/features/jam/
  JamWorkbench.tsx    房间入口/连接壳（本地模式 + 创建/加入 jam 房间）
  SequencerPage.tsx   16 步 × 8 轨页面、全局/轨道控制、键盘演奏、自动开声
  StepPianoRoll.tsx   调式约束的步进钢琴窗（点选/手绘、实时预览、只读展示）
  SequencerTrackRow.tsx / JamSlider.tsx / jam-meta.ts / jam.css
  local-jam-room.ts   本地 solo 房间（只在播放时走浏览器内 bar 时钟自动演化）
  websocket-jam-room.ts  WebSocket 房间客户端（乐观更新 + 失败回滚）

client/src/audio/
  jam-voices.ts   v3.2 自写全部 25 种音色 + 5 种经典鼓（Tone/modal-16 细节；`JAM_DRUM_PROFILES`）
  jam-patterns.ts pattern 同步规划（已占轨即时、自动轨延后到下一小节）
  jam.ts          JamEngine：16 步 lookahead、live/pending pattern、逐轨效果、顿音
  master.ts       主控链 + setFx（lo-fi / wobble / vinyl）

client/src/features/drawboard/
  DrawBoard.ts      状态、手势、撤销、校验、生命周期
  board-render.ts   只读 BoardFrame 快照，负责所有绘制
  board-dom.ts      注入样式与 DOM 工具
  path.ts           纯函数层出口
  types/cells/strokes/edit/density/drums/random   各司其职

client/src/features/arrangement/
  ArrangementPage.tsx  页面装配、播放/提交/试听、保存串行化
  audition.ts          试听快照构造（可单测）
  websocket-room.ts    F 组房间的客户端实现
  Transport.tsx        主传输 + 调式选择

client/src/audio/     engine / scheduler / synth / sampler / effects / channel / offline / jam / jam-voices / master
client/src/features/jam/  v3 Modal 16 实时音序器（默认入口）
server/src/           rooms / commands / jam / server / http（内存房间；jam 房间 bar 时钟）
client/test/          drawboard / audition / pianoroll / audio / demo-room / scheduler / harmony / jam-room / jam-audio
server/test/          collaboration / m3-collab / jam
```

---

## 5. 验证记录

| 里程碑 | 状态 | 证据 |
| --- | --- | --- |
| M0 纯函数冻结 | ✅ | `client/test/drawboard.test.ts` 覆盖映射、合并/裁剪、笔迹链、鼓区、密度、随机 |
| M1 独立可用 | ✅ | `/drawboard.html` |
| M2 接入主界面 | ✅ | `/` 默认画谱板，`?editor=pianoroll` 可回退 |
| M3 协作回归 | ✅ | `server/test/m3-collab.test.ts`（协议层）+ 双浏览器人工验收（提交/只读/播放/重连） |
| M4 打磨 | 🚧 | 压测页与静态审计已完成；真机与实测帧率待人工 |

命令：

```bash
pnpm typecheck   # 0 error
pnpm test        # 202 passed
pnpm build       # 通过
```

---

## 6. 未完成与已知限制

- **真机**：iOS Safari / Android Chrome 的连续绘制、页面回弹、命中尺寸需要真机确认。
- **实测帧率**：`/drawboard-perf.html` 会输出 p50/p95/max；需要人工在目标机跑一次并记录。
- **导出 / 分享**：`offline.ts` 已能离线渲染，但没有导出入口；分享链接未做。
- **节拍风格 / 加花 / swing**：参考站有，本期不做（属于编排功能）。
- **工具条**：仍与 `DrawBoard.ts` 同文件（约 150 行），继续拆分收益递减。
- **DOM 自动化**：画布交互目前靠手测，没有 Playwright 覆盖。
- **房间状态在内存**：服务端重启即丢；演示可接受。
- **笔迹与音符一致性**：钢琴窗改动会清空笔迹、随机生成不产笔迹，均回退到单声部链反推。

---

## 7. 交接原则

- 不要复制 `shared` 的类型，全部从 `@iart/shared` 引入。
- 所有音符写入必须过 `validateClip` / `validateNote`；不要绕过 `applyStroke` 直接改 `notes`。
- 播放以 `PlaybackSnapshot` 为准，不要在播放时读编辑中的草稿。
- 坐标换算只在 `features/pianoroll/grid.ts` 一处，不要在编辑器里写第二套。
- 契约变更走 Issue/PR，并同步 `shared/README.md`、`docs/requirements.md` 与消费方。
- `client/src/main.ts` 仍是临时自测页；正式入口是 `main.tsx`。
