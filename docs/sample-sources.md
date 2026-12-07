# 可授权采样 / 音源来源清单

> 目标：给「内置音源」找**允许再分发/嵌入应用**的素材，而不是只能用于音乐作品的音色。
> 以下不是法律意见；下载前以原始 LICENSE / 页面说明为准。

## 0. 先分清授权类型

| 授权 | 能否放进我们的音源库 | 义务 | 典型来源 |
| --- | --- | --- | --- |
| **CC0 / Public Domain** | ✅ 可以 | 无（保留来源说明即可） | FreePats、VCSL、VSCO 2 CE、Splendid Grand Piano |
| **CC BY** | ✅ 可以 | 署名（作者/来源/许可证） | Salamander Grand Piano、部分 Freesound |
| **CC BY-SA** | ⚠️ 可以，但有传染性 | 署名 + 衍生作品同许可证 | 部分管弦乐库 |
| **CC Sampling Plus 1.0** | ⚠️ 通常只适合音乐作品 | 不能把原采样库原样再分发 | Sonatina Symphonic Orchestra |
| **Royalty-free（音乐用途）** | ❌ 不适合 | 只能用于音乐作品，不能做采样库 | Splice、Loopmasters、Cymatics |
| **商业 EULA** | ❌ 通常不允许 | 不能提取/再分发采样 | Arturia、Native Instruments、Spitfire 等 |

判断标准不是「能不能免费用」，而是：**是否明确允许修改、再分发、嵌入软件**。

## 1. CC0 / 公共领域（首选）

