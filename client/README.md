# @iart/client

前端工程。默认入口是 v3「MODAL·16 JAM」实时即兴音序器；原 C 组 DAW 编排工作台、D 组画谱板/钢琴窗、E 组音频引擎与采样/合成音源完整保留在 `/daw.html`。

## 运行

```bash
pnpm install
pnpm dev
# http://127.0.0.1:5173  （Modal 16 实时音序器；/daw.html 为 v2 画谱工作台）
```

`pnpm dev` 会先构建 `@iart/shared`，再启动 Vite。首次点击或按键才会创建 `AudioContext`（浏览器自动播放策略要求用户手势）；音序器页首次手势后自动开始演奏。

手机走局域网并需要体感传感器时，必须使用 HTTPS（或 localhost）：先运行 `pnpm lan:cert`，再在另一终端运行 `pnpm dev:lan:https`（需要 `pnpm dev:server` 提供 API/WSS 代理），详见 [局域网 HTTPS 与手机登录](../docs/lan-https.md)。`lan-https` 模式绑定 `0.0.0.0:5173` 并加载 `.cert/iart-lan.crt` + `.key`，普通 `pnpm dev` 不受影响。

联调房间时，另开一个终端运行 `pnpm dev:server`，再从页面顶部展开「协作房间」。创建/加入房间后可用房间 ID 和编辑或只读邀请码在另一个浏览器加入。[后端接口与本地联调](../server/README.md)

| 页面 | 地址 | 用途 |
| --- | --- | --- |
| Modal 16 实时音序器（默认） | `/` | 16 步 × 8 轨协作即兴：自动生成、加入操控、房间 jam |
| DAW 工作台（v2） | `/daw.html` | 原编排界面 + 画谱板 + 分享链接；旧 `?song=v1…` 自动跳转到这里 |
| 画谱板自测 | `/drawboard.html` | D 组独立编辑器：五工具、显示切换、鼓区、随机 |
| 画谱板压测 | `/drawboard-perf.html` | 200 音符脚本拖动，输出 p50/p95/max 与 fps |
| v1 钢琴窗 | `/daw.html?editor=pianoroll` | 回退到旧编辑器，验证注入可切换 |
| 音频自测 | `/audio-demo.html` | E 组自测页：音色、M/S、FX、离线渲染 |
| 钢琴窗自测 | `/pianoroll.html` | D 组 v1 画布自测页 |

## Modal 16 实时即兴音序器（v3.0）

