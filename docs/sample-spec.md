# 采样交付规格（给音源提供方）

> 目标：让 E 组能把你的采样直接接入网页采样器，并能在实时播放和离线渲染中都得到一致结果。
> 当前实现：`smplr`（MIT）作为采样器，内置钢琴/鼓组仅用于演示；用户采样通过 registry/manifest 接入。

## 0. 一句话版本

**首选：48kHz / 24-bit WAV，分音高、分力度录制，附 SFZ 或我们提供的 JSON 映射。**
**次选：一个 `.sf2/.sf3` 文件。**
**不要直接给 Kontakt `.nki/.nkx`——浏览器不能读。**

## 1. 支持等级

| 等级 | 你提供的格式 | 我们的处理 | 预计工期 |
| --- | --- | --- | --- |
| A | `.sf2` / `.sf3` | SF2 已支持（`smplr` 的 `Soundfont2`）；SF3 后续接 spessasynth | 3～5 天 |
| A | 鼓组 / one-shot WAV + 名称清单 | 直接注册到采样器 | 2～4 天 |
| B | 多采样 WAV + SFZ | 转换/子集解析后接入 | 1.5～3 周 |
| B | 多采样 WAV + 我们的 JSON manifest | 直接接入 | 1～2 周 |
| C | 原始 WAV，无映射、无根音 | 需要我们先做映射 | 取决于素材 |
| ❌ | Kontakt `.nki/.nkx` | 不能直接读；需导出 WAV 或离线 bounce | — |
| ❌ | Arturia `.arta` / 其 SFZ | 私有编码，无公开解码器；SFZ 只引用 `.arta` | — |

> 说明：`C:\ProgramData\Arturia\Samples` 下的 SFZ 不是通用采样库。以 Augmented STRINGS 为例，SFZ 里的 9000 多条 `sample=` 全部指向 `.arta`，文件头为 `PLC2`，`ffmpeg` 无法识别；目录里的少量 WAV 是 IR、wavetable 或单音素材，不是完整音源。且 Arturia 的授权只覆盖「用其音色制作音乐」，不覆盖把采样提取到另一个乐器/应用中再分发。详见下方第 8 节。

## 2. 音频文件规格

| 项目 | 要求 | 说明 |
| --- | --- | --- |
| 容器/编码 | **WAV (PCM)** 优先；FLAC 可选 | 不要 MP3/AAC 做多采样，会有编码延迟和音质损失 |
| 采样率 | **48kHz 首选**，44.1kHz 可接受 | 一个乐器内必须统一 |
| 位深 | **24-bit 首选**，16-bit 可接受 | 不要削波；不要过度压缩 |
| 声道 | 单声道或立体声 | 同一乐器保持一致；钢琴/弦乐建议立体声，贝斯/单音乐器可单声道 |
| 峰值 | **-6 ~ -3 dBFS** | 不要归一化到 0dBFS；各力度层增益要一致 |
| 裁剪 | 去掉开头多余静音（保留起音） | 不要裁掉 release 尾音 |
| 循环 | 长音必须提供循环点 | 循环点尽量在零交叉；循环区外保留自然衰减 |
| 调音 | A4 = 440Hz | 不要做非自然移调；标注根音 |
| 效果 | **干声** | 不要烘焙混响/延迟/EQ；需要空间感可另给 room/mic 层 |

### 命名建议

```
instrument/articulation/note_velocity_rr.wav
```

例如：

```
piano/sustain/C4_v1_rr1.wav
piano/sustain/C4_v2_rr1.wav
piano/release/C4_rel.wav
bass/pizz/A2_v1_rr1.wav
```

文件名里带 MIDI 音符号也可以，例如 `piano_sustain_60_v1_rr1.wav`，但必须在映射里写清楚。

## 3. 映射规格（推荐 JSON）

如果不想写 SFZ，可以按下面格式给。我们会在采样器 registry 里注册。

```json
{
  "schemaVersion": 1,
  "id": "user-piano",
  "name": "User Grand Piano",
  "kind": "multisample",
  "sampleRate": 48000,
  "license": "CC0-1.0",
  "source": "recorded by ...",
  "groups": [
    {
      "name": "sustain",
      "regions": [
        {
          "sample": "samples/piano/sustain/C4_v1_rr1.wav",
          "rootKey": 60,
          "keyRange": [58, 62],
          "velocityRange": [1, 63],
          "loop": { "start": 12345, "end": 67890, "crossfade": 128 },
          "releaseSample": "samples/piano/release/C4_rel.wav",
          "roundRobin": { "index": 1, "count": 2 },
          "gainDb": -1.5,
          "pan": 0
        }
      ]
    }
  ]
}
```

字段说明：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `sample` | 是 | 相对压缩包根目录的路径 |
| `rootKey` | 是 | 该采样原始音高（MIDI 0-127） |
| `keyRange` | 是 | 该区域覆盖的键位 `[low, high]` |
| `velocityRange` | 是 | 力度范围 `[1, 127]` |
| `loop` | 长音必填 | 循环起点/终点（采样帧），可带 crossfade |
| `releaseSample` | 否 | 松键释放采样 |
| `roundRobin` | 否 | 同一音高/力度的多个替代采样 |
| `gainDb` | 否 | 该区域增益补偿 |
| `pan` | 否 | 该区域声相 |

