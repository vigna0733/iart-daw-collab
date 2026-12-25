# v2 收尾待办与完善清单

> 基线：`main` = `b27a165`，`pnpm test` 288 passed（shared 81 + client 189 + server 18），`pnpm typecheck` / `pnpm build` 通过
> 总览 issue：[#24 v2 roadmap](https://github.com/vigna0733/iart-daw-collab/issues/24)
> 相关：[需求规格](requirements.md) · [进度与交接](status.md) · [任务线](v2-taskline.md) · [契约审阅单](drawboard-contract-review.md)

M0–M3 已完成并验收（M3 = 协议层自动化 + 双浏览器人工）；v2.8–v2.12 又追加了：
中古调式、播放按会话独立、只读成员可播放、清空工作区后的 D 多利亚示例（`Dorian Sketch`）、
以及复刻参考站 Draw a song 的合成音色库（12 种配方 + 合成鼓组，采样器版本留在 tag `backup/sampler-v2.11`）。

下面是剩余工作，每条都对应一个 GitHub issue。

## P0 · 演示前必须补齐

| # | 事项 | 负责 | 现状与依据 | 验收 |
| --- | --- | --- | --- | --- |
| [#13](https://github.com/vigna0733/iart-daw-collab/issues/13) | CI 门禁 | H | 仓库没有 CI，靠本地验证；Issue #5 仍是 v1 的总清单 | PR 自动跑 install → typecheck → test → build |
| [#14](https://github.com/vigna0733/iart-daw-collab/issues/14) | 真机移动端验收 | D + G + H | `touch-action:none` 已有，但行高 14px 对触屏偏小，真机从未验证（FR-12） | iOS Safari / Android Chrome 连续绘制、不滚动、有记录 |
| [#15](https://github.com/vigna0733/iart-daw-collab/issues/15) | 200 音符帧率实测 | D + H | `/drawboard-perf.html` 已能输出 p50/p95/max，但没在目标机跑过（NFR-1） | 有实测数；不达标时有优化提交 |

## P1 · 产品与协作补齐

| # | 事项 | 负责 | 现状与依据 | 验收 |
| --- | --- | --- | --- | --- |
| [#16](https://github.com/vigna0733/iart-daw-collab/issues/16) | 导出 WAV | C + E | `offline.ts` 的 `renderSnapshotToBuffer` 已存在，缺 UI 入口；合成音色已兼容离线渲染 | 导出当前一轮，时长/内容正确，不阻塞主线程 |
| [#17](https://github.com/vigna0733/iart-daw-collab/issues/17) | 分享链接 | C | ✅ v2.16 已实现（PR #39）：本地片段分享，`?song=v1.<base64url>`，打开即校验还原 | 当前片段及工程节拍设置编码进 URL，打开后校验、还原并可播放 |
| [#18](https://github.com/vigna0733/iart-daw-collab/issues/18) | 房间持久化 + `track:mix` 版本 | F | 房间在内存，重启即丢；混音最后写入胜出无记录 | 重启可恢复；并发拖音量行为可预测且有测试 |
| [#19](https://github.com/vigna0733/iart-daw-collab/issues/19) | 传感器表演页合入 | G | PR #8 仍开放，未合入；缺真机验收 | 合入并接真实房间 `live:control`，有真机记录 |
| [#20](https://github.com/vigna0733/iart-daw-collab/issues/20) | Playwright E2E | H | 画布交互目前只能手测 | 建房 → 画 → 提交 → 只读 → 播放 → 重连 自动化 |
| [#23](https://github.com/vigna0733/iart-daw-collab/issues/23) | 旧 issue 与契约文档对齐 | A + B | #1–#5 是 v1 文案；`shared/README.md` 已补 `Project.key?` / `Clip.strokes?` | 新人读 README 看到的与 main 一致 |
| [#33](https://github.com/vigna0733/iart-daw-collab/issues/33) | 合成音色库真机/跨浏览器冒烟 | B + E + G + H | v2.12 换了音色路径：iOS 静音开关、首次手势 resume、鼓组+和弦并发、首按延迟、12 个配方响度平衡都还没在真机验 | 多浏览器+真机记录；问题修复或回填 backlog |

## P2 · 打磨

| # | 事项 | 负责 | 说明 |
| --- | --- | --- | --- |
| [#21](https://github.com/vigna0733/iart-daw-collab/issues/21) | 音源收尾 | E | SF3、用户采样 manifest、音色/效果预设；**v2.12 后**：合成音色的力度曲线、与参考站 room/hall/echo 预设的对齐 |
| [#22](https://github.com/vigna0733/iart-daw-collab/issues/22) | 工具条拆分 + DOM 测试 | D | `DrawBoard.ts` 约 830 行，工具条约 150 行；DOM 层无自动化 |
| [#34](https://github.com/vigna0733/iart-daw-collab/issues/34) | SF2 采样资产去留 | E + A | 示例已改用合成音色，但 `client/public/samples/` 仍随仓库分发 16.3 MB（piano 9.0 / strings 5.6 / drums 1.6）；保留为可选项还是移除需决定，并确认不会被预加载 |

## 产品决定（均已有结论）

1. ~~**LICENSE**~~ —— **已决定（v2.14）：MIT**；根目录已加 `LICENSE`，第三方库/音源/参考项目登记在 `THIRD_PARTY_NOTICES.md`。
2. ~~**节拍风格 / 加花 / Swing**~~ —— **已开工并实现（v2.15）**：9 种节拍风格 + Busy + Fills + Swing，含 Tap 测速与 4/8 小节循环（原本决定放 v3，用户提前放行）。
3. ~~**空格的归属**~~ —— **已决定并实现（v2.13）**：没有打开片段（或编辑面收起）时空格播放/暂停主传输；打开片段时仍是编辑面试听。
4. ~~**触屏行高**~~ —— **已决定：无需放大**（用户在 v2.14 确认）；触屏验收按现有行高进行，仍由 [#14](https://github.com/vigna0733/iart-daw-collab/issues/14) 跟踪。

## 已对齐参考站的部分（v2.12 后）

| 参考站能力 | 我们 |
| --- | --- |
| 12 种音色全合成（piano/guitar/strings/flute/trumpet/marimba/bell/chime/synth/choir/bass/drums） | ✅ `audio/kit.ts` 同配方复刻 |
| 鼓按三段（底鼓/军鼓/踩镲） | ✅ 画谱板鼓区 + 合成鼓组（另有 clap/rim/shaker/toms 由 GM 键映射） |
| 纯合成、零采样、首按即响 | ✅ 示例已改用合成音色；采样器保留为可选 |
| 保存音频（Save audio） | ⏳ #16 导出 WAV（我们用 `OfflineAudioContext`，已包含节拍） |
| 分享链接 | ✅ v2.16：#17 本地片段分享（`?song=v1.…`），打开即校验还原；8 小节 200 音符约 5.4 千字符 |
| 节拍风格 / Busy / Fills / Swing / Tap 速度 / 4-8 小节 | ✅ v2.15：`Project.rhythm` + `Project.loopBars`，合成鼓组自动演奏，传输栏可选 |

## 已经确认不必再做（避免重复劳动）

- 画谱板：五工具、单声部笔迹、密度、鼓区、笔迹数据、实时预览、随机、清空、撤销 —— 已实现并有测试。
- 工程级调式：`Project.key?`、中古调式五种、新建房间默认 C 五声 —— 已实现。
- 编辑面试听与主传输隔离、提交/播放竞态、音频通道复用 —— 已修复。
- 播放状态按会话独立、只读成员也可发起播放 —— 已实现并有服务端测试。
- 合成音色库（v2.12）：12 配方 + 合成鼓组 + 示例迁移 + 旧采样器可选 —— 已实现并有测试。
- 节拍风格 / Busy / Fills / Swing / Tap 测速 / 4-8 小节循环（v2.15）—— 已实现并有测试。
- 片段分享链接（v2.16）：`?song=v1.<base64url>` 编码/校验/还原本地工作区 —— 已实现并有测试。
- 随机乐句生成（v2.17）：画谱板「风格/密度」下拉 + 乐器画像 + 调式色彩 + 原创种子 cell 乐句库 + 鼓轨 groove —— 已实现并有测试。
- 爵士节拍（v2.17）：`Project.rhythm.style = "jazz"`（8 分反拍 swing，默认 0.55）—— 已实现并有测试。
- Modal 16 参考版（v2.18）：8 种新音色 + 主控听感链 + 示例换装迁移 + 和弦上下文（跨轨推断、生成重配、贝斯/arp/pad 按和弦）+ 全局 playback swing —— 已实现并有测试（#42 / PR #43）。
- Modal 16 实时即兴音序器（v3.0，默认入口）：16 步 × 8 轨、全部 modal-16 音色与鼓、本地/房间座位、未占用轨服务器 bar 时钟自动生成/漂移、全局控制与顿音；原 v2 工作台保留在 `/daw.html` —— 已实现并有测试（#44 / PR #45）。
- 步进钢琴窗与音色微调（v3.1）：旋律/和弦/贝斯步进改为受调式约束的步进钢琴窗（点选 + 手绘，Density 抽稀落点、覆盖列重写、和弦根音叠三度五度、调外音符仍显示）；MonoSynth 音色单音化 + 滑音、电贝斯/钢琴新配方与复用音色配平 —— 已实现并有测试（#46 / PR #47）。
- 演化时序对齐与音色/鼓组重做（v3.2）：自动演化只在播放中按小节线生效（engine 延迟未占轨 pattern、本地房间仅播放时走 bar 时钟、RANDOM 自动轨同拍、和声位置始终推进）；25 种音色按 Tone.js/modal-16 细节重做（部分波、fat 堆叠、−24 dB 级联、真 FM/AM、11 分音钢琴）；鼓组 808/909 化并修掉 kick 的 4.2 kHz 扫频激光 —— 已实现并有测试（#48 / PR #49）。
- 操控轨调外音修复（v3.3）：和声/调式变化后，已占音高轨保留节奏/力度/调内音，调外音符按正常生成算法替换（melody 随机池、bass 前五池、chords pickChord；空步保持为空）；覆盖 harmonic drift、Key/Scale/和声进行/位置与 RANDOM auto 回卷 —— 已实现并有测试（#50 / PR #51）。
- 移动端 UI 与音频修复（v3.4）：手机 ≤760px 保留纵向堆叠 + 可折叠全局面板 + 吸顶走带 + 触控/安全区适配（桌面不变）；手势内解锁/静音预热/resume 超时校验、触摸与回到前台自动恢复、缺 createStereoPanner 时单声道降级、暂停「继续声音」条与静音提示 —— 已实现并有测试/浏览器验证（#52 / PR #53）。
- 体感指挥实时叠加（v3.5）：对已操控音高轨实时叠加不落盘；步进跟随总轨时钟；上下挥/倾斜选调内音符、左右挥/倾斜控本地侧链（默认 Lo-fi，可切 Wobble/Vinyl）、快甩按目录循环切音色；权限/校准/读数/错误提示 —— 已实现并有测试/浏览器验证（#52 / PR #53）。
- 移动端音频加固与诊断（v3.6）：创建 AudioContext 后先预热/resume 再构图；lookahead 240 ms + 迟到步跳过；移动 UA 混响 IR 封顶 1.8 s（和弦 9→1.8 s、主控 3.2→1.8 s）；走带「试音」660 Hz 直通 + 状态/采样率/延迟报告；启动失败详情条与重试；自动起播不抢占控件点击；HTTP 下体感直接说明安全环境要求而非误报不支持 —— 已实现并有测试/浏览器验证（#54 / PR #55）。
- M3 协作红线：只读同形、草稿不进快照、`REVISION_CONFLICT`、重连恢复 —— 自动化 + 人工双端均通过。

## 剩余分工（按组与成员，对应 `docs/agent-prompt.md` 的接力提示词）

| 组 | 负责成员 | 分工占比 | 剩余 issue | 一句话目标 |
| --- | --- | --- | --- | --- |
| A | P5 叶唐仁杰 | 10% | [#23](https://github.com/vigna0733/iart-daw-collab/issues/23) | 旧 issue 对齐 v2、维护 backlog、演示脚本 |
| B + E | P1 苒于博 | 25% | [#16](https://github.com/vigna0733/iart-daw-collab/issues/16)、[#21](https://github.com/vigna0733/iart-daw-collab/issues/21)、[#33](https://github.com/vigna0733/iart-daw-collab/issues/33)、[#34](https://github.com/vigna0733/iart-daw-collab/issues/34) | WAV 导出；音源收尾；合成音色冒烟；SF2 资产去留 |
| C | P2 吕一筱 | 10% | [#16](https://github.com/vigna0733/iart-daw-collab/issues/16) | 工作台导出入口 |
| D | P3 王陈 | 10% | [#14](https://github.com/vigna0733/iart-daw-collab/issues/14)、[#15](https://github.com/vigna0733/iart-daw-collab/issues/15)、[#22](https://github.com/vigna0733/iart-daw-collab/issues/22) | 真机验收、帧率实测、工具条拆分 |
| F | P4 王若冰 | 10% | [#18](https://github.com/vigna0733/iart-daw-collab/issues/18) | 房间持久化、`track:mix` 版本 |
| G | P6 苒于博 | 10% | [#19](https://github.com/vigna0733/iart-daw-collab/issues/19)、[#33](https://github.com/vigna0733/iart-daw-collab/issues/33) | PR #8 合入、真实房间 `live:control`、真机传感器 + 音频冒烟 |
| H | P7 钟尔卓 | 25% | [#13](https://github.com/vigna0733/iart-daw-collab/issues/13)、[#20](https://github.com/vigna0733/iart-daw-collab/issues/20)、[#33](https://github.com/vigna0733/iart-daw-collab/issues/33) | CI 门禁、Playwright E2E、告警/验收记录 |

> 岗位占比合计 100%；按自然人汇总（P1、P6 合并）时苒于博为 35%。

每条 issue 的验收标准、现状与依赖见表与 issue 正文；接力提示词按组放在
[`docs/agent-prompt.md`](agent-prompt.md)，总览见 [#24](https://github.com/vigna0733/iart-daw-collab/issues/24)。