- 入口 `src/main.tsx` → `features/jam/JamWorkbench.tsx`。本地模式使用 `features/jam/local-jam-room.ts`（浏览器内 bar 时钟自动演化）；协作模式通过 `/api/collab/rooms` 创建 `kind: "jam"` 的房间并连 `/ws`，`features/jam/websocket-jam-room.ts` 负责乐观更新与回滚。
- 本地模式默认打开手工预设 **Velvet Dusk**（84 BPM D 多利亚，`RHODES` 电钢旋律 + `PAD` 暖垫 + `ELECTRIC` 贝斯）；`?preset=midnight-chrome` 切换 **Midnight Chrome**（140 BPM C Aeolian 半拍 Trap，`BELLS` + `CHOIR` + `SUB`）；`?preset=cobalt-drill` 切换 **Cobalt Drill**（128 BPM D Phrygian，`KALIMBA` + `SWPAD` + `FRETLESS` 滑音低音与 3-3-2 底鼓）；`?preset=random` 回到原有随机生成。创建协作房间时同一个查询参数会随建房请求发送；`LocalJamRoom({ preset: null })` 同样可显式选择随机。
- 页面 `features/jam/SequencerPage.tsx`：16 步 × 8 轨（melody / chords / bass / kick / snare / hihat / clap / openhat）。每轨可「加入操控」，加入后编辑步进、音高/根音、音色、电平/密度、LP/混响/延迟/展开、静音与随机；未加入的轨由房间自动生成/漂移。房主额外控制 BPM、主音/调式、pattern/harmonic drift、进行、冻结、全局 FX（wobble / lofi / vinyl）、鼓总线与「随机自动轨」。
- **步进钢琴窗（v3.1）**：`features/jam/StepPianoRoll.tsx` 取代旋律/和弦/贝斯的 16 步下拉。横轴与音序器 16 步/拍组对齐，纵轴为当前调式在该轨八度池内的音高行（并入该轨已存音符，调外行有标记），高音在上；**点选**落音或选和弦根音（自动叠三度五度），再点当前音/根音取消；**按住拖动**手绘旋律/和弦根音，跨列线性插值，落点按 Density 用 `applySequencerDraw` / `sequencerDrawStride` 抽稀（4 分/8 分/16 分，首尾保留），笔触覆盖的列会被重写（跳过的内部列清空），拖动中预览、松手一次提交。只读成员显示同样网格但不可编辑；鼓轨保持点击开关。共享纯函数在 `shared/src/sequencer.ts`。
- 交互：空格播放/停止；1–3 静音 melody/chords/bass，4 整组鼓，5–9 鼓分轨；Shift+数字独奏（房主），0 全部取消静音（房主）；Z/X 本地 1×/2× 顿音；当前步高亮。
- 音频 `audio/jam.ts`（`createJamEngine`）：16 步 lookahead 循环、每轨低通/合唱/混响/延迟、鼓总线、主控 `setFx`、本地顿音；`audio/jam-voices.ts` 覆盖全部 modal-16 音色（10 旋律 / 8 和弦 / 7 贝斯）与 5 种合成鼓（v3.2 起不再借用 kit 的 modal 近似；`kit.ts` 保持 DAW 专用，`master.ts` 共用）。`audio/master.ts` 新增 `setFx`（lo-fi 低通、wobble 深度、vinyl 噪声）。
- **音序器音色微调（v3.1）**：`audio/jam-voices.ts` 对 modal-16 的 MonoSynth 类音色（Supersaw / Juno / Acid 303 + 全部贝斯）启用单音快速换音，Fretless（0.07s）与 Acid/Acid 303（0.08s）带 portamento 滑音；电贝斯（ELECTRIC）改用 modal-16 三角波 MonoSynth 配方；钢琴改为 jam 专用、更亮且自然衰减的合成钢琴；Rhodes/Vibes/Bells/Melltron/Wurly/Kalimba/暖垫继续复用 v2.18 kit 配方并做电平配平。
- **演化时序与音色重做（v3.2）**：
  - **小节线对齐**：`audio/jam-patterns.ts` 的 `planSequencerPatternSync` 区分「已占轨（立即生效）」与「自动轨（排队到下一小节）」；`JamEngine` 在调度每个小节第 0 步前才应用排队的自动 pattern（`triggerStep` 读 live patterns），因此服务器/房间时钟到达的 pattern drift、和声重配、随机自动轨都不会在小节中间突变；本地 `LocalJamRoom` 只在 `setPlaying(true)` 后走 bar 时钟，并按提前 250 ms 的相位 tick 以配合引擎 120 ms lookahead。共享 `advanceSequencerBar` 在和声漂移到点时即使所有音高轨都被占用也会推进 `harmonicPosition`（modal-16 同款行为，仅不重配已占轨音符）。
  - **25 种音色全部自写**：`audio/jam-voices.ts` 不再借用 kit 的 modal 近似，按 Tone.js 14.7.77 的实现细节重建：`partialWaveCoefficients` 生成 `triangle8`/`sawtooth8`/`sawtooth4` 的 `PeriodicWave`；fat 振荡器按 `count/spread` 做相位、失谐与 `-6-1.1·count` dB 堆叠；Monosynth 的 −24 dB 滤波为两只同 Q 双二阶级联并共享滤波包络；FM/AM 用真实调制（含 −10 dB 内部余量）与各自的调制包络；钢琴 11 分音 + 带通噪声锤击 + 力度低通；单音切断与 Fretless/Acid 滑音沿用 v3.1。导出元数据助手：`jamPresetOscillators`、`jamPresetRolloff`、`jamPresetModulation`、`JAM_DRUM_PROFILES`。
  - **鼓组（808/909 化）**：底鼓 = 52 Hz 正弦鼓体 + 215→52 Hz / 60 ms 的音高下潜 + 580 ms 鼓体衰减 + 3 ms 敲击 + tanh 饱和（旧实现对 Tone `MembraneSynth.octaves` 取 2 的指数，得到 4.2 kHz 扫频“激光”；参考实现只是把 C1 频率乘以 7 ≈ 229 Hz）；军鼓 = 185/330 Hz 鼓腔模态 + 带通噪声（3.1 kHz）+ 4.5 kHz 高频金属丝；踩镲/开镲 = 六个非谐方波振荡器（40 Hz × 2, 3, 4.16, 5.43, 6.79, 8.21）+ 7 kHz 高通 + 9.5 kHz 峰值均衡 + 噪声；拍手 = 4 连击（11 ms 间隔）+ 尾音 + 6 kHz 空气层。所有鼓仍保持 16 步开关与 `createJamDrum` 接口，详细参数在 `JAM_DRUM_PROFILES` 中可测。
  - **操控轨调外音修复（v3.3）**：共享 `repairOffModeMelodicNotes` 在根音/调式变化时，对已占音高轨保留 active/vel 与调内音，仅替换调外音（melody 正常随机池、bass 前五低音池、chords `pickChord` 重建整步；空步保持为空）；覆盖 `advanceSequencerBar`、`driftSequencerHarmonic`、`patchSequencerGlobal`（Key/Scale/和声进行/位置）与 `randomizeSequencer` 重置和声位置；未占轨仍全量重掷并按 FR-20 在下一小节生效，已占轨修复随共享状态即时生效。
