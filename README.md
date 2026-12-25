# iart-daw-collab

一个**类同步文档的网页音乐即兴工作站**：多名用户可同时编辑同一首音乐工程，并实时演奏。

> 本地集成版提供 DAW 工作台、Web Audio 音频引擎、WebSocket 房间与音轨编辑面。
>
> **当前要求版本：v2（画谱编辑器）** —— 把每条音轨的钢琴窗编辑面换成「画线即写音符」的画布。
> 规格见 [需求规格 v2](docs/requirements.md)；v1 全部历史版本已冻结留档，见 [历史版本留档](docs/archive/README.md)。

## 目标功能

| 编号 | 模块 | 说明 |
| --- | --- | --- |
| 1 | 主界面 DAW | 时间轴、播放指针、BPM/节拍设定、音轨列表、类 FL Studio 的块式（Pattern/Clip）音符窗 |
| 2 | 音轨编辑（v2：画谱） | 选中音轨后创建片段，在**画布**上绘制旋律/节奏：横向为时间、纵向为音高，画出的线即音符；音符长度必须是「曲速 × 节拍」决定的最小时间单位的整数倍；**每条音轨只能选择一个音色**，来自内置音色库或网页合成器 |
| 3 | 只读共享 | 音轨编辑完成后将状态提交到主界面，其他用户可只读查看块音符窗及内部钢琴窗 |
| 4 | 工程播放 | 按 DAW 方式播放整个工程；播放内容取决于发起播放请求时各音轨**已提交**的状态，未提交的音轨不参与播放 |
| 5 | 传感器混音 | 音轨负责人可标定初始位置，在音轨有效播放时通过设备方位实时改变混音参数（如 X 轴声相、Z 轴音量）；该数据即时同步，而非一次性提交 |