> 如果提供 SFZ，我们优先读 SFZ 的 `sample`、`lokey/hikey`、`pitch_keycenter`、`lovel/hivel`、`loop_start/loop_end`、`seq_length/seq_position` 等子集；完整 SFZ 需要更多工期。

## 4. 最小可行交付（MVP）

如果只是先验证效果，给这些就够：

| 内容 | 规格 |
| --- | --- |
| 乐器数 | 1 个 |
| 音高 | 每 3～4 个半音一个采样（如 C3、D#3、F#3、A3、C4…） |
| 力度层 | 1～2 层 |
| 长音 | 每音 2～4 秒，带循环点 |
| 文件数 | 约 20～40 个 |
| 总大小 | ≤ 50MB |
| 映射 | JSON 或 SFZ 均可 |

### 更完整的钢琴/弦乐

- 每 1～3 个半音一个采样；
- 4～8 个力度层；
- 每个音 4～8 秒，带循环；
- release 采样；
- 2 个 round-robin；
- 总大小 100～500MB（移动端需按需加载）。

### 鼓组

- 每个鼓一件 one-shot：kick / snare / clap / closed hat / open hat / tom / crash / ride；
- 48kHz / 24-bit，单声道即可；
- 每件 1～4 个 round-robin；
- 不循环，保留自然尾音；
- 总大小 ≤ 20MB。

## 5. 打包与授权

- 压缩包内保持相对路径，附 `README.txt` 说明乐器、麦克风、处理链、根音规则。
- 附 `LICENSE.txt` 或来源链接；公开仓库只能放 **CC0 / CC-BY / 明确授权** 的素材。
- 不要提交到 Git；给我们下载链接或放外部对象存储，我们通过 manifest 引用。
- 如果是商业音源，请确认允许在网页应用中加载、缓存、公开演示；否则只能本地演示。

## 6. 验收标准

我们接入后会检查：

1. 首音延迟和总加载时间可接受；
2. A4 音高准确，跨键位无明显音色断层；
3. 力度层切换无爆音/突兀；
4. 循环点无 click；
5. 复音 32 时无丢音/爆音；
6. 离线渲染与实时播放结果一致；
7. 移动端内存不崩（按需加载后）。

## 7. 当前演示说明

`client/` 现在的自测页使用本地 CC0 音源（FreePats SF2）：

- `piano`：Upright Piano KW，9.0MB，2 力度层；
- `strings-cc0`：Synth Strings #1，5.6MB；
- `drums-cc0`：Synthesizer Percussion，1.6MB，21 个采样。

三个音源都在 `client/public/samples/` 下，不依赖外部网络；首次播放只需解析本地文件。

这些音源只用于验证链路；正式音源换成你提供的素材后，加载时间和音质以实际为准。

## 8. 关于 Arturia 的 SFZ / 采样目录

结论：**不能作为本项目的内置音源直接使用**，技术上和法律上都不合适。

技术原因：

- `C:\ProgramData\Arturia\Samples` 下共有 212 个 `.sfz`（另有 `.sfzh` 配置），但实际引用采样的 9036 条记录**全部指向 `.arta`**；
- `.arta` 是 Arturia 私有编码（文件头 `PLC2`），`ffmpeg` / `ffprobe` 无法识别，目前没有公开解码器；
- 目录里的 WAV 只有 35 个（Augmented STRINGS），主要是 IR、wavetable 和少量单音素材，不是完整的多采样音源；
- Pigments、CMI V 等其他产品使用 `.arta`、`.eiiwav` 等私有格式，同样不能直接读。

授权原因：

- Arturia 的公开说明允许用其音色制作音乐作品，但**不包含**把采样提取、转换、再分发到另一个乐器或应用中；
- 公开仓库、网页演示、课程交付都不适合携带这些采样；
- 逆向 `.arta` 或批量转 WAV 既没有现成工具，也有授权风险，不建议做。

如果只是想在演示里听到 Arturia 音色，合法路径是：

1. 在 DAW 里用 Arturia 插件录制/ bounce 一段音频，作为**音乐作品**使用，而不是把采样装进我们的音源库；
2. 如果必须实时演奏，走原生插件桥接（AudioGridder / DAW 宿主），但那是本机宿主，不是浏览器内置音源；
3. 内置音源改用开放采样库（VCSL、Sonatina、SplendidGrandPiano、GeneralUser GS 等）或你拥有授权的采样。

### 建议替代

| 需求 | 可用方案 |
| --- | --- |
| 钢琴 | `smplr` 的 Splendid Grand Piano（PD），或 Salamander（CC BY） |
| 弦乐/管弦 | VCSL、VSCO 2 CE（CC0） |
| 鼓组 | VCSL、Freesound CC0、FreePats |
| GM 音色 | FreePats、GeneralUser GS、FluidR3_GM（核对授权） |
| 电子音色 | 现有合成器 + 后续波表/FM |

具体来源、授权差异和下载前检查清单见 [`sample-sources.md`](sample-sources.md)。

如果你能提供**自己录制**或**明确授权**的 WAV/SFZ/SF2，我们按前面的规格接入。
