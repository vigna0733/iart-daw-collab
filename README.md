# iart-daw-collab

一个**类同步文档的网页音乐即兴工作站**：多名用户可同时编辑同一首音乐工程，并实时演奏。

> 当前已有可运行的 DAW 工作台（本地演示房间）、钢琴窗和 Web Audio 音频引擎；协作后端与传感器表演端仍在开发。

## 目标功能

| 编号 | 模块 | 说明 |
| --- | --- | --- |
| 1 | 主界面 DAW | 时间轴、播放指针、BPM/节拍设定、音轨列表、类 FL Studio 的块式（Pattern/Clip）音符窗 |
| 2 | 音轨编辑 | 选中音轨后创建音符块，在钢琴窗中编写旋律/节奏；音符长度必须是「曲速 × 节拍」决定的最小时间单位的整数倍；音色来自内置音色库或网页合成器 |
| 3 | 只读共享 | 音轨编辑完成后将状态提交到主界面，其他用户可只读查看块音符窗及内部钢琴窗 |
| 4 | 工程播放 | 按 DAW 方式播放整个工程；播放内容取决于发起播放请求时各音轨**已提交**的状态，未提交的音轨不参与播放 |
| 5 | 传感器混音 | 音轨负责人可标定初始位置，在音轨有效播放时通过设备方位实时改变混音参数（如 X 轴声相、Z 轴音量）；该数据即时同步，而非一次性提交 |

## 仓库结构

```
.
├── client/      # 前端：DAW 界面、钢琴窗、播放引擎
├── server/      # 后端：工程/音轨状态同步、协作会话
├── shared/      # 前后端共享：数据模型、节拍/时间计算、协议类型
├── docs/        # 策划、架构、接口与会议记录
└── README.md
```

> `shared/` 已完成模型、时间换算、校验与协议；`client/` 已有 DAW 工作台、钢琴窗、音频引擎与采样/合成音源（见 [client/README.md](client/README.md)）；`server/` 仍为占位。

## 文档

- [团队分工方案](docs/team-plan.md)：8 个工作组、4～10 人组合方式、契约清单与里程碑
- [BE 阶段开源方案调研](docs/be-research.md)：模型/音频引擎选型、Kontakt 桥接可行性与推荐路线
- [共享模型契约](shared/README.md)：tick/网格约定、提交与快照语义、协议消息
- [前端说明](client/README.md)：DAW 工作台、钢琴窗、播放调度、混音与自测页
- [DAW 工作台交接](docs/module-2-arrangement.md)：编排界面、房间接口与验收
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
- [ ] C 组接入 F 组真实房间（当前为 `createDemoRoom()`）
- [ ] SF3 与用户采样 manifest 加载器（SF2 已接入）
- [ ] 实时协作传输：WebSocket / WebRTC
- [ ] 传感器数据来源与映射（DeviceOrientation、陀螺仪、外部硬件）
- [x] 节拍网格与音符量化的数据结构（`shared/`）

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