> **v2 变更（2026-12-12）**：第 2 项「音轨编辑」的编辑面由**钢琴窗**改为**画谱板**——
> 在画布上画线即写音符，一条音轨只允许一个音色；而房间协作、草稿/提交、只读共享、
> 播放快照与传感器混音**保持 v1 语义不变**。完整规格（FR / NFR / 验收标准）见
> [需求规格 v2](docs/requirements.md)。
>
> **v2.1 变更（2026-12-13）**：调式升级为**工程级设置**（`Project.key`，传输栏可选主音与调式），
> 画谱板默认把新音符吸附到该调式内，随手画也不会跑调；缺省「自由」时仍是全部半音。
>
> **v2.2 变更（2026-12-13）**：横向改为「每拍 1/2/4 个音」；画布可在音符块与笔迹间切换；
> 鼓轨改为底鼓/军鼓/踩镲三段；编辑面内置试听传输（含草稿）与扫过/点亮反馈；新增随机生成与清空。
>
> **v2.3–v2.10 变更（2026-12-13）**：一笔即一条单声部旋律线（竖直笔迹不再变成和弦）；
> 笔迹升级为数据 `Clip.strokes?`，随草稿/提交同步，只读端看到的是作者真实的笔画，和弦显示为并行线段；
> 拖拽中显示实时笔迹；编辑面试听与主传输分离，主播放不再重放旧快照；空格改为文档级绑定；
> 调式预设加入五种中古调式（多利亚/弗里吉亚/利底亚/混合利底亚/洛克里亚），新建房间默认 C 五声；
> 播放状态按会话独立，只读成员也可发起并控制自己的播放；
> 音色复刻参考站的纯合成路径（12 种合成音色 + 合成鼓组），示例工程改用新音色（采样器版本在 tag `backup/sampler-v2.11`）。
>
> **v2.11–v2.15 变更（2026-12-18）**：清空工作区并换成 D 多利亚示例 `Dorian Sketch`；播放按会话独立、只读成员可播放；
> 空格在无片段时控制主播放；UI 向参考站看齐；代码许可 MIT；新增节拍风格（9 种 + Busy / Fills / Swing）、Tap 测速与 4/8 小节循环（`Project.rhythm` / `loopBars`）。
>
> **v2.16–v2.17 变更（2026-12-18）**：片段分享链接（`?song=v1.<base64url>`，打开即校验并还原本地工作区）；
> 画谱板「随机」改为「风格 + 密度」下拉，按乐器音域、调式色彩、乐句语法与原创种子 cell 乐句库生成（鼓轨按节拍风格出 groove）；
> 节拍风格新增 `jazz`（8 分反拍 swing）。
>
> **v2.18 变更（2026-12-18）**：音色与听感设计参考 [modal-16](https://github.com/madmonk13/modal-16)（MIT）——
> 新增 8 种合成音色（颤音琴 / FM 电钢 / 沃利策 / 卡林巴 / 钟铃 / 磁带长笛 / 暖垫 / 电贝斯）；
> 主控链加入低通、轻饱和、房间混响、磁带抖动与压缩器（实时/离线共用）；示例工程换装为 vibes 主奏 + Rhodes 和弦 + 电贝斯 + 合成鼓并自动迁移旧存档；
> 画谱板随机生成从其他音轨推断每小节和弦并按和弦重配（贝斯跟根音、arp 用当前和弦、pad 为和弦 voicing），全局 swing 作用于所有音符轨。
>
> **v3.0 变更（2026-12-18）**：默认入口改为「MODAL·16 JAM」实时即兴音序器 —— 16 步 × 8 轨（旋律/和弦/贝斯 + 五种鼓），
> 全部 modal-16 音色与效果、初始即自动生成并演奏；每轨可被成员「加入操控」，未加入时由房间 bar 时钟按 modal-16 规则自动演化（pattern drift / harmonic drift）；
> 支持房间协作座位、乐观同步、本地顿音与主控 FX。原 v2 DAW 画谱工作台完整保留在 `/daw.html`（旧 `?song=v1…` 分享链接自动转发）。
>
> **v3.1 变更（2026-12-18）**：旋律/和弦/贝斯的 16 步下拉选择改为与音序器分格对齐的**步进钢琴窗**（受当前调式约束）：可点选落音、按住拖动**手绘旋律/和弦根音进行**，和弦自动叠三度五度；落点按该轨 Density 自动抽稀（4 分/8 分/16 分步距，保留笔触首尾），笔触覆盖的列会被重写（跳过的内部列清空），拖动中实时预览、松手一次提交；调外已写音符仍显示，只读成员可看不可改。
> 音色面向音序器演奏微调：MonoSynth 类音色（Supersaw/Juno/Acid 303 与全部 7 种贝斯）改为**单音 + 快速换音**，Fretless/Acid 加入 **portamento 滑音**；电贝斯改用 modal-16 三角波 MonoSynth 配方；钢琴升级为更亮、自然衰减的 jam 钢琴音色；复用 v2.18 的 FM/AM/Pad 音色并做电平配平。
>
> **v3.2 变更（2026-12-18）**：修复自动旋律/和声「比 modal-16 随机得多」的听感 —— 重生成概率与变异数原本就与参考一致，问题在**时序**：自动演化现在只在播放时按小节线生效（`JamEngine` 把未占轨/自动生成轨的 pattern 变化排队到下一小节，本地房间只在播放时走 bar 时钟；已占轨的手绘/参数仍即时），RANDOM 自动轨同样按小节落点；和声漂移即使所有音高轨都被占用也会前进到下一个和弦（与 modal-16 一致）。
> 音色整体重做（仅音序器层，`kit.ts` 与 `/daw.html` 不变）：25 种音色全部按 Tone.js/modal-16 的合成细节自写 —— `triangle8`/`sawtooth8`/`sawtooth4` 部分波 `PeriodicWave`、fat 振荡器相位/失谐/增益堆叠、−24 dB 级联滤波 + 滤波包络、真正 FM（`f×index×0.316` 调制）与 AM（对称边带）；钢琴为 11 个分音 + 锤击噪声 + 力度驱动的低通。鼓组改为经典 808/909 化配方：底鼓为 52 Hz 正弦鼓体 + 215→52 Hz / 60 ms 的音高下潜（580 ms 鼓体衰减）+ 3 ms 敲击与 tanh 饱和（**不再有 4 kHz 扫频“激光”**：旧实现误把 Tone `MembraneSynth.octaves` 当作 2 的指数算出 4.2 kHz 起点，实际它只是频率倍数），军鼓带鼓腔 + 噪声，踩镲用 6 个非谐方波振荡器的金属质感，拍手为多连击噪声 + 6 kHz 空气层；`JAM_DRUM_PROFILES` 记录配方并可测。
>
> **v3.3 变更（2026-12-18）**：和声/调式变化后，**操控中的音轨不再残留调外音符** —— 未占轨仍按新根音全量重掷；已占轨保留手绘节奏、力度与调内音，只把不在新调式与该轨八度池内的音符按正常生成算法替换（melody 用正常随机池、bass 用前五低音池、chords 用 `pickChord` 重建整步；已清空的步保持为空）。覆盖 harmonic drift、Key/Scale 切换、和声进行/位置修改与 RANDOM auto 重置和声。
>
> **v3.4 变更（2026-12-22）**：手机界面与音频修复 —— 手机布局保留纵向堆叠（不做标签分页），但走带/演化/FX 三个全局面板在 ≤760px 可折叠（走带默认展开，演化/FX 默认折叠）、走带吸顶、房间栏/音轨头/步进钢琴窗适配触控与安全区；桌面布局不变。移动端音频改用 `touchend`/`click`/`pointerup` 等真实手势同步解锁（静音 buffer 预热、`resume()` 超时与状态校验、播放中触摸/回到前台自动恢复），缺少 `createStereoPanner` 的旧内核降级为单声道（音序器与 `/daw.html` 共用 `audio-compat.ts`），并显示无声/暂停时的重试与静音开关提示。
>
> **v3.5 变更（2026-12-22）**：新增**体感指挥**实时叠加演奏（只播放、不写入步进）—— 对当前已操控的音高轨开启；步进始终跟随总轨 16 步时钟（引擎每个调度步采样，停住即休止）；上下挥/倾斜在当前调式与轨道八度池内选择音符，左右挥/倾斜控制本地侧链效果（默认 Lo-fi，可切 Wobble/Vinyl，不写房间状态），快速甩动按音色目录依次循环切换音色（仅体感模式、带冷却）。需要设备传感器授权（多数手机浏览器还要求 HTTPS 安全上下文）。
>
> **v3.6 变更（2026-12-22）**：移动端音频进一步加固 —— `AudioContext` 在用户手势内**先预热/resume、再构建合成器与混响**，避免同步构图延迟解锁；调度 lookahead 120→**240 ms** 并新增 `recoverLateStepClock` 跳过迟到的步，防止手机 WebView 卡顿后补发一串音符；手机 UA 下把卷积混响脉冲长度封顶 **1.8 s**（和弦 9 s→1.8 s、主控 3.2 s→1.8 s，桌面/离线不变）；走带新增**「试音」**（660 Hz 直通输出 + AudioContext 状态/采样率/延迟报告）与启动失败详情条；自动起播不再抢占按钮/下拉/钢琴窗的点击（空白处或 ▶ 开始）。HTTP 局域网点击体感会明确提示需要 HTTPS 或 localhost（而非误报浏览器不支持），并给出 adb reverse / Chrome 受信任来源的测试方式。

> **v3.7 变更（2026-12-25）**：新增三套工厂即兴预设。**Velvet Dusk**（D 多利亚、84 BPM、`RHODES + PAD + ELECTRIC`）是 Dm9→G6/9 的暖色电钢灵魂乐；**Midnight Chrome**（C 小调、140 BPM、`BELLS + CHOIR + SUB`）是 Cm9→Abmaj7、带十六分踩镲的暗色半拍 Trap；**Cobalt Drill**（D Phrygian、128 BPM、`KALIMBA + SWPAD + FRETLESS`）用 3-3-2 底鼓、滑音低音与 Dm7→Ebmaj7 半音压迫做成更慢的 Drill，同时新增可选和声进行 `i-bII`。三套预设都包含手写 pattern、音色、混音与演化节奏；本地默认入口与新建 jam 房间默认 Velvet Dusk，`?preset=midnight-chrome` 选 Trap，`?preset=cobalt-drill` 选 Drill，`?preset=random` 回到完全随机，建房接口也接受同名 `preset` 字段。实现见 `shared/src/jam-presets.ts`，设计说明与可移植 JSON 见 `docs/presets.md`。

![MODAL·16 JAM 实时音序器](docs/images/modal16-jam.png)

> 协作房间里，每条轨可被成员加入操控（示意：Alice 正在操控 CHORDS，其余轨自动生成）：

![Modal 16 JAM 房间协作](docs/images/modal16-jam-room.png)

## 仓库结构

```
.
├── client/      # 前端：实时即兴音序器（默认）、DAW 工作台（/daw.html）、播放引擎
├── server/      # 后端：房间（DAW / jam）、音序器权威时钟、协作会话
├── shared/      # 前后端共享：DAW 模型、v3 音序器模型、时间计算、协议类型
├── docs/        # 策划、架构、接口与会议记录
└── README.md
```

> `shared/` 提供 DAW 模型、v3 `SequencerState` 生成/校验和协议。`client/` 提供 `/`（Modal 16 实时音序器）与 `/daw.html`（原画谱工作台）及自测页。`server/` 提供内存房间、v3 jam 座位/自动演化时钟、版本提交与实时混音转发。

## 运行与临时入口

```bash
pnpm install
pnpm dev             # 前端 http://127.0.0.1:5173（默认：Modal 16 实时音序器；/daw.html：画谱工作台）
pnpm dev:server      # 协作后端 127.0.0.1:8787
```

同一局域网的人要访问时用"临时入口"（监听所有网卡）：

```bash
pnpm dev:server:lan  # 0.0.0.0:8787
pnpm dev:lan         # 0.0.0.0:5173
```

对方打开 `http://<你的内网 IP>:5173/`，协作房间通过 Vite 代理访问 8787。
需要公网临时入口时可以再套隧道（如 `npx localtunnel --port 5173`；Vite 已允许 `.loca.lt`、
`.trycloudflare.com`、`.ngrok-free.app/io` 这些隧道域名）。临时入口只用于演示，用完即关；
Windows 防火墙首次可能弹出放行 5173 / 8787 的提示。

### 局域网 HTTPS（手机体感需要）

手机浏览器只有在 HTTPS 或 localhost 下才会开放方向/运动传感器。项目提供 `lan-https` 模式：后端仍只监听 `127.0.0.1:8787`，前端 Vite 在 `0.0.0.0:5173` 提供 HTTPS，并同源代理 `/api/collab` 与 WSS `/ws`。

```powershell
pnpm lan:cert         # 生成 .cert/ 本地 CA 与含当前局域网 IP 的服务器证书
pnpm dev:server       # 终端 1：后端 127.0.0.1:8787
pnpm dev:lan:https    # 终端 2：https://<你的局域网 IP>:5173/
```

手机与电脑需连同一 Wi-Fi。首次使用要把本地 CA 证书（`https://<局域网 IP>:5173/iart-local-ca.crt`，文件在 `client/public/iart-local-ca.crt`）安装并设为受信任；详细步骤、防火墙和更换 IP 的处理见 [局域网 HTTPS 与手机登录](docs/lan-https.md)。更换网络后重新运行 `pnpm lan:cert` 只会换服务器证书，已信任的 CA 无需重装。

## 文档

- [需求规格 v2 · 画谱编辑器](docs/requirements.md)：本期执行依据（FR/NFR/验收标准）
- [历史版本留档](docs/archive/README.md)：v1 全部版本的 tag 与取回方式
- [团队分工方案](docs/team-plan.md)：8 个工作组、4～10 人组合方式、契约清单与里程碑（D 组范围按 v2 调整）
- [BE 阶段开源方案调研](docs/be-research.md)：模型/音频引擎选型、Kontakt 桥接可行性与推荐路线
- [共享模型契约](shared/README.md)：tick/网格约定、提交与快照语义、协议消息
- [工厂即兴预设 · Velvet Dusk / Midnight Chrome / Cobalt Drill](docs/presets.md)：设计思路、声部与混音参数、可移植 JSON
- [局域网 HTTPS 与手机登录](docs/lan-https.md)：证书生成、手机信任 CA、WSS 验证与防火墙排查
- [前端说明](client/README.md)：DAW 工作台、钢琴窗、播放调度、混音与自测页
- [DAW 工作台交接](docs/module-2-arrangement.md)：编排界面、房间接口与验收
- [协作后端](server/README.md)：房间 API、权限、播放和混音协议
- [内置音源与合成评估](docs/instrument-feasibility.md)：采样/SF2/SFZ、WebCLAP、VCV Rack 与推荐路线
- [采样交付规格](docs/sample-spec.md)：WAV/SF2/SFZ 的格式、映射、命名、打包与验收
- [可授权采样来源](docs/sample-sources.md)：CC0/CC BY 音源、SF2 选择与授权检查清单
- [第三方声明](THIRD_PARTY_NOTICES.md)：当前内置音源与库的许可证
- [项目进度与交接](docs/status.md)：已实现功能、各组启动清单、待决策
- [各组 Agent 通用提示词](docs/agent-prompt.md)：复制给 C/D/F/G/H 组的接力提示词

## 协作方式

- 主分支 `main` 保持可运行；功能开发走独立分支，通过 Pull Request 合并。
- 分支命名建议：`feat/<模块>`、`fix/<问题>`、`docs/<主题>`。
- 提交信息建议使用 Conventional Commits：`feat: ...`、`fix: ...`、`docs: ...`。
- 大范围改动前先在 Issue 或 docs 中说明方案，避免冲突。

## 许可证

本项目代码采用 **MIT** 许可（全文见 [LICENSE](LICENSE)）；第三方库、CC0 音源与参考项目的说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
引入外部代码或采样前先确认其许可与本项目兼容（避免 GPL/AGPL 传染与未授权素材）。

## 待定事项

- [x] 前端框架：React + Vite（DAW 工作台与钢琴窗）
- [ ] 状态同步方案最终确认（当前为服务端权威 revision + 快照，暂不引入 CRDT）
- [x] 音频方案第一版：Web Audio 内置合成器 + lookahead 调度
- [x] 采样音色第一版：FreePats CC0 SF2 钢琴/弦乐/打击乐（全部本地）+ 采样注册表
- [x] 单轨音色切换：`setTrackInstrument()` + 自测页下拉框
- [x] solo / mute：引擎全局可听性计算 + 自测页 M/S 按钮
- [x] 每轨效果：Chorus / Delay / Reverb + FX 面板
- [x] C 组 DAW 工作台：时间轴、传输、片段、草稿/提交、本地演示房间
- [x] D 组钢琴窗：画布网格、音符编辑、力度、撤销、只读
- [ ] **D 组画谱板（v2 本期）**：绘制即写音符、五种工具、笔迹↔音符互推、只读（M0–M2 已实现）；工程级调式吸附已完成；M3 协作回归、M4 打磨待做
- [x] C 组接入 F 组 WebSocket 房间并完成本地联调
- [ ] SF3 与用户采样 manifest 加载器（SF2 已接入）
- [x] 实时协作传输首版：WebSocket
- [ ] 传感器数据来源与映射（DeviceOrientation、陀螺仪、外部硬件）
- [x] 节拍网格与音符量化的数据结构（`shared/`）
- [x] 代码许可：MIT（见 [LICENSE](LICENSE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）
- [x] 触屏行高：无需放大（触屏验收按现有行高进行，见 #14）

## 历史版本留档

v1 的全部开发线都以**不可变 tag** 冻结在 GitHub 上，删除分支不会影响这些留档：

| tag | 内容 |
| --- | --- |
| `archive/v1-main-pianoroll` | v1 基线：main（钢琴窗编辑器 + 协作协议） |
| `archive/v1-arrangement-workbench` | v1 集成：排列页 + 房间工作台 + 音频引擎接入 |
| `archive/v1-local-collaboration` | v1 早期：本地协作/房间实验 |
| `archive/v1-performance-sensors` | v1 表演端：移动端传感器混音 |
| `archive/v1-arrangement-workspace` | v1 早期：排列工作区实验 |
| `archive/pre-drawboard` | v2 开工前的最后一版工作台 |

取回与对比方式见 [docs/archive/README.md](docs/archive/README.md)。

## 成员

团队共 6 人，按 7 个编号岗位分工；P1 与 P6 由苒于博兼任，岗位占比合计 100%。分工详见 [团队分工方案](docs/team-plan.md#41-本项目实际分配)。

| 编号 | 成员 | 负责组 | 负责模块 | 分工占比 |
| --- | --- | --- | --- | --- |
| P1 | 苒于博 | B + E | 音乐模型与时间核心、音频引擎 | 25% |
| P2 | 吕一筱 | C | DAW 主界面（时间轴、传输、音轨、块窗） | 10% |
| P3 | 王陈 | D | 钢琴窗编辑器 | 10% |
| P4 | 王若冰 | F | 实时协作后端 | 10% |
| P5 | 叶唐仁杰 | A | 产品、交互与项目管理 | 10% |
| P6 | 苒于博 | G | 传感器表演端 | 10% |
| P7 | 钟尔卓 | H | 集成、QA 与 DevOps | 25% |

> 按自然人汇总（P1、P6 合并）：苒于博 35%、钟尔卓 25%、吕一筱 10%、王陈 10%、王若冰 10%、叶唐仁杰 10%，合计 100%。