- **移动端适配与音频修复（v3.4）**：
  - 布局（≤760px，用户选定的「纵向堆叠 + 可折叠全局面板」方案）：走带/演化/FX 三个全局面板可折叠（走带默认展开、演化/FX 默认折叠，标题摘要显示关键值），桌面 ≥761px 始终展开且无折叠标题；走带吸顶并适配 `safe-area-inset-*`；房间栏、音轨头、按钮/选择器 ≥44px 触控目标；步进钢琴窗保留内部横向滚动并提示「左右滑动查看 16 步 · 按住拖动绘制」，隐藏仅键盘提示；360/390/430 宽与横屏无页面级横向溢出；`index.html` viewport 加 `viewport-fit=cover`。
  - 音频：`audio/audio-compat.ts`（`createStereoPannerCompat` 缺少 `createStereoPanner` 时降级单声道 gain；`warmUpAudioContext` 播 1 帧静音 buffer；`resumeAudioContext` 带超时并校验最终状态）；`audio/jam.ts`、`audio/channel.ts`、`audio/engine.ts` 与 `SequencerPage.tsx` 使用它。首次手势支持 `pointerdown`（非触摸立即启动）/`touchend`/`click`/`keydown`；播放中触摸/点击与 `visibilitychange`/`focus` 重新尝试 `unlock()`；播放启动失败会在提示条显示「再点一次播放按钮」；`engine.getAudioState()` 供 UI 轮询，`suspended`/`interrupted` 时显示恢复条与手机静音开关/音量提示。
- **移动端音频加固与诊断（v3.6）**：
  - 解锁：`audio-compat.ts` 新增 `primeAudioContext`（同步预热 + 立即 `resume()`）与 `awaitAudioContextRunning`；`audio/jam.ts` 的 `unlock()` 在创建 `AudioContext` 后先 prime 再构建音频图和混响 IR，避免手机 Chrome/WebView 因构图耗时而错过手势解锁。启动/恢复失败会保留详情在音频提示条（`音频未启动：…` + 重试），不再只闪一条 toast。
  - 卡顿：`LOOKAHEAD_SECONDS` 升到 240 ms，`audio/jam-clock.ts` 的 `recoverLateStepClock` 在调度迟到超过半步（最多 120 ms）时跳过整步而不是把过期步一次性补发；`audio-compat.ts` 用移动 UA 判定 `capReverbSecondsForMobile`，手机端混响 IR 上限 1.8 s（`jam.ts` 各轨与 `master.ts` 主控卷积共用），降低 WebView 渲染线程的卷积负载；桌面 UA 与 Node 测试保持原始长度。
  - 诊断与交互：走带新增「试音」按钮（`JamEngine.probeAudio()` 直通 destination 播 660 Hz 短音并返回 state/sampleRate/延迟，通过提示显示结果与媒体音量提示）；自动起播跳过按钮/下拉/输入/步进格等控件，只在空白区域或 ▶ 开始，避免触发播放后布局变化导致控件点击落空；`/daw.html` 同样复用 prime/resume 通路。
  - 体感安全环境：`SensorPanel` 开启时若 `window.isSecureContext === false` 直接提示当前为 HTTP 局域网，需要 HTTPS 或 localhost（并提示 `adb reverse tcp:5173 tcp:5173` 后在 Android Chrome 打开 `http://localhost:5173/`，或在 `chrome://flags/#unsafely-treat-insecure-origin-as-secure` 信任该地址），不再误报“浏览器不支持”；微信/夸克等 WebView 通常不提供体感传感器。
