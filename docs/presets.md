# 工厂即兴预设 · Velvet Dusk / Midnight Chrome / Cobalt Drill

> 版本：v3.7（2026-12-25）\
> 源定义：[`shared/src/jam-presets.ts`](../shared/src/jam-presets.ts)\
> 可移植状态：[`velvet-dusk.json`](presets/velvet-dusk.json)、[`midnight-chrome.json`](presets/midnight-chrome.json)、[`cobalt-drill.json`](presets/cobalt-drill.json)

三套预设都是完整的 `SequencerState`，不只是音色名：速度、调式、手写 pattern、音色选择、混音、效果与自动演化节奏一起设计，并通过同一套 `validateSequencerState()` 校验。本地入口与新建 jam 房默认打开 Velvet Dusk；URL 加 `?preset=midnight-chrome` 切换 Midnight Chrome，`?preset=cobalt-drill` 切换 Cobalt Drill，`?preset=random` 回到原来的随机生成。`POST /rooms` 的 `preset` 字段支持同名选项；`JamWorkbench` 创建房间时会带上当前查询参数。

## Velvet Dusk · 暖色慢拍电钢灵魂乐

**84 BPM · D Dorian · `RHODES + PAD + ELECTRIC`**

- **和声**：第 1 拍 F3 A3 C4 E4 叠在 D2 上 = Fmaj7/D（省去重复根音的 Dm9）；第 3 拍 G3 B3 D4 E4 叠在 G2 上 = G6/9。最高声部 F→G、C→D，E 为共同音，变化平滑。
- **旋律**：A4 C5 E5 D5｜B4 D5 G5 E5 D5 B4，全部来自 D Dorian；从 1 起算，第 2、3、6、8、10、14 步留白，第 12 步 G5 是亮点。
- **贝斯**：ELECTRIC 三角波单音的 D2–A2–G2–D3 主线，穿插低力度 D2、B2、G2 气声音；低通 55、居中、几乎不送混响。
- **鼓组**：切分底鼓（0 起算）`0,7,10`，军鼓 `4,12` 加第 15 步轻鬼音，拍手只轻叠第 12 步；闭镲 `0,2,4,8,10,12,15`，开镲 `6,14`。
- **混音**：电钢 72 低通、30% 混响、12% 延迟、72% 合唱；暖垫 50 低通、52% 混响、6% 延迟；鼓总线 76 低通、20% 混响、8% 延迟；主控 `wobble 0.22 / lofi 0.10 / vinyl 0.04`。
- **演化**：`patternBars 16`（约 45.7 秒后首次改图案）、`harmonicBars 32`、进行 `i-bVII`（约 91.4 秒后开始 D→C）。

## Midnight Chrome · 暗色半拍 Trap

**140 BPM · C Aeolian · `BELLS + CHOIR + SUB`**

- **律动**：半拍（half-time）Trap 的军鼓与拍手只在第 3 拍、即 16 步中的第 9 格（0 起算为 step 8）落下，第 16 格有轻军鼓鬼音。底鼓采用强切分：`0,3,6,10,11,14`；十六分踩镲铺满 14 格，另有开镲在第 7、15 格。
- **808 低频**：SUB 正弦单音，长释放。音高 C2–C2–G2–Ab2–C3–Eb2：先围绕 Cm9 根音，再以 G2 两格上行动机接到 Abmaj7；Eb2 从上方小三度回落至下一小节的 C2。低音干声居中，让底鼓与 SUB 共同承担下潜。
- **暗色和声**：CHOIR（triangle8 合唱式铺底）演奏 Cm9 → Abmaj7。前者 `Eb3 G3 Bb3 D4` 叠在 C2 上；后者 `Ab3 C4 Eb4 G4` 叠在 Ab2 上。四个声部在换和弦时整体上行纯四度，保持 C Aeolian 内的暗到亮抬升。
- **冷光铃音**：BELLS 的 AM 铃音奏出 `G4 Bb4 C5 Eb5 D5｜G5 Eb5 C5 Bb4 Ab4`，收束到下一小节 G4。所有音都在 C Aeolian 内，并同时适合上方两个和弦；22% 延迟、28% 混响与 38% 合唱把它拉成长尾。
- **混音**：底鼓电平 0.90、军鼓 0.68、拍手 0.34、闭镲 0.50、开镲 0.37；鼓总线保持清晰（96 低通、10% 混响、无延迟），CHOIR 用 60 低通、56% 混响与 10% 延迟铺底；主控 `wobble 0.18 / lofi 0.04 / vinyl 0.03`，只留一丝磁带色。
- **演化**：`patternBars 16`（约 27.4 秒后首次改图案）、`harmonicBars 32`（约 54.9 秒后）、进行 `i-bVI-bVII`，后续根音会从 C 移到 Ab，再到 Bb。加入操控后可冻结该轨自动演化。

