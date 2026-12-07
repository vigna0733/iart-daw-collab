# 内置音源与合成路线可行性评估

> 日期：2026-12-07。范围：E 组「音色接入 + 渲染」。
> 结论先行：**纯采样和合成都可行，但上限、工期和授权风险完全不同**。推荐「采样为主、合成为辅」的混合路线，不建议把 VCV Rack 直接嵌进产品。

## 0. 结论摘要

| 问题 | 结论 |
| --- | --- |
| 提供采样/音源包能实现内置音源吗？ | **能**，但取决于格式。WAV/FLAC + 映射、SF2/SF3 可以直接做；Kontakt `.nki` 不能直接解析 |
| 能离线渲染吗？ | **能**。`OfflineAudioContext` 对采样和合成同样有效；渲染前必须等采样加载完成 |
| 简单正弦太单调怎么办？ | 先加「多振荡器 + 滤波包络 + 合唱/延迟/混响 + 预设」，一周内音色会明显变好；再考虑波表/FM |
| 学开源合成器代码可行吗？ | **可行**，但 GPL/AGPL 代码只能「读思路」，不能直接复制进闭源/非 GPL 项目 |
| VCV Rack 能直接用吗？ | **不建议嵌入**。Rack 是 GPL、原生、重 UI；Cardinal 的浏览器版是实验性单线程 wasm。适合学 DSP，不适合当产品引擎 |
| 最快提升演示效果的方案 | **SF2（spessasynth）+ 采样乐器（smplr）+ 现有合成器加效果**，约 1 周 |

> 落地进度（2026-12-07）：`smplr` 已接入；演示工程使用 Public Domain 钢琴 + FreePats CC0 打击乐 SF2，离线渲染已通过。下一步接用户采样 manifest 与 SF3。对外交付规格见 [`sample-spec.md`](sample-spec.md)。

## 1. 先分清「音源包」的格式

| 格式 | 内容 | 浏览器直接可用性 | 建议 |
| --- | --- | --- | --- |
| WAV / AIFF / FLAC 单采样 | 一段音频 | 高：`decodeAudioData` 可解码（FLAC 视浏览器） | 鼓组、one-shot、简单映射直接做 |
| 多采样 + SFZ | WAV/FLAC + 区域/力度/循环映射 | 中：需要 SFZ 解析器或转换 | **推荐的开放音源格式** |
| SoundFont `.sf2/.sf3` | 采样 + 预设 + GM 映射 | 高：`spessasynth` / `smplr` 可读 | **最快接入真实乐器** |
| Kontakt `.nki/.nkx` | 闭源音源库 | **不可直接读**；需要 Kontakt 宿主或离线 bounce | 不作为浏览器内置音源 |
| Decent Sampler `.dspreset` | XML + WAV | 中：格式可读，但需自己实现子集 | 可作为二期适配 |
| 自定义 JSON manifest | 我们定义的区域映射 | 高：完全可控 | 内部资产首选，便于校验 |

> 如果对方提供的是 Kontakt 音源包，实际可行的只有三条路：导出 WAV + 映射、离线渲染成音频、或走原生桥接（见 `docs/be-research.md` 第 3 节）。浏览器不能直接加载 `.nki`。

## 2. 方向 A：纯采样 / 音源包

### 2.1 播放链路

```
资产（WAV/SFZ/SF2）
  → 解码（decodeAudioData / SoundFont 解析）
  → 区域匹配（key / velocity / round-robin / release）
  → 采样器（AudioBufferSourceNode 或 AudioWorklet）
  → 每轨音量/声相 → 主输出
  → 实时播放 或 OfflineAudioContext 离线渲染
```

关键点：

- **映射比采样本身更重要**：根音、键位范围、力度层、循环点、释放段、round-robin、keyswitch。
- **循环点**：`decodeAudioData` 通常不保留 WAV 的 `smpl` chunk；循环信息应放在 SFZ/manifest 里，或自己解析 WAV chunk。
- **内存**：解码成 Float32 后是 `采样数 × 声道 × 4` 字节。10 分钟立体声 48kHz 约 230MB；移动端必须按需加载。
- **离线渲染**：先把用到的采样解码好，再在 `OfflineAudioContext` 里排程；不能边渲染边网络加载。