- **体感指挥（v3.5）**：`features/jam/sensor.ts` 是纯逻辑 `SensorGestureTracker`（方向 β/γ + 线性加速度融合；校准中性；260 ms 活动锁存；快甩阈值 520°/s 或 26 m/s²、700 ms 冷却；`sensorNoteForLane` 映射到调式与轨道八度池、`sensorSidechainValue` 基于当前 FX 基值增量）。`sensor-device.ts` 负责 iOS 手势内 `requestPermission()` 与全局 `deviceorientation`/`devicemotion` 监听；`SensorPanel.tsx` 仅对当前成员已操控的音高轨开放，开启时同步启动走带，区间每 90 ms 更新读数并调用 `engine.setLiveFx` 写本地侧链（不广播）；`JamEngine.setSensorNoteProvider` 在每个 lookahead 调度步采样并触发 2 步长的实时音符（不进入 `SequencerState.patterns`）。快速甩动在目标轨音色目录中依次循环下一个音色，通过 `room.updateTrack({ instrument })` 同步；关闭体感/离开目标轨/卸载会清理 provider、本地 FX 与监听。传感器需要授权；多数手机浏览器还要求 HTTPS。
- 契约：状态在 `shared/src/sequencer.ts`（`SequencerState`、patch/生成/漂移/随机/校验/权限），协议消息 `jam:join/leave/track/global/randomize/state`，`session:joined` 带 `roomKind` 与 `sequencer`；`POST /rooms` 接受 `kind`（缺省 `daw`）。

## DAW 工作台

