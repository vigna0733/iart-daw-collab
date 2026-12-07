# BE 阶段开源方案调研与路线报告

> 调研日期：2026-12-04。范围：B（音乐数据模型/时间核心）与 E（音频引擎/音色）。
> 音色/采样专项的细化评估见 [`instrument-feasibility.md`](instrument-feasibility.md)。
> 结论用于选型，不代表最终架构；所有许可证信息以对应仓库当前 LICENSE 为准。

## 0. 结论摘要

1. **B 不需要从零发明，但也不建议直接套用现成 DAW。** 数据模型可参考 DAWproject 的轨道/片段/音符结构；节拍换算自己实现（纯函数，约 300 行）；协作同步**先不要上 CRDT**——本项目按音轨归属编辑，同一音轨只有一个编辑者，服务端「revision + 提交快照」足够，Yjs 留作后续可选。
2. **E 的可行主线是「Web Audio 合成器 + 浏览器内采样器」。** 调度器自己写薄薄一层（lookahead），音色先用内置合成器，采样用 `smplr`（MIT，SFZ/SoundFont）或 `spessasynth`（Apache-2.0，SF2/SF3/DLS，AudioWorklet）。二者都能在纯浏览器内完成，不引入原生依赖。
3. **openDAW / GridSound 是很好的架构参考，但都是 AGPL-3.0。** 可以读代码、学设计，**不要直接复制进本仓库**，否则整个项目会被 AGPL 传染（除非团队接受开源协议）。
4. **Kontakt 不能直接接入浏览器。** 浏览器无法加载 VST3/AU/AAX，Kontakt 也没有 Web/WASM 版本；WebCLAP 只能跑「开源 CLAP 编译成 wasm」的插件。要通过 Kontakt 出声，必须在原生侧加一个「伴生宿主 / 桥接器」，属于**可选增强项，不建议放进核心交付**（详见第 3 节）。
5. **建议第 1 周只做 B，第 2 周再开 E**；B 的契约冻结是 C/D/F 开工的前置条件。Kontakt 需求如果必须做，安排 3 天 spike，不阻塞主线。

## 1. B 阶段：模型与时间核心

### 1.1 能力拆解

| 能力 | 关键问题 | 建议做法 |
| --- | --- | --- |
| 时间基准 | tick 还是秒？PPQ 取多少？ | 内部统一整数 tick，PPQ=960；秒只在音频调度边界出现 |
| 速度/拍号 | 支持中途变速、变拍号吗？ | 用 tempo map + time-signature map（事件列表），第一版支持恒定值但结构留好 |
| 网格与量化 | 「最小时间单位」怎么定义？ | `grid = PPQ / 4`（十六分音符）为默认，可配置 1/8、1/16、1/32；音符长度必须是 grid 的整数倍 |
| 数据结构 | 工程/音轨/块/音符如何嵌套？ | `Project → Track → Clip → Note`；时间一律 tick，音符 `{pitch, start, length, velocity}` |
| 提交语义 | 草稿、revision、快照如何表达？ | 每条音轨独立 revision；快照只引用「已提交 revision」；快照不可变 |
| 校验 | 非法音符如何拦截？ | 所有写入走 `validateNote`；边界、重叠、超范围统一报错码 |
| 序列化 | JSON 还是二进制？ | JSON + schema 版本号；后续需要再上二进制/压缩 |

### 1.2 候选项目