| 来源 | 内容 | 格式 | 说明 |
| --- | --- | --- | --- |
| [FreePats](https://freepats.zenvoid.org/) | 大量乐器、合成器、鼓、民族乐器 | **SF2 / SFZ** | 绝大多数 CC0；最适合先跑 SF2 路径 |
| [VCSL](https://github.com/sgossner/VCSL) | 钢琴、弦乐、管乐、打击乐、人声等 4GB+ | SFZ + WAV | CC0，smplr 自带音色也来自这里 |
| [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | 管弦乐、独奏、打击乐，约 3GB | SFZ + WAV | CC0，适合做弦乐/铜管 |
| [Splendid Grand Piano](https://github.com/sfzinstruments/SplendidGrandPiano) | Steinway 钢琴，4 力度层，77MB | SFZ + WAV | 采样为 Public Domain；当前演示钢琴 |
| [Freesound](https://freesound.org/)（筛 CC0） | one-shot、环境、鼓、音效 | WAV/FLAC | 适合鼓组和纹理，不是多采样乐器 |
| [SFZ Instruments](https://sfzinstruments.github.io/)（逐项看 license） | 钢琴、管弦、世界乐器 | SFZ | 很多 CC0/PD，也有 CC BY，逐个确认 |
| [Musical Artifacts](https://musical-artifacts.com/)（筛 CC0） | SF2/SFZ 存档 | 混合 | 上传者授权不一，必须看条目 |

### 推荐组合（低成本）

- **钢琴**：Splendid Grand Piano（PD）或 Salamander（CC BY）
- **弦乐/管弦**：VSCO 2 CE + VCSL（CC0）
- **鼓/打击**：VCSL、Freesound CC0、FreePats
- **GM/SF2**：FreePats + FluidR3_GM（MIT）

## 2. CC BY（可用，需署名）

| 来源 | 内容 | 说明 |
| --- | --- | --- |
| [Salamander Grand Piano](https://github.com/sfzinstruments/SalamanderGrandPiano) | Yamaha C5，48kHz/24bit，SFZ | CC BY 3.0；署名 Alexander Holm |
| [Freesound](https://freesound.org/)（CC BY） | one-shot、环境、乐器单音 | 每段音频的署名要求不同 |
| [Pianobook](https://pianobook.co.uk/) | 钢琴、弦乐、实验音色 | 逐包看授权；很多 CC0/CC BY，但条款限制「原样转售」 |
| [University of Iowa MIS](https://theremin.music.uiowa.edu/MIS.html) | 管弦/钢琴/打击单音 | 页面声明可自由用于项目；建议保留来源说明 |

CC BY 的署名建议统一放进 `THIRD_PARTY_NOTICES.md`，格式：

```
Salamander Grand Piano by Alexander Holm — CC BY 3.0
https://github.com/sfzinstruments/SalamanderGrandPiano
```

## 3. 只适合音乐作品，不适合内置音源

这些音源可以拿来**做音乐/录 demo**，但不要把采样打包进我们的应用或公开仓库。

| 来源 | 授权 | 限制 |
| --- | --- | --- |
| [Sonatina Symphonic Orchestra](https://github.com/peastman/sso) | CC Sampling Plus 1.0 | 允许音乐作品，不适合把采样库原样再分发 |
| [Virtual Playing Orchestra](https://virtualplaying.com/virtual-playing-orchestra) | 编译自多个库 | 源库包含 Sampling Plus/CC BY-SA 等，需逐项核对；不作为首选 |
| [Philharmonia Orchestra](https://philharmonia.co.uk/resources/sound-samples) | CC BY-SA 3.0 | 明确禁止「as samples / as a sampler instrument」再分发 |
| Splice / Loopmasters / ADSR / Cymatics | Royalty-free（音乐） | 不能做成采样库再分发 |
| Arturia / Native Instruments / Spitfire / Orchestral Tools 等 | 商业 EULA | 不能提取采样或嵌入其他软件；只能 bounce 音乐 |

## 4. SF2 / SoundFont 的可用选择

| 音源 | 授权 | 说明 |
| --- | --- | --- |
| FreePats 各音色 | CC0 | 首选；体积小、格式直接 |
| [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) | GeneralUser GS License v2.0 | 允许软件集成/修改/再分发；作者对部分采样来源有历史不确定性，保留 LICENSE |
| [FluidR3_GM](https://github.com/pianobooster/fluid-soundfont) | MIT | 常用 GM 库，约 148MB；保留版权声明 |
| [Arachno SoundFont](https://musical-artifacts.com/) | 自定义 | 商用/再分发前必须逐条确认，不建议默认使用 |

## 5. 付费但可嵌入（OEM / 开发者授权）

普通「royalty-free」采样包通常**不允许**你把采样装进软件。要内置，需要向厂商申请：

- **OEM / sample distribution license**；
- 明确允许：修改、再分发、嵌入 Web 应用、商业/非商业演示；
- 明确是否要求署名、是否限制用户数/分发量。

可联系的方向：Spitfire Audio、Soundiron、Orchestral Tools、Impact Soundworks、Heavyocity 等。成本通常远高于课程项目预算，除非学校/项目有预算。

更稳妥的方式是**自己录制或委托录制**：

- 找乐手录单音/短句；
- 签一份书面授权，写清「允许修改、再分发、嵌入软件、商业使用」；
- 保留原始录音和授权文件。

## 6. 给本项目的建议

1. **先做 SF2 路径**：用 FreePats 的 CC0 SF2 验证 `spessasynth`，零授权风险。
2. **钢琴用 Splendid（PD）**，需要更好的钢琴再加 Salamander（CC BY，署名）。
3. **弦乐/管弦用 VSCO 2 CE + VCSL（CC0）**，不要直接把 Sonatina/Philharmonia/VPO 打进应用。
4. **鼓组用 VCSL/Freesound CC0**；TR-808 演示音色只用于开发验证，正式发布前替换或核对。
5. 所有外部素材放 `assets/` 之外，用 manifest 引用；仓库只提交 `THIRD_PARTY_NOTICES.md` 和下载脚本。

## 7. 下载前检查清单

- [ ] LICENSE 明确允许**再分发**和**嵌入软件**，不只是「用于音乐作品」；
- [ ] 允许修改/转换格式；
- [ ] 允许商业/非商业使用；
- [ ] 署名要求已记录；
- [ ] 没有「不得作为 sampler instrument 提供」的限制；
- [ ] 采样来源清晰（尤其是 GM/SoundFont）；
- [ ] 体积、采样率、循环点符合 `docs/sample-spec.md`；
- [ ] 保留原始 LICENSE/README。

## 8. 参考链接

- FreePats：https://freepats.zenvoid.org/
- VCSL：https://github.com/sgossner/VCSL
- VSCO 2 CE：https://github.com/sgossner/VSCO-2-CE
- Splendid Grand Piano：https://github.com/sfzinstruments/SplendidGrandPiano
- Salamander Grand Piano：https://github.com/sfzinstruments/SalamanderGrandPiano
- Sonatina：https://github.com/peastman/sso
- Virtual Playing Orchestra：https://virtualplaying.com/virtual-playing-orchestra
- Philharmonia：https://philharmonia.co.uk/resources/sound-samples
- GeneralUser GS：https://github.com/mrbumpy409/GeneralUser-GS
- FluidR3_GM：https://github.com/pianobooster/fluid-soundfont
- Freesound：https://freesound.org/
- Pianobook：https://pianobook.co.uk/
- SFZ Instruments：https://sfzinstruments.github.io/
- Musical Artifacts：https://musical-artifacts.com/