- 时间轴、播放指针、8 小节 D 多利亚演示工程 `Dorian Sketch`（104 BPM）；
- 音轨/片段创建、移动、缩放、双击打开钢琴窗；
- 本地演示与协作房间均支持草稿、提交、revision 和只读查看；
- 本地工作台选中有音符的片段后，点击「分享」复制链接。链接包含当前片段（含草稿音符和笔迹）、轨道名称与音色，以及工程的速度、拍号、网格、调式、节拍与循环设置。收件人打开链接会替换浏览器里的本地工作台，点击主传输的「播放」即可试听。
- 剪贴板不可用时，底栏会显示可手动复制的链接。分享给其他设备时，请从对方能访问的部署地址打开工作台再生成链接。默认的 `localhost` 开发地址只能在本机访问。
- 分享会保留片段在时间轴上的位置。若已打开 4/8 小节循环，主传输仍只播放循环范围内的音符。8 小节、200 个音符的测试载荷长约 5.4 千字符，笔迹会增加长度。
- 播放从 `requestPlayback(startTick)` 生成 `PlaybackSnapshot`，只包含已提交音轨；
- 音频适配器 `features/arrangement/audio-adapter.ts` 直接驱动 E 组 `AudioEngine`；
- 钢琴窗通过 `features/pianoroll/PianoRollView.tsx` 注入 D 组画布编辑器；
- 钢琴窗左侧键盘槽带 C 八度标签，点击琴键或创建/拖动音符时通过 `previewNote` 试听目标音高；
- 编辑器通道条 `features/arrangement/ChannelStrip.tsx` 提供音色切换、音量/声相和每轨效果；
- 音量、静音、独奏作用于当前播放通道，引擎负责全局 solo/mute 可听性；
- 本地演示支持实时换音色和效果。协作房间把音色和效果作为草稿随音轨提交，从下一轮快照生效。
- **合成音色库（v2.12）**：`audio/kit.ts` 复刻参考站 Draw a song 的配方（振荡器 + 滤波 + 包络），12 种音色：piano / guitar / strings / flute / trumpet / marimba / bell / chime / synth / choir / bass / drums；鼓组为合成（kick/snare/hat/ohat/clap/rim/shaker/toms）。示例工程已改用这些合成音色；原采样器音色仍可在通道条选择（对应 tag `backup/sampler-v2.11`）。
- **随机乐句（v2.17）**：画谱板工具栏的「随机」改为「风格」（旋律 / 贝斯线 / 分解和弦 / 长音铺底 / 爵士乐句 / 布鲁斯乐句；鼓轨为「鼓点」）与「密度」（稀疏 / 适中 / 密集）两个下拉 + 随机按钮（一次撤销）。生成结合乐器音域、工程调式（稳定音/特征音/终止音）与小节级乐句语法；旋律/爵士/布鲁斯优先取 `features/drawboard/phrases.ts` 的原创种子 cell 按调式拼接变奏，鼓轨按项目节拍风格（或随机风格）复用 `BEAT_STYLES` groove。
- **爵士节拍（v2.17）**：`Project.rhythm.style` 新增 `jazz`（ride 八分 + 轻 kick/rim，默认 swing 0.55；`swing` 按反拍八分摆动，`beatSwingOffset`）。
- **Modal 16 音色与听感（v2.18）**：通道条新增「Modal 16 音色」组（颤音琴 / 电钢琴 / 沃利策 / 卡林巴 / 钟铃 / 磁带长笛 / 暖垫 / 电贝斯，FM/AM/三角波配方参考 modal-16，MIT）；示例工程改用 vibes 主奏、Rhodes 和弦、电贝斯、合成鼓（旧 v6 存档会自动迁移内置轨音色）。主控链（`audio/master.ts`）为低通 → 轻饱和 → 房间混响 → 磁带抖动 → 压缩 → 0.82 增益 → 安全限幅，实时与离线一致；全局 `swing` 现在也作用于音符轨（存储 tick 仍网格对齐）。
- **和弦上下文（v2.18）**：`features/drawboard/harmony.ts` 从其他已提交非鼓轨推断每小节和弦（最低音作根音 + 调式叠三度），随机生成在强拍/长音上重配到和弦音/安全张力音并避开 avoid 音；贝斯线跟当前和弦根音、arp 用当前和弦、pad 改为 2–3 音和弦 voicing；无其他轨时使用调式默认进行。`PianoRollProps` 新增可选 `harmony`，`DrawBoardOptions` 新增 `harmony` / `setHarmony`；随机风格会按乐器给出推荐默认（鼓→鼓点、贝斯/电贝斯→贝斯线、pad/弦乐/合唱/暖垫→长音铺底、其余→旋律）。

## 音频引擎 API

```ts
const engine = createAudioEngine();
await engine.unlock();               // 用户手势后创建/恢复 AudioContext
engine.loadSnapshot(snapshot);       // 替换播放计划并停止
await engine.play(0);                // 从 tick 开始
engine.pause();
engine.seek(3840);
engine.stop();

engine.setTrackMix(trackId, { volume: 0.6, pan: -0.3 }); // 20Hz 调用安全
engine.setTrackMuted(trackId, true);
engine.setTrackSoloed(trackId, true); // 任一轨 solo 时，只播放 solo 且未静音的轨
engine.setTrackEffects(trackId, {
  chorus: { mix: 0.2 },
  delay: { time: 0.3, feedback: 0.3, mix: 0.15 },
  reverb: { mix: 0.25 }
});
await engine.previewNote(trackId, 60, 100);
// 第 4 个可选参数是音色：通道还不存在时按它创建（草稿轨也能试听自己的音色），
// 通道已存在则沿用当前音色，不会重建通道。
await engine.previewNote(trackId, 60, 100, { kind: "sampler", preset: "drums-cc0" });

// 单轨换音色：保留音量/声相；播放中会从当前 tick 继续
await engine.setTrackInstrument(trackId, {
  kind: "sampler",
  preset: "strings-cc0"
});

engine.onPosition((tick) => { /* 更新播放指针 */ });
engine.onEnded(() => { /* 回到起点 */ });
```

实现细节：