| 项目 | 许可证 | 可借鉴/可依赖 | 判断 |
| --- | --- | --- | --- |
| [DAWproject](https://github.com/bitwig/dawproject)（Bitwig + PreSonus） | MIT | 轨道、通道、Clip、Note、自动化、速度/拍号的 XML schema；导入/导出格式 | **借鉴结构**；以后可做 `.dawproject` 导入导出，提升作品可迁移性 |
| [Tone.js](https://github.com/Tonejs/Tone.js) | MIT | `Transport`、PPQ、时间/音符换算、调度思路 | **可依赖**其时间工具，但音频引擎仍建议自管时钟 |
| [Tonal](https://github.com/tonaljs/tonal) | MIT | 音名、音程、和弦、音阶 | 需要「C4/ MIDI 60」转换时依赖 |
| [openDAW](https://github.com/andremichelle/openDAW) | AGPL-3.0（另有商业许可） | Box 图结构、协作工程、Rust/WASM 引擎、WebCLAP 宿主 | **只读参考**，不复制代码 |
| [GridSound](https://github.com/gridsound/daw) | AGPL-3.0 | 钢琴窗/时间轴/混音器的 Web 实现 | **只读参考** |
| [Magenta NoteSequence](https://github.com/magenta/magenta-js) | Apache-2.0 | 量化后的音符序列模型、MIDI 互转 | 需要 MIDI 导入时参考 |
| [Yjs](https://github.com/yjs/yjs) | MIT | CRDT 文档同步、presence | **第一版不引入**；同音轨并发编辑成为需求时再评估 |
| [Automerge](https://github.com/automerge/automerge) | MIT | JSON 文档 CRDT、历史 | 同上；包体较大（~320KB wasm） |
| [ShareDB](https://github.com/share/sharedb) | MIT | JSON 文档 OT、服务端权威 | 若不做 CRDT，可参考其 revision 模型 |

### 1.3 关键判断：本项目不需要 CRDT（第一版）

- 需求是「一条音轨由一名用户负责」，**同一音轨不存在多人同时改同一个块**。
- 真正的并发点只有：提交、播放请求、只读订阅、传感器实时消息。
- 这些用「服务端权威状态 + 每轨 revision + 客户端 baseRevision 校验」即可，逻辑可测、易排查。
- 引入 Yjs/Automerge 会增加：文档模型约束、历史压缩、服务端持久化、调试成本，而收益很小。
- 触发再评估的条件：出现「多人同时编辑同一音轨/同一 Clip」的明确需求。

### 1.4 B 的交付边界（建议）

```
shared/src/
  model.ts        Project / Track / Clip / Note / Revision / Snapshot 类型
  time.ts         tick ↔ 秒 ↔ 拍 ↔ 网格；tempo map 求值
  validation.ts   validateNote / validateClip / 错误码
  protocol.ts     WS 消息类型（与 F 共管）
  index.ts        对外导出
```

验收：给定 BPM 与拍号，任意 tick 的秒位置、任意音符的网格合法性、快照的不可变性都有单测覆盖。

## 2. E 阶段：音频引擎与音色

### 2.1 能力拆解

| 能力 | 关键问题 | 建议 |
| --- | --- | --- |
| 音符调度 | `setTimeout` 抖动不可接受 | lookahead 调度：每 25ms 扫描未来 100ms 的事件，用 `AudioContext.currentTime` 精确排程 |
| 合成 | 用现成 Synth 还是自建？ | 第一版 `Oscillator + Biquad + ADSR Gain` 的复音合成器，够用且可控 |
| 采样音色 | SoundFont / SFZ / 采样包？ | 先 `smplr`（简单、MIT）或 `spessasynth`（GM 完整、AudioWorklet）二选一 |
| 混音 | 每轨音量/声相、主输出 | `GainNode + StereoPannerNode`，主输出加 `DynamicsCompressor` 当简易限制器 |
| 实时参数 | 传感器 20Hz 更新会阶跃 | `setTargetAtTime` / 线性 ramp，参数平滑 50～100ms |
| 播放位置 | UI 指针要跟音频走 | 以音频时钟为准反推 tick，`requestAnimationFrame` 只做渲染 |
| 离线渲染 | 测试/导出 | `OfflineAudioContext`；Node 侧可用 `node-web-audio-api` 做 CI |
| 性能 | 移动端复音数有限 | 复音上限、声部 stealing、按距离/优先级淘汰 |

### 2.2 候选项目

| 项目 | 许可证 | 定位 | 判断 |
| --- | --- | --- | --- |
| [Tone.js](https://github.com/Tonejs/Tone.js) | MIT | Web Audio 框架：Transport、Synth、Effect | **推荐依赖**：合成器/效果/时间工具；调度器可部分复用 |
| [smplr](https://github.com/danigb/smplr) | MIT | 浏览器采样器：SoundFont、SFZ、钢琴/鼓机 | **推荐首选**：API 简单、包小、够用 |
| [spessasynth](https://github.com/spessasus/spessasynth) | Apache-2.0 | SF2/SF3/DLS 合成器，AudioWorklet/Worker | **GM/完整 SoundFont 首选**；支持离线导出 |
| [soundfont-player](https://github.com/danigb/soundfont-player) | MIT | 老牌 SoundFont 播放器 | 维护较弱，作为备选 |
| [sfizz](https://github.com/sfztools/sfizz) | BSD-2-Clause | 原生 SFZ 采样器（VST/LV2/JACK） | **原生侧桥接**时可用；浏览器内需自行 wasm 化，不建议 |
| [Web Audio Modules 2](https://github.com/WebAudioModules) | MIT | Web 插件标准（WAM） | 若要做「可扩展音色插件」可参考；第一版不必 |
| [WebCLAP](https://github.com/free-audio/web-clap) | 以仓库为准 | CLAP → wasm，浏览器内跑插件 | 只能跑开源 CLAP；**不能跑 Kontakt** |
| [node-web-audio-api](https://github.com/ircam-ismm/node-web-audio-api) | BSD-3-Clause | Node.js 的 Web Audio 实现 | 用于服务端离线渲染/CI 测试 |
| [openDAW](https://github.com/andremichelle/openDAW) | AGPL-3.0 | Rust/WASM 音频引擎、WebCLAP 宿主 | 架构参考，不复制 |

### 2.3 音色路线对比

| 路线 | 优点 | 缺点 | 适用 |
| --- | --- | --- | --- |
| 内置合成器（振荡器 + 包络 + 滤波） | 零资源、可控、启动快、离线可渲染 | 音色偏电子，不像真实乐器 | **第一版必做**，保证所有设备能出声 |
| SoundFont（.sf2/.sf3） | 一个文件一套 GM 音色；`spessasynth` 成熟 | 体积大（几十 MB）；音色质量参差 | 需要「像乐器」时 |
| SFZ + 采样 | 音色好、可自由组合；`smplr` 支持 | 需要整理采样与映射；版权要逐个核对 | 演示曲需要真实钢琴/弦乐时 |
| WebCLAP/WAM 插件 | 可扩展、社区音色 | 生态早期；Kontakt 等商业插件不可用 | 后续增强 |
| 原生宿主桥接（Kontakt 等） | 专业音色 | 复杂、延迟、授权、部署成本高 | 仅作为可选演示（见第 3 节） |

### 2.4 E 的交付边界（建议）

```
client/src/audio/
  engine.ts        loadSnapshot / play / pause / stop / seek / onPosition
  scheduler.ts     lookahead 调度、tempo map 求值
  synth.ts         复音合成器（Oscillator + ADSR + Filter）
  sampler.ts       smplr / spessasynth 适配
  mixer.ts         每轨 Gain/Pan、主输出、限制器
  params.ts        传感器参数平滑
  offline.ts       OfflineAudioContext 渲染（测试/导出）
```

验收：
- 8 轨 × 每轨 32 音符、20 秒播放无明显丢音/爆音；
- 暂停/恢复/定位后，指针与听觉位置一致；
- 声相/音量在 20Hz 更新下无阶跃噪声；
- 离线渲染结果可重复（同输入同输出）。

## 3. 专项：能否桥接 Kontakt 等外置音源？

### 3.1 直接结论

| 问题 | 结论 |
| --- | --- |
| 浏览器能直接加载 Kontakt（VST3/AU/AAX）吗？ | **不能。** 浏览器没有原生插件宿主；Kontakt 无 Web/WASM 版本 |
| 能把 Kontakt 编译成 wasm 吗？ | **不能。** 闭源、依赖原生框架、带授权与加密样本库；WebCLAP 只适用于开源 CLAP |
| Kontakt 自带网络音频/OSC 接口吗？ | **没有公开的网络音频接口。** 它接受 MIDI 输入、宿主自动化；没有官方 OSC/远程音频 API |
| 可以通过桥接让它出声吗？ | **可以，但需要原生侧程序。** 且要解决「谁渲染、音频如何回传、多人如何同步」 |
| 适合放进本项目核心吗？ | **不适合。** 建议做成可选适配器/演示，不阻塞主线 |

### 3.2 四种桥接方式

| 方式 | 原理 | 延迟 | 协作适配 | 复杂度 | 评价 |
| --- | --- | --- | --- | --- | --- |
| A. Web MIDI → 本机 Kontakt Standalone | 浏览器把音符发到虚拟 MIDI 端口，Kontakt 独立运行出声 | 低（本地） | **差**：只有本机听得到，其他人听不到；无法混入网页工程 | 低 | 仅适合本地演示 |
| B. 伴生宿主 + WebRTC/WebSocket 回传 | 桌面小程序（JUCE/Carla/AudioGridder server）加载 Kontakt，渲染每轨/总线，PCM 流回浏览器 | 本地 20–50ms；远程再加网络 | **中**：需统一时钟、缓冲、断线重连；多人要经服务器转发 | 高 | 技术上可行，工程量最大 |
| C. 网络插件宿主（AudioGridder / Vienna Ensemble Pro） | 把 Kontakt 放在另一台机器，DAW 侧用插件访问 | LAN 10–30ms | **差**：面向 DAW，不是浏览器；仍需 B 的胶水层 | 中高 | 适合已有 DAW 的团队，不适合作为产品功能 |
| D. 离线渲染 | 导出 MIDI → 在 DAW/Kontakt 里 bounce → 上传音频 | 无实时延迟 | **好**：结果确定，可版本化 | 低 | 不是即兴演奏，但可作为「导出高质量音色」功能 |

补充：
- AudioGridder 是 MIT、开源的网络插件宿主，支持 VST2/VST3/AU，服务端 macOS/Windows；但它的客户端是 DAW 插件，**不是浏览器组件**。
- 浏览器抓取本机其他程序的声音只能靠 `getDisplayMedia` 的系统/标签页音频，延迟高、只能本地、无法按轨混音，不能作为协作方案。
- Kontakt 的宿主自动化参数数量有限，且不同音色库映射不同；传感器控制「音量/声像」建议放在我们自己的混音器上，而不是 Kontakt 内部参数。

### 3.3 授权与部署风险（必须提前确认）

1. **EULA**：Native Instruments 的授权是否允许在服务器/云端常驻、是否允许把渲染结果实时分发给多位用户，需要法务/官方确认；不要默认可用。
2. **激活**：Kontakt 依赖 Native Access / 授权机制，演示机需提前装好并离线可用。
3. **音色库**：很多库需要完整版 Kontakt，且禁止再分发样本。
4. **平台**：Kontakt 仅 macOS/Windows，无 Linux；服务器选型受限。
5. **稳定性**：原生宿主崩溃会拖垮整个协作房间；必须进程隔离与自动重启。

### 3.4 建议的工程边界

在 E 中预留统一接口，避免以后为 Kontakt 改遍全项目：

```ts
interface InstrumentAdapter {
  noteOn(trackId: string, pitch: number, velocity: number, when: number): void;
  noteOff(trackId: string, pitch: number, when: number): void;
  allNotesOff(): void;
  setParam(trackId: string, name: string, value: number): void;
  readonly kind: "synth" | "sampler" | "native-bridge";
}
```

- 第一版实现 `synth` 与 `sampler`；
- `native-bridge` 只留接口与文档，M5 有余力再做；
- 若课程要求必须出现 Kontakt：把它定位为「外置音源演示」，用方式 B 做单机原型，明确写出延迟与授权限制，不作为多人默认路径。

## 4. 推荐路线（8 周框架内）

| 阶段 | 时间 | B | E | 决策门 |
| --- | --- | --- | --- | --- |
| P0 | 第 1 周前半 | 类型、tick 换算、校验、快照结构 | — | `shared/` 合入，C/D/F 可开工 |
| P1 | 第 1 周后半 | 协议类型、单测、与 F 对齐 | 技术选型：Tone.js + smplr/spessasynth | 确定采样器；E 脚手架 |
| P2 | 第 2 周 | 维护契约 | 合成器 + `previewNote` + 引擎空壳 | C/D 能试听；延迟可测 |
| P3 | 第 3 周 | 快照/校验完善 | lookahead 调度、多轨混音、位置回调 | 指针跟音频走 |
| P4 | 第 4 周 | 性能与边界 | 采样音色、参数平滑、离线渲染 | 8 轨稳定播放 |
| P5 | 第 5 周+ | 支持 F 的快照联调 | 与 G 联调实时混音 | 传感器控制无阶跃 |
| 可选 | 第 6–7 周 | — | Kontakt/原生桥接 spike（3 天，限范围） | 通过则做演示，不通过则放弃 |

### 4.1 三个 3 天 Spike（按优先级）

1. **采样器 spike**：用 `smplr` 加载一个 SFZ 钢琴，验证加载时间、内存、复音、移动端表现；同时用 `spessasynth` 加载 GM SoundFont 对比。
2. **调度精度 spike**：120BPM、16 分音符连续 60 秒，统计时间偏差与丢音；对比「纯 Web Audio 调度」与「Tone.js Transport」。
3. **Kontakt 桥接 spike（可选）**：AudioGridder server + 一个最小 WebSocket PCM 客户端，测本地/局域网延迟与 10 分钟稳定性；只回答「能不能」，不承诺产品化。

## 5. 许可证注意事项

| 许可证 | 项目 | 对本项目的影响 |
| --- | --- | --- |
| MIT / BSD / Apache-2.0 | Tone.js、smplr、spessasynth、DAWproject、Yjs、AudioGridder、node-web-audio-api | 可依赖/修改，保留版权声明 |
| AGPL-3.0 | openDAW、GridSound | **复制代码会传染**；仅阅读参考，或整个项目接受 AGPL |
| GPL/LGPL | LMMS、Zrythm、FluidSynth | 原生参考；链接/分发需遵守对应条款 |
| 商业 | Kontakt、Vienna Ensemble Pro | 按 EULA，禁止默认假设可服务器化/再分发 |

音色/采样库要单独核对：优先 CC0（如 VSCO 2 Community Edition）、CC-BY（保留署名），避免来源不明的采样包。

## 6. 待确认问题（给团队/老师）

1. 「外接音源」是课程硬性要求，还是加分项？如果是硬性，验收标准是「能出声」还是「多人实时听到」？
2. 演示环境是否允许一台常开的 macOS/Windows 机器作为原生宿主？
3. 是否接受内置合成器音色作为主演示，Kontakt 仅作对比展示？
4. 作品是否需要导出 `.wav`/`.mid`/`.dawproject`？这会影响 B 的序列化设计。
5. 目标浏览器与设备（iOS Safari 的音频/传感器限制最多，需最早验证）。

## 7. 参考链接

- openDAW：https://github.com/andremichelle/openDAW
- GridSound：https://github.com/gridsound/daw
- Tone.js：https://github.com/Tonejs/Tone.js
- Tonal：https://github.com/tonaljs/tonal
- DAWproject：https://github.com/bitwig/dawproject
- spessasynth：https://github.com/spessasus/spessasynth
- smplr：https://github.com/danigb/smplr
- sfizz：https://github.com/sfztools/sfizz
- Web Audio Modules：https://github.com/WebAudioModules
- WebCLAP：https://github.com/free-audio/web-clap
- AudioGridder：https://github.com/apohl79/audiogridder
- node-web-audio-api：https://github.com/ircam-ismm/node-web-audio-api
- Yjs：https://github.com/yjs/yjs
- Kontakt 文档：https://docs.native-instruments.com/online-guides/kontakt-manual/
