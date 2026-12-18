# v2 收尾待办与完善清单

> 基线：`main` = `166d388`（PR #31 合并后）
> 验证：`pnpm test` 155 passed（shared 58 + client 86 + server 11），`pnpm typecheck` / `pnpm build` 通过
> 总览 issue：[#24 v2 roadmap](https://github.com/vigna0733/iart-daw-collab/issues/24)
> 相关：[需求规格](requirements.md) · [进度与交接](status.md) · [任务线](v2-taskline.md) · [契约审阅单](drawboard-contract-review.md)

M0–M3 已完成并验收（M3 = 协议层自动化 + 双浏览器人工）。下面是之后还能继续完善的事项，
每条都对应一个 GitHub issue。

## P0 · 演示前必须补齐

| # | 事项 | 负责 | 现状与依据 | 验收 |
| --- | --- | --- | --- | --- |
| [#13](https://github.com/vigna0733/iart-daw-collab/issues/13) | CI 门禁 | H | 仓库没有 CI，靠本地验证；Issue #5 仍是 v1 的总清单 | PR 自动跑 install → typecheck → test → build |
| [#14](https://github.com/vigna0733/iart-daw-collab/issues/14) | 真机移动端验收 | D + G + H | `touch-action:none` 已有，但行高 14px 对触屏偏小，真机从未验证（FR-12） | iOS Safari / Android Chrome 连续绘制、不滚动、有记录 |
| [#15](https://github.com/vigna0733/iart-daw-collab/issues/15) | 200 音符帧率实测 | D + H | `/drawboard-perf.html` 已能输出 p50/p95/max，但没在目标机跑过（NFR-1） | 有实测数；不达标时有优化提交 |

## P1 · 产品与协作补齐

| # | 事项 | 负责 | 现状与依据 | 验收 |
| --- | --- | --- | --- | --- |
| [#16](https://github.com/vigna0733/iart-daw-collab/issues/16) | 导出 WAV | C + E | `offline.ts` 的 `renderSnapshotToBuffer` 已存在，缺 UI 入口 | 导出当前一轮，时长/内容正确，不阻塞主线程 |
| [#17](https://github.com/vigna0733/iart-daw-collab/issues/17) | 分享链接 | C | 参考站有；当前只能靠房间邀请码 | clip + key 编码进 URL，打开即还原并通过校验 |
| [#18](https://github.com/vigna0733/iart-daw-collab/issues/18) | 房间持久化 + `track:mix` 版本 | F | 房间在内存，重启即丢；混音最后写入胜出无记录 | 重启可恢复；并发拖音量行为可预测且有测试 |
| [#19](https://github.com/vigna0733/iart-daw-collab/issues/19) | 传感器表演页合入 | G | PR #8 仍开放，未合入；缺真机验收 | 合入并接真实房间 `live:control`，有真机记录 |
| [#20](https://github.com/vigna0733/iart-daw-collab/issues/20) | Playwright E2E | H | 画布交互目前只能手测 | 建房 → 画 → 提交 → 只读 → 播放 → 重连 自动化 |
| [#23](https://github.com/vigna0733/iart-daw-collab/issues/23) | 旧 issue 与契约文档对齐 | A + B | #1–#5 是 v1 文案；`shared/README.md` 缺 `Project.key?` / `Clip.strokes?`（本次已补文档） | 新人读 README 看到的与 main 一致 |

## P2 · 打磨

| # | 事项 | 负责 | 说明 |
| --- | --- | --- | --- |
| [#21](https://github.com/vigna0733/iart-daw-collab/issues/21) | 音源收尾 | E | SF3、用户采样 manifest、音色/效果预设、鼓键 49/51 增益统一、移动端首次加载 |
| [#22](https://github.com/vigna0733/iart-daw-collab/issues/22) | 工具条拆分 + DOM 测试 | D | `DrawBoard.ts` 约 830 行，工具条约 150 行；DOM 层无自动化 |

## 需要产品决定（不阻塞开发，但影响范围）

1. **LICENSE 仍未定**：当前只用自有代码 + CC0/CC BY 素材，引入外部代码前必须先定。
2. **节拍风格 / 加花 / Swing**：参考站有，属于编排层面，需要模型或协议扩展；建议放 v3 而不是本期。
3. **空格的归属**：现在空格只在打开片段时控制编辑面试听；无片段时是否让空格控制主播放，待定。
4. **触屏行高**：等 [#14](https://github.com/vigna0733/iart-daw-collab/issues/14) 真机结论再决定要不要「放大行高」模式。

## 已经确认不必再做（避免重复劳动）

- 画谱板：五工具、单声部笔迹、密度、鼓区、笔迹数据、实时预览、随机、清空、撤销 —— 已实现并有测试。
- 工程级调式：`Project.key?`、传输栏选择、服务端校验与广播 —— 已实现；**中古调式五种已加（v2.8）**；
  新建房间默认 C 五声。
- 编辑面试听与主传输隔离、提交/播放竞态、音频通道复用 —— 已修复。
- 播放状态按会话独立、只读成员也可发起播放（v2.9 / v2.10）—— 已实现并有服务端测试。
- M3 协作红线：只读同形、草稿不进快照、`REVISION_CONFLICT`、重连恢复 —— 自动化 + 人工双端均通过。

## 剩余分工（按组，对应 `docs/agent-prompt.md` 的接力提示词）

| 组 | 剩余 issue | 一句话目标 |
| --- | --- | --- |
| A | [#23](https://github.com/vigna0733/iart-daw-collab/issues/23) | 旧 issue 对齐 v2、维护 backlog、推动 4 个决策项、演示脚本 |
| B + E | [#16](https://github.com/vigna0733/iart-daw-collab/issues/16)、[#21](https://github.com/vigna0733/iart-daw-collab/issues/21) | WAV 导出；SF3 / 用户采样 / 效果预设 / 鼓增益 |
| C | [#16](https://github.com/vigna0733/iart-daw-collab/issues/16)、[#17](https://github.com/vigna0733/iart-daw-collab/issues/17) | 工作台导出入口；分享链接 |
| D | [#14](https://github.com/vigna0733/iart-daw-collab/issues/14)、[#15](https://github.com/vigna0733/iart-daw-collab/issues/15)、[#22](https://github.com/vigna0733/iart-daw-collab/issues/22) | 真机验收、帧率实测、工具条拆分 |
| F | [#18](https://github.com/vigna0733/iart-daw-collab/issues/18) | 房间持久化、`track:mix` 版本 |
| G | [#19](https://github.com/vigna0733/iart-daw-collab/issues/19) | PR #8 合入、真实房间 `live:control`、真机传感器 |
| H | [#13](https://github.com/vigna0733/iart-daw-collab/issues/13)、[#20](https://github.com/vigna0733/iart-daw-collab/issues/20) | CI 门禁、Playwright E2E |

每条 issue 的验收标准、现状与依赖见表与 issue 正文；接力提示词按组放在
[`docs/agent-prompt.md`](agent-prompt.md)，总览见 [#24](https://github.com/vigna0733/iart-daw-collab/issues/24)。