- **lookahead 调度**：每 25ms 扫描未来 120ms 的事件，按 `AudioContext.currentTime` 排程，避免 `setTimeout` 抖动。
- **tick 为唯一位置单位**：只在调度边界转换成秒，换算全部来自 `@iart/shared`。
- **每轨一条通道**：`InstrumentAdapter → Chorus/Delay/Reverb → Gain → StereoPanner → master → limiter`；乐器可以是合成器或采样器。
- **参数平滑**：音量/声相使用 `setTargetAtTime`（30ms），传感器 20Hz 更新不会产生阶跃。
- **快照不可变**：播放计划来自 `PlaybackSnapshot`，播放中编辑工程不会改变当前声音。
- **声部上限**：每轨默认 32 个复音，超出时淘汰最老的声部。
- **异步音源**：`play()` 会等待所有采样 `ready`；加载期间 `stop()` 可以取消等待。
- **单轨换音色**：`setTrackInstrument()` 只替换一条轨的乐器，保留音量/声相；播放中会暂停并从当前 tick 继续。自测页每条轨有音色下拉框。
- **solo / mute**：引擎按全局状态计算可听性。自测页保存本地混音，协作房间通过 `track:mix` 同步基础混音。
- **每轨效果**：`Instrument → Chorus/Delay/Reverb → Gain → Pan → master`。效果为并联湿声，干声保持 1；混响用程序生成 IR，不依赖外部文件。自测页每条轨有 FX 面板。

## 采样音源

采样器基于 [`smplr`](https://github.com/danigb/smplr)（MIT），注册表在 `src/audio/sampler.ts`：

```ts
// 工程里只存 id，不存采样路径
instrument: { kind: "sampler", preset: "piano" }
```

当前演示注册：

| id | 音源 | 说明 |
| --- | --- | --- |
| `piano` | FreePats Upright Piano KW（CC0） | 本地 SF2，9.0MB，2 力度层 |
| `strings-cc0` | FreePats Synth Strings #1（CC0） | 本地 SF2，5.6MB |
| `drums-cc0` | FreePats Synth Percussion（CC0） | 本地 SF2，1.6MB；GM 鼓键映射到该库的 48+ 键位 |

- 三个采样音源都是本地 SF2，不依赖外部网络；首次播放只需解析本地文件。
- 采样加载失败时自动回退到内置合成器，播放/暂停/定位等流程不会中断。
- SF2 通过 `smplr` 的 `Soundfont2` 读取；用户采样接入规格见 [`docs/sample-spec.md`](../docs/sample-spec.md)。

## 目录

```
src/audio/
  engine.ts     WebAudioEngine：transport、unlock、快照加载、调度循环
  scheduler.ts  快照 → 绝对 tick 事件、lookahead 窗口（纯函数，有测试）
  synth.ts      SynthVoice / PolySynth
  sampler.ts    SamplerInstrument、采样注册表（smplr）
  instruments.ts 根据 InstrumentRef 创建合成器/采样器
  effects.ts    每轨 Chorus / Delay / Reverb 插入效果
  channel.ts    TrackChannel：效果、增益、声相、solo/mute
  presets.ts    内置合成器预设
  offline.ts    OfflineAudioContext 离线渲染
  types.ts      AudioEngine / InstrumentAdapter 接口
src/features/arrangement/  DAW 工作台（C 组）：时间轴、传输、房间、音频适配器
src/features/pianoroll/   钢琴窗（D 组）+ PianoRollView React 适配器
src/demo/                  Dorian Sketch 本地演示房间与 D 多利亚种子工程
src/demo.ts                E 组 5 轨快照演示
src/main.tsx               DAW 入口（React）
src/main.ts               E 组自测页入口（/audio-demo.html）
src/pianoroll-dev.ts      D 组自测页入口（/pianoroll.html）
```

## 测试

```bash
pnpm --filter @iart/client test
pnpm --filter @iart/client typecheck
```

目前覆盖调度事件生成/裁剪、lookahead 窗口、混音参数钳制、预设回退。真实音频链路通过自测页人工验收（播放/暂停/定位/音量/声相/试听）。

## 未实现 / 下一步

- SF3 与 `spessasynth` 路径（SF2 已通过 `smplr` 的 `Soundfont2` 接入）；
- 用户采样 manifest 加载器与 SFZ 子集解析；
- 导出 `.wav`（`renderSnapshotToBuffer` 已支持采样、合成与效果）；
- 手机表演页接入同一房间并完成真机验收；
- 音频链路的自动化测试（OfflineAudioContext 渲染 + RMS 断言）。
