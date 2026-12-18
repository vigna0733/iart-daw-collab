# Third-Party Notices

本项目**代码**以 [MIT](./LICENSE) 许可发布；下列第三方音源、库和参考项目各有各的许可，发布或再分发时请保留对应许可证与来源说明。

## 本项目代码

- 授权：**MIT**（全文见根目录 [LICENSE](./LICENSE)）
- 合成音色配方（`client/src/audio/kit.ts`）参考了公开页面 [Draw a song](https://prakashcollective.com/draw-a-song/) 的可听行为重新实现，**未复制其页面代码或资源**；详见下方「参考与致谢」。

## 音源

### FreePats — Upright Piano KW

- 文件：`client/public/samples/freepats-upright-piano/UprightPianoKW-small-20190703.sf2`
- 来源：https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html
- 授权：**CC0 1.0 Universal（公共领域）**
- 许可证全文：`client/public/samples/freepats-upright-piano/cc0.txt`
- 说明：Kawai 立式钢琴，2 力度层。

### FreePats — Synth Strings #1

- 文件：`client/public/samples/freepats-synth-strings/SynthStrings1-20200528.sf2`
- 来源：https://freepats.zenvoid.org/Synthesizer/synth-strings.html
- 授权：**CC0 1.0 Universal（公共领域）**
- 许可证全文：`client/public/samples/freepats-synth-strings/LICENSE.txt`
- 说明：General MIDI #51，ZynAddSubFX / Yoshimi 制作。

### FreePats — Synthesizer Percussion

- 文件：`client/public/samples/freepats-percussion/SynthesizerPercussion-20220718.sf2`
- 来源：https://freepats.zenvoid.org/Percussion/electric-percussion.html
- 授权：**CC0 1.0 Universal（公共领域）**
- 许可证全文：`client/public/samples/freepats-percussion/LICENSE`
- 说明：由 Roberto 使用 Yoshimi / Geonkick 制作，FreePats 项目发布。

## 库

| 库 | 授权 | 用途 |
| --- | --- | --- |
| [React / React DOM](https://react.dev/) | MIT | UI 框架 |
| [lucide-react](https://lucide.dev/) | ISC | 图标 |
| [smplr](https://github.com/danigb/smplr) | MIT | 采样器、SoundFont2 读取、离线渲染 |
| [soundfont2](https://github.com/Mrtenz/soundfont2) | MIT | SF2 解析 |
| [ws](https://github.com/websockets/ws) | MIT | 协作房间 WebSocket 服务端 |
| [Vite](https://vite.dev/) | MIT | 构建工具 |
| [Vitest](https://vitest.dev/) | MIT | 测试 |
| [TypeScript](https://www.typescriptlang.org/) | Apache-2.0 | 类型检查与编译 |

## 参考与致谢

- **[Draw a song](https://prakashcollective.com/draw-a-song/)（Prakash Collective）**：我们参考了它「画线即写音符」的交互与公开可听的合成音色（12 种配方 + 合成鼓组），在 `client/src/audio/kit.ts` 中用 Web Audio 接口重新实现；没有复制该站的脚本、样式或音频资源。
- **[modal-16](https://github.com/madmonk13/modal-16)（Jeff Ulicny，MIT）**：v2.18 的「Modal 16 音色」（颤音琴、FM 电钢琴/沃利策/卡林巴、AM 风格钟铃/磁带长笛、暖垫、电贝斯）、主控链（低通、轻饱和、房间混响、磁带抖动、压缩器、增益）与和声/听感设计（模式内和弦、八度音区分离、力度范围、稀疏图案）参考了它的公开实现；v3.0 的实时音序器（16 步 × 8 轨布局、全部 25 种音色与 5 种合成鼓、逐轨效果与鼓总线、pattern/harmonic drift、随机与和弦/音符选择交互、本地顿音与 lo-fi/wobble/vinyl 主控效果）也参考了它的公开实现。我们在 Web Audio 中重新实现为自写代码（`client/src/audio/kit.ts`、`client/src/audio/master.ts`、`client/src/audio/jam-voices.ts`、`client/src/audio/jam.ts`、`shared/src/sequencer.ts`、`client/src/features/drawboard/harmony.ts` 等），并保留其版权与许可声明如下：

  ```
  MIT License

  Copyright (c) 2026 Jeff Ulicny

  Permission is hereby granted, free of charge, to any person obtaining a copy
  of this software and associated documentation files (the "Software"), to deal
  in the Software without restriction, including without limitation the rights
  to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
  copies of the Software, and to permit persons to whom the Software is
  furnished to do so, subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
  SOFTWARE.
  ```
- 模型/引擎选型调研与许可证注意事项见 [docs/be-research.md](docs/be-research.md)、[docs/instrument-feasibility.md](docs/instrument-feasibility.md) 与 [docs/sample-sources.md](docs/sample-sources.md)。

## 说明

- 本文件不是法律意见；以各项目/音源附带的 LICENSE 原文为准。
- 若引入 GPL/AGPL 代码或未授权采样，会改变整个项目的许可义务；当前仓库没有此类代码（详见 `docs/agent-prompt.md` 红线）。
- 商业音源（Arturia、Native Instruments、Spitfire 等）不在此列，也不能提取采样再分发。
