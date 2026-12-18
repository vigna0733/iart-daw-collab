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

## 文档

- [需求规格 v2 · 画谱编辑器](docs/requirements.md)：本期执行依据（FR/NFR/验收标准）
- [历史版本留档](docs/archive/README.md)：v1 全部版本的 tag 与取回方式
- [团队分工方案](docs/team-plan.md)：8 个工作组、4～10 人组合方式、契约清单与里程碑（D 组范围按 v2 调整）
- [BE 阶段开源方案调研](docs/be-research.md)：模型/音频引擎选型、Kontakt 桥接可行性与推荐路线
- [共享模型契约](shared/README.md)：tick/网格约定、提交与快照语义、协议消息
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

团队共 7 人，分工详见 [团队分工方案](docs/team-plan.md#41-本项目实际分配7-人)。

| 编号 | GitHub | 负责组 | 负责模块 |
| --- | --- | --- | --- |
| P1 | @vigna0733 | B + E | 音乐模型与时间核心、音频引擎 |
| P2 | 待定 | C | DAW 主界面（时间轴、传输、音轨、块窗） |
| P3 | 待定 | D | 钢琴窗编辑器 |
| P4 | 待定 | F | 实时协作后端 |
| P5 | 待定 | A | 产品、交互与项目管理 |
| P6 | 待定 | G | 传感器表演端 |
| P7 | 待定 | H | 集成、QA 与 DevOps |