### 2.2 可复用项目

| 项目 | 许可证 | 能力 | 判断 |
| --- | --- | --- | --- |
| [spessasynth](https://github.com/spessasus/spessasynth) | Apache-2.0 | SF2/SF3/DLS，AudioWorklet/Worker，离线导出，大 SoundFont | **首选 SF2 方案**；GM 音色开箱即用 |
| [smplr](https://github.com/danigb/smplr) | MIT | 采样器、SoundFont、鼓机、自定义 preset、区域/力度/round-robin、离线渲染 | **首选通用采样方案**；API 友好 |
| [sfizz](https://github.com/sfztools/sfizz) | BSD-2-Clause | 完整 SFZ 引擎（原生） | 引擎成熟，但需要自己 wasm 化 |
| [sfizz-webaudio](https://github.com/sfztools/sfizz-webaudio) | MIT | sfizz 的 WebAudio 原型 | **仅原型**：只支持 generators + 内嵌采样，全部载入内存，2024 年后未更新 |
| [soundfont2](https://github.com/danigb/soundfont2) | MIT | JS 解析 SF2 | 与 smplr 的 `Soundfont2` 配合 |
| [Tone.js](https://github.com/Tonejs/Tone.js) | MIT | 效果器、采样播放、调度 | 可补效果链，但不解决映射 |

### 2.3 可行度评分

评分维度：实现难度、音质上限、工期、移动端风险、授权风险（5 分最好）。

| 方案 | 可行度 | 工期 | 音质上限 | 主要风险 |
| --- | --- | --- | --- | --- |
| SF2 + spessasynth | **5/5** | 3～5 天 | 4/5 | SoundFont 体积、GM 表情有限 |
| 鼓组/one-shot + smplr | **5/5** | 2～4 天 | 取决于采样 | 采样授权、循环/释放 |
| 多采样 + smplr 自定义 preset | **4/5** | 1.5～3 周 | 5/5 | 需要映射转换、内存管理 |
| SFZ + sfizz-webaudio | **2.5/5** | 2～4 周 | 5/5 | 原型限制、全量内存、构建维护 |
| Kontakt `.nki` 直接读 | **1/5** | — | — | 闭源格式，浏览器不可行 |
| Kontakt 离线 bounce | **3/5** | 1 周 | 5/5 | 不是实时演奏，资产制作成本高 |

**结论**：如果目标是「让演示立刻像真乐器」，先做 **SF2 + spessasynth**；如果要接自己的采样包，做 **smplr 自定义 preset + SFZ→preset 转换器**。sfizz wasm 只在有充足时间时做 spike，不作为主线。

### 2.4 采样路线的坑

1. **授权**：公开仓库不能随便提交商业采样库；每个库要有 LICENSE/来源说明。优先 CC0（如 VCSL）、CC-BY（保留署名）。
2. **体积**：不要进 Git；用对象存储/CDN + manifest，或 Git LFS。
3. **移动端内存**：iOS Safari 对内存和解码数量更敏感；按 `notesToLoad` 只加载当前工程用到的音高/力度。
4. **首音延迟**：采样加载是异步的；播放前要 `await ready`，UI 需要加载进度。
5. **循环与释放**：长音（弦乐、pad）没有循环会很快断；鼓/钢琴需要 release 样本才自然。
6. **采样率**：浏览器会重采样；离线渲染统一采样率，避免不同设备音高/长度偏差。

## 3. 方向 B：合成

### 3.1 三个层级

| 层级 | 做法 | 工期 | 音质 | 风险 |
| --- | --- | --- | --- | --- |
| B1 现有合成器增强 | 双振荡器 + 失谐 + 子振荡 + 噪声 + 滤波包络 + 滑音 + 合唱/延迟/混响 + 预设 | **3～5 天** | 3.5/5 | 低 |
| B2 自研 AudioWorklet 引擎 | 波表/超锯齿、FM/PM、调制矩阵、复音/声部管理、参数自动化 | **2～4 周** | 4.5/5 | 中 |
| B3 接入现成 WebCLAP 合成器 | OB-Xf、Surge XT、Odin 2、Helm、Six Sines 等 | **1～2 周**（若宿主可用） | 5/5 | 高：授权、体积、CPU、宿主 |
| B4 直接嵌 VCV Rack/Cardinal | 模块化引擎 + 模块库 | 不适合 8 周项目 | 5/5 | 极高 |

### 3.2 可以学习的开源合成器

> 许可证决定「能不能抄」。GPL/AGPL 代码复制进本项目会让整个项目被传染；只读代码、重写算法通常没问题（具体法律问题请团队确认）。

| 项目 | 许可证 | 可学什么 | 建议 |
| --- | --- | --- | --- |
| [Tone.js](https://github.com/Tonejs/Tone.js) | MIT | PolySynth、FM/AM、效果器、调度 | **可直接依赖**，快速补效果与音色 |
| [Helm](https://github.com/mtytel/helm) | GPL-3.0 | 结构清晰的减法合成器：振荡器、滤波、包络、调制矩阵 | 读架构；已归档（2022），不适合长期依赖 |
| [Vital](https://github.com/mtytel/vital) | GPL-3.0 | 波表、spectral warping、调制系统 | 读波表/调制设计；工程巨大，不适合直接移植 |
| [Surge XT](https://github.com/surge-synthesizer/surge) | GPL-3.0 | 混合合成、滤波器、效果、调制 | 读 DSP；已有 WebCLAP 移植 |
| [OB-Xf](https://github.com/surge-synthesizer/OB-Xf) | GPL-3.0 | 虚拟模拟、复音、滤波器 | 有 WebCLAP 版本，可体验 |
| [Six Sines](https://github.com/baconpaul/six-sines) | MIT（构建为 GPL） | 6 算子相位调制、轻量 | 最适合学习/移植的小型合成器之一 |
| [VCV Rack](https://github.com/VCVRack/Rack) | GPL-3.0 家族 | 模块化 DSP、VCO/VCF/ADSR 的简洁实现 | **学模块写法**，不要嵌 Rack |
| [Cardinal](https://github.com/DISTRHO/Cardinal) | GPL-3.0+ | Rack 的插件化/浏览器化 | 证明 wasm 可行，但实验性、单线程、体积大 |

### 3.3 WebCLAP 是捷径，但有三个前提

2026 年 10 月起，openDAW 生态已把 **OB-Xf、Surge XT、Odin 2、Helm、Six Sines、RipplerX** 等开源合成器编译成 WebCLAP（CLAP → wasm），在浏览器内运行。这比自研合成器快得多，但：

1. **授权**：JUCE 构建的 bundle 是 **AGPL-3.0**；OB-Xf/Surge/Odin2 是 GPL-3.0；Six Sines 是 MIT 但构建产物为 GPL。若本仓库/产品不能接受 GPL/AGPL，就不能直接分发。
2. **宿主**：`wclap-host-js` / `browser-test-host` 目前**没有明确 LICENSE 文件**；openDAW SDK 是 AGPL。自己写完整 WebCLAP 宿主成本不低。
3. **工程**：Surge XT 等 bundle 体积、CPU、iOS 内存都偏重；插件 UI 是 JUCE canvas，和我们的 DAW 界面融合需要额外工作。

**建议**：把 WebCLAP 当作「可选音色包/演示增强」，先做 3 天 spike：能否加载一个 `.wclap`、在 AudioWorklet 出声、离线渲染、CPU/内存可接受。不要把它放进核心路径。

### 3.4 VCV Rack 到底能不能用？

- **直接嵌入：不建议。** Rack 是原生应用，依赖 OpenGL、原生音频/MIDI 后端和大量 GPL 模块；浏览器版 Cardinal 是实验性 wasm 构建，单线程、无 AudioWorklet、32 位 wasm 兼容问题，不适合实时协作 DAW。
- **学习：非常合适。** Rack 的模块 API 很简洁（`process()` 处理块），Fundamental 的 VCO/VCF/ADSR/LFO 是很好的 DSP 教材。可以把算法重写成 AudioWorklet。
- **模块许可证**：Rack 核心 GPL，第三方模块各自不同；复制模块代码前必须逐个确认。

## 4. 推荐架构：采样 + 合成混合

```
Track.instrument = { kind: "synth" | "sampler" | "soundfont", preset }
        │
InstrumentFactory.create(ctx, ref)
        ├── SynthInstrument   （现有 PolySynth，增强版）
        ├── SamplerInstrument （smplr / 自研，WAV/SFZ）
        └── SoundFontInstrument（spessasynth，SF2）
```

实现要点：

- `InstrumentAdapter` 增加 `ready: Promise<void>`（或 `prepare(): Promise<void>`）；`play()` 和 `renderSnapshot()` 先等待所有乐器就绪。
- 采样器输出接到现有 `TrackChannel`（Gain → Pan → master），传感器混音逻辑不变。
- 离线渲染使用同一个 `InstrumentFactory`，只是把 `AudioContext` 换成 `OfflineAudioContext`；采样必须提前解码。
- 资产清单独立于工程 JSON：`assets.json` 记录采样 URL、hash、许可证、映射；工程只存 preset id。
- 预设系统：每个音色有 `id/label/kind/params`；UI 只选 id，避免把采样路径写进工程。

### 4.1 音色质量的最低成本清单

如果暂时不做采样，只改合成器，也能明显脱离「正弦波」：

1. 双振荡器（saw/square）+ 7 音分失谐 + 低八度 sub；
2. 滤波包络（cutoff 随包络变化）+ 少量共振；
3. 力度→亮度/音量映射；
4. 合唱、立体声延迟、算法混响（可先用 Tone.js 的效果器）；
5. 6～10 个设计过的预设（bass/lead/pad/pluck/keys），而不是参数裸露；
6. 轻微声部 detune/round-robin，避免机械感。

这组改动的听感提升通常大于「换一个更复杂的合成算法」。

## 5. 8 周内的建议排期（BE 视角）

| 周 | 采样线 | 合成线 |
| --- | --- | --- |
| 1 | 定资产格式；接 spessasynth 播 SF2 | 现有 synth 加双振荡器/滤波包络/效果 |
| 2 | 接 smplr 鼓组/钢琴；加载进度 | 预设系统 + 力度映射 |
| 3 | SFZ/manifest → smplr preset 转换器 | 离线渲染适配 InstrumentFactory |
| 4 | 按需加载、内存/移动端测试 | 波表或 FM spike（二选一） |
| 5+ | 与 F 的快照/播放联调 | 与 G 的实时混音联调 |

## 6. 需要提供方能给什么

最理想：

- WAV/FLAC（44.1/48kHz，尽量无裁剪）
- 每个音的根音、键位范围、力度层、循环点、release 段
- 明确的许可证/来源
- 总大小、是否允许公开分发

可接受：

- `.sf2/.sf3`（最简单）
- `.sfz` + 采样目录（需要转换/子集支持）
- 鼓组 one-shot + 名称映射

不可直接使用：

- Kontakt `.nki/.nkx`（需转换或 bounce）
- 只带插件、不导出采样的音源包

## 7. 最终建议

1. **短期（1 周）**：`spessasynth` 接 SF2 + `smplr` 接鼓组/钢琴 + 现有合成器加效果/预设。演示效果提升最大、风险最低。
2. **中期（2～3 周）**：实现 `SamplerInstrument` 和 SFZ/manifest 转换；把离线渲染统一到 `InstrumentFactory`。
3. **可选**：WebCLAP spike（3 天），仅在团队接受 GPL/AGPL 且宿主可行时采用。
4. **不做**：直接把 VCV Rack/Cardinal 嵌入产品；把 Kontakt 当浏览器内置音源。

## 8. 参考

- spessasynth：https://github.com/spessasus/spessasynth
- smplr：https://github.com/danigb/smplr
- sfizz：https://github.com/sfztools/sfizz
- sfizz-webaudio：https://github.com/sfztools/sfizz-webaudio
- WebCLAP：https://github.com/free-audio/web-clap
- open-webclap 移植：https://github.com/andremichelle/open-webclap
- Tone.js：https://github.com/Tonejs/Tone.js
- Helm：https://github.com/mtytel/helm
- Vital：https://github.com/mtytel/vital
- Surge XT：https://github.com/surge-synthesizer/surge
- Six Sines：https://github.com/baconpaul/six-sines
- VCV Rack：https://github.com/VCVRack/Rack
- Cardinal：https://github.com/DISTRHO/Cardinal