## Cobalt Drill · 冷硬低步 Drill

**128 BPM · D Phrygian · `KALIMBA + SWPAD + FRETLESS`**

这是 Midnight Chrome 的“更慢、更沉、更冷”姊妹预设。140 BPM 降到 128 BPM，调式从 C Aeolian 换成带半音压迫的 D Phrygian，所有主音色与鼓型都重新写过。

- **3-3-2 律动**：底鼓是 `0,3,6 | 8,11,14`（0 起算），把一小节推成两组 3-3-2；军鼓与拍手仍落在半拍第 3 拍（0 起算 step 8），第 16 格再补一记轻鬼军鼓。闭镲 14 格，开镲改在第 8、16 格（0 起算 7、15），比 Trap 版的后半拍开镲更“拖”。
- **滑音低音**：FRETLESS 是贝斯目录里唯一带 70 ms portamento 的音色。低音跟随底鼓的六个切分点：`D2 → F2 → D2 | Eb2 → G2 → F2`，下小节回到 D2，把末尾 F2 拉成下滑小三度。D2–F2–D2 在 Dm7 上走根音、三音、根音；Eb2–G2–F2 在 Ebmaj7 上走根音、三音、九音。低通 44、干声、居中。
- **Phrygian 和声**：SWPAD（fat saw 合成垫）用 Dm7 `D3 F3 A3 C4` → Ebmaj7 `Eb3 G3 Bb3 D4`。四个声部一起上行 1–2 个半音，这是 i→♭II 的暗色“那不勒斯式”抬升；每个和弦在第 1、5 格与第 9、13 格重触发，让慢起音叠成厚重的暗流。同时新增可选和声进行 `i-bII`（`[0,1]`），DRIFT 面板可见 `i → ♭II（半音上行）`。
- **半音拨弦钩子**：KALIMBA 的 FM 拨弦比 BELLS 更干、更硬。旋律 `D5 Eb5 D5 C5 | Bb4 A4 Bb4 D5`，用 D→Eb、Bb→A 的邻音来回擦出暗色；全部属于 D Phrygian，八度池内校验通过。22% 延迟、30% 混响、46% 合唱，音色清晰但留出空间给滑音低音。
- **混音**：底鼓 0.90、军鼓 0.70、拍手 0.34、闭镲 0.50、开镲 0.38；鼓总线 92 低通、12% 混响、无延迟；SWPAD 用 56 低通、58% 混响与 10% 延迟做冷色远景；主控 `wobble 0.22 / lofi 0.09 / vinyl 0.05`，比 Midnight Chrome 更暗、更脏一点。
- **演化**：`patternBars 16`（约 30 秒后首次改图案）、`harmonicBars 32`（约 60 秒后）、进行 `i-bII`，根音会从 D 滑到 Eb；加入操控后该轨冻结自动演化。

## 怎么试听

在已部署新构建的环境：

- 暖色默认预设：`/iart/` 或 `/iart/?preset=velvet-dusk`；
- Trap 预设：`/iart/?preset=midnight-chrome`；
- Drill 预设：`/iart/?preset=cobalt-drill`；
- 原来的完全随机：`/iart/?preset=random`。

打开后首次点击（或 ▶）解锁并开始播放；页面顶部标题下会显示 `Velvet Dusk`、`Midnight Chrome` 或 `Cobalt Drill`。本地默认入口为 `http://127.0.0.1:5173/`（必须先运行协作后端才能建房）。在线上旧构建尚未更新时，可用“协作房间 → 加入房间”试听临时预设房间；服务器内存态，重启后失效。

## 代码与扩展

`JAM_PRESETS` 登记元数据，`createJamPresetState(id, name?)` 按 id 构造全新状态。`LocalJamRoom({ preset })` 选择预设、`preset: null` 恢复随机；`server/src/http.ts` 校验 `POST /rooms` 的 `preset`；`JamWorkbench` 读取 `?preset=` 并传给本地房间与建房请求。新增预设时在 `JAM_PRESETS` 登记元数据、在工厂 `switch` 中实现，并补充 `validateSequencerState`、和声/八度池、深拷贝与漂移测试。

## 验证

`shared/test/jam-presets.test.ts` 覆盖三套预设的完整状态校验、深拷贝隔离、旋律音属于当前调式的八度池、和弦/低音关系、鼓点位置，以及连续 32 小节自动演化后状态仍合法。`client/test/jam-room.test.ts` 覆盖默认预设、Trap、Drill 与随机回退；`server/test/jam.test.ts` 覆盖默认房间、自选预设、随机建房与非法预设拒绝。当前共 **304 项**测试通过（shared 93 / client 192 / server 19），类型检查、前端生产构建、后端构建通过。
