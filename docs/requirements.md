# 需求规格 v2 · 画谱编辑器（DrawBoard）

> **v3.0 更新（2026-12-18）**：默认入口改为「MODAL·16 JAM」实时即兴音序器（见 FR-18）；
> 原 v2 画谱工作台完整保留在 `/daw.html`，历史 `?song=v1…` 分享链接会自动转发过去。
> **v3.1 更新（2026-12-18）**：旋律/和弦/贝斯的步进选择改为受调式约束的步进钢琴窗（点选 + 手绘，见 FR-19），音色细节按音序器演奏微调。
> **v3.2 更新（2026-12-18）**：自动演化改为播放中的小节线落点（与 modal-16 时序对齐，修复听感过随机，见 FR-20）；25 种音色按 Tone.js/modal-16 合成细节重做，鼓组改为经典 808/909 化配方（底鼓去掉激光扫频）。
> **v3.3 更新（2026-12-18）**：和声/调式变化时，操控中的音高轨保留节奏、力度与调内音，仅把调外音符按正常生成算法替换为调内音（见 FR-21）。
> **v3.4 更新（2026-12-22）**：手机界面适配（≤760px 纵向堆叠 + 可折叠全局面板 + 走带吸顶 + 触控/安全区）与移动端音频解锁/恢复/兼容修复（见 FR-22）。
> **v3.5 更新（2026-12-22）**：新增「体感指挥」实时叠加演奏：步进跟随总轨时钟，上下挥采样当前音符、左右挥控制侧链（默认 Lo-fi）、快速甩动依次切音色，不写入步进（见 FR-23）。
> **v3.6 更新（2026-12-22）**：移动端音频加固与诊断 —— 手势内先 resume 再构图、lookahead 240 ms + 迟到步跳过、手机端混响 IR 上限 1.8 s、走带「试音」按钮与启动失败详情条、自动起播不抢占控件点击；HTTP 下体感直接提示安全环境要求（见 FR-24）。

| 项 | 内容 |
| --- | --- |
| 版本 | v2.1（工程调式）+ v3.0（实时即兴音序器入口）+ v3.1（步进钢琴窗手绘与音色微调）+ v3.2（小节线演化与音色/鼓组重做）+ v3.3（操控轨调外音修复）+ v3.4（移动端 UI 与音频）+ v3.5（体感指挥实时叠加）+ v3.6（移动端音频加固与诊断） |
| 日期 | 2026-12-22 |
| 状态 | 待评审 / 本期执行依据 |
| 取代 | v1（钢琴窗 + 排列页 + 房间协作基线） |
| 留档 | v1 全部版本见 [`docs/archive/README.md`](./archive/README.md) |
| 关联 | [`README.md`](../README.md)、[`docs/team-plan.md`](./team-plan.md)、[`shared/src/protocol.ts`](../shared/src/protocol.ts) |

---

## 1. 一句话

把每条音轨的编辑面从「钢琴窗里拖音符」换成「在画布上画线」：**画出来的折线就是音符**，
横向是时间、纵向是音高；**一条音轨只允许一种音色**；房间协作、草稿/提交、只读共享、
播放快照与传感器混音**全部保持 v1 语义不变**。

v2.1 追加一条：**调式（key）是工程级设置**。工程选定一个 key 后，画谱板默认把新画出的音符
吸附到该调式内——没学过乐理的人随手画一条线，也不会画出调外的音；需要半音时可逐人关掉吸附。

## 2. 背景

v1 已完成 DAW 工作台、音频引擎、WebSocket 房间与钢琴窗编辑器。钢琴窗对没受过音乐训练的人门槛高：
需要理解音名、格子、时值。画布交互把「写乐句」降维成「画一条线」，
同时因为所有笔迹都要落到既有的 tick 网格上，产出仍然是合法的 `Note`，不破坏任何既有契约。

因此 v2 **不是新做一个 App**，而是替换 D 组（`features/pianoroll`）的编辑面，
并借 `PianoRollProps` 这一个注入点完成集成。

## 3. 本期范围

### 3.1 变化的部分

| 编号 | 变化 |
| --- | --- |
| 1 | `client/src/features/pianoroll/` 的编辑面被 `client/src/features/drawboard/` 取代（旧编辑器保留、可切回） |
| 2 | 画布的「颜色」不再代表乐器，而是代表音轨；音色由音轨唯一决定 |
| 3 | 新增「笔迹 ↔ 音符」双向映射与覆盖/擦除语义 |
| 4 | 新增可选「音阶吸附」（默认关闭，保留半音自由度） |
| 5 | 调式升级为**工程级设置** `Project.key?`：传输栏选定主音 + 调式，画谱板默认吸附（v2.1） |
| 6 | 横向分辨率改为**每拍 1 / 2 / 4 个音**（对齐参考站点的乐句感），不再暴露 1/16 这类术语（v2.2） |
| 7 | 画布显示可在**音符块 / 笔迹 / 叠加**间切换；笔迹由音符反推，只读端同形（v2.2） |
| 8 | 鼓轨纵向改为**底鼓 / 军鼓 / 踩镲**三段；编辑面内置**试听传输条**（播放含草稿）并给出扫过与音符点亮反馈（v2.2） |
| 9 | 每一笔是**单声部**：同一步只写一个音（取该步笔迹的平均高度），接近竖直的笔迹不会变成和弦（v2.3） |
| 10 | 笔迹成为**数据** `Clip.strokes?`：随草稿/提交同步，只读端看到作者真实笔迹，和弦是并行线段（v2.5） |
| 11 | 编辑面试听与主传输**彻底分离**：试听只推进编辑面播放头，主界面保持停止；主界面播放总是重新取快照（v2.7） |

### 3.2 明确不变的部分（回归红线）

| 契约 | 位置 | 不变要求 |
| --- | --- | --- |
| `Project / Track / Clip / Note` | `shared/src/model.ts` | 字段与语义不变。**例外只有两处可选字段**：v2.1 的 `Project.key?`、v2.5 的 `Clip.strokes?`（渲染提示，不参与播放）；`Note` 不新增字段 |
| 校验 | `shared/src/validation.ts` | 所有写路径仍经 `validateNote` / `validateClip` |
| 协议 v1 | `shared/src/protocol.ts` | 消息类型不变，服务端无需改动 |
| 协作语义 | `server/src/` | 草稿仅本人可见；快照只收已提交音轨；`REVISION_CONFLICT` 语义不变；**播放状态按会话独立**（v2.9：`play:request/pause/resume/stop` 只作用于发起者自己的那一轮，不广播给其他成员） |
| 播放 | `client/src/audio/engine.ts` | `loadSnapshot / play / pause / stop / seek / previewNote` 不变 |
| 编辑器插槽 | `features/arrangement/contracts.ts` | `PianoRollProps` 不变 |
| 传感器表演 | `features/performance/` | `live:control` 链路不变 |

## 4. 术语

- **画谱板（DrawBoard）**：音轨片段的编辑画布。
- **格子（cell）**：`(step, pitch)` 二元组，`step` 是网格单位序号，`pitch` 是 MIDI 音高。
- **笔迹（stroke）**：一次「按下 → 移动 → 抬起」的指针轨迹。
- **调式（key）**：工程级设置 `{ root: 0–11, mode }`，`mode` 取：
  常用 `major（大调/伊奥尼亚）/ minor（小调/爱奥利亚）/ pentatonic（五声）/ blues（布鲁斯）`，
  中古调式 `dorian（多利亚）/ phrygian（弗里吉亚）/ lydian（利底亚）/ mixolydian（混合利底亚）/ locrian（洛克里亚）`；
  缺省表示不限制，允许全部半音。
- **反推（derive）**：把已有 `Note[]` 还原成可绘制的折线，使同一个片段在任何客户端上看起来一样。
- **草稿 / 提交 / 播放快照**：沿用 v1 定义，见 `shared/src/model.ts`。

## 5. 用户故事

| 编号 | 作为 | 我想要 | 以便 |
| --- | --- | --- | --- |
| US-1 | 没学过乐理的人 | 在画布上随便画一条线就听到成调的音乐 | 不用学音名也能写乐句 |
| US-2 | 音轨负责人 | 给这条音轨挑一个音色，之后画的所有线都用它 | 不用每次画都选乐器 |
| US-3 | 编辑者 | 画错一笔能一次撤销整笔，而不是撤销一个音符 | 交互可预期 |
| US-4 | 编辑者 | 用直线、阶梯、点、橡皮快速修正 | 画布可控 |
| US-5 | 旁观者 | 只读看到别人提交的「同一条线」 | 看懂对方写了什么 |
| US-6 | 表演者 | 播放时我的音轨按快照发声，传感器照常改混音 | 不因换编辑器丢功能 |
| US-7 | 手机用户 | 用手指画，页面不跟着滚 | 移动端可用 |

## 6. 功能需求

### FR-1 编辑器注入与可回退
- 新增 `DrawBoardView`，实现 `PianoRollProps`（`clip / timing / color / onPreview / mode / onChange`）。
- 在 `main.tsx` 注入；保留 `PianoRollView`，可通过一个开关（URL 参数 `?editor=pianoroll` 或构建期常量）切回。
- **验收**：切换开关在两种编辑器之间往返，房间状态与草稿不丢。

### FR-2 绘制即写音符
- 指针位置映射为 `(step, pitch)`；写入即在该格生成/延长音符。
- 映射公式见 §9，必须复用 `features/pianoroll/grid.ts` 的 `pitchToY / yToPitch / tickToX / xToTick`。
- **验收**：任意笔迹产出的 `Note.start` 都对齐网格，`duration` 均为 `ticksPerGrid()` 的整数倍。

### FR-3 五种工具
| 工具 | 行为 |
| --- | --- |
| 自由线 Free | 沿轨迹连续写入格子（默认） |
| 直线 Line | 按下点到抬起点之间插值写入 |
| 阶梯 Steps | 只在进入新格子时写入，音高吸附到最近行 |
| 点 Dots | 单击写入一个格子，时长 = 1 网格 |
| 橡皮 Erase | 删除轨迹经过格子上的音符（整音删除，不留碎片） |

- **验收**：五种工具都能产生/删除音符；直线与阶梯在斜向拖动时行为可区分。

### FR-4 合并与覆盖
- 同一 pitch 上相邻的连续格子合并为**一个** `Note`（`duration = 格数 × 网格`）。
- **一笔就是一条旋律线**：同一步只保留一个音。笔迹在该步内上下移动时取**平均音高**再吸附，
  因此接近竖直的笔迹是"一次音高跳进"，而不是同时响多个音（与画板类工具的直觉一致）。
- 需要和弦时画多笔：不同笔落在同一步的不同音高上会共存。
- 新笔画与既有音符重叠时：重叠部分裁剪旧音符、写入新音符；旧音符被截断但不产生 < 1 网格的碎片（按 tick 边界裁剪）。
- **验收**：横线画 4 格 → 恰好 1 个 Note；覆盖中段 → 旧音符变成两段（或按语义合并），无零长音符。

### FR-5 力度
- 默认由指针速度映射力度（快 → 响），夹在 `40–120`；工具栏可切「固定力度 100」。
- 同一笔内力度取均值，避免单个音符抖动。
- **验收**：快速划过与缓慢划过的 `velocity` 有可测差异；固定模式下恒为 100。

### FR-6 音阶吸附（工程级调式）
- 调式存在 `Project.key`（`{ root, mode }`），由工程所有者（`canEditTiming`）在传输栏设置，
  经 `project:update` 同步给所有客户端；`null` 表示自由半音。
- 调式预设：常用四种（大调 / 小调 / 五声 / 布鲁斯）+ 中古调式五种（多利亚 / 弗里吉亚 /
  利底亚 / 混合利底亚 / 洛克里亚）；大调 = 伊奥尼亚、小调 = 爱奥利亚，七种中古调式全部可选。
- 面向「无门槛、好听」：新建房间默认给 **C 五声**（最不容易出错的调式），房主可随时换或清空。
- 工程有 key 时，画谱板**默认开启吸附**：`y → 最近调式音`（同距离取低音，避免拖拽抖动）；
  每个编辑者可临时关掉吸附以画半音，但不会改动工程设置。
- 工程没有 key 时行为退回 v1：任何半音都可写。
- **验收**：设置 key 后新画出的所有 pitch 都落在该调式集合内；关掉吸附后可以画出调外音；
  其他成员加入房间后看到同一个 key；`key` 非法值被服务端以 `VALIDATION_FAILED` 拒绝；
  七种中古调式的音程序列与 `SCALE_INTERVALS` 一致。

### FR-7 试听
- 每次新建音符时调用 `onPreview(pitch, velocity)`；同一次拖动内对同一 pitch 限频 ≥ 50ms。
- **验收**：连续快速绘制不产生音频堆积或爆音。

### FR-8 撤销 / 重做
- 一次完整笔迹 = 一个 undo 步；复用 `EditHistory`（`features/pianoroll/undoStack.ts`）。
- 拖拽过程中只本地渲染，`pointerup` 时才提交一次 `onChange`。
- **验收**：画、覆盖、擦除三类操作都可撤销；撤销后 `onChange` 收到合法 clip。

### FR-9 只读
- `mode === 'readonly'` 时不接受任何写操作，`onChange` 永不被调用；画笔隐藏、光标提示只读。
- **验收**：只读模式下任意拖拽/按键均不产生变更（可用 spy 断言）。

### FR-10 一轨一音色
- 画布颜色 = 音轨颜色（`TrackColor`）；音色由 `Track.instrument` 唯一决定，画布内不提供乐器选择。
- 切换音色仍在 `ChannelStrip`（已有），切换后画布无需重绘内容。
- **验收**：画布内不存在「选择乐器」控件；同一音轨所有音符使用同一 `InstrumentRef`。

### FR-11 协作链路不变
- 编辑 → `onChange(clip)` → `ArrangementPage.updateClip` → `room.saveClip`（草稿）→ `commitTrack`（提交）。
- 其他成员只读视图中，反推折线与提交者所见一致。
- **验收**：双浏览器：A 画 → 提交 → B 只读看到同一形状；A 未提交时 B 播放听不到该轨。

### FR-12 移动端
- 画布 `touch-action: none`；画布内滚动自绘，不触发页面回弹；命中区域 ≥ 可点击下限。
- **验收**：iOS Safari / Android Chrome 上可连续绘制，不误触页面滚动。

### FR-13 空态与提示
- 空片段显示「在这里画一条线」提示；首次绘制后消失；工具栏显示当前工具与当前音高行。

### FR-14 节拍风格 / 加花 / Swing / Tap / 循环（v2.15；v2.17 起含爵士）
- 工程级 `Project.rhythm`：`style` 取 `none / pop / hiphop / rock / house / lofi / jazz / reggaeton / trap / bhangra`
  （前 9 种复刻参考站的 16 步鼓点表；`jazz` 为 v2.17 新增的 8 分反拍 swing 节奏），`busy`（更密）、`fills`（每 4 小节最后一拍 tom/snare 加花）、
  `swing`（0–0.6：原风格把反拍十六分后移 `swing × step`，`jazz` 把反拍八分后移 `swing × step`，见 `beatSwingOffset`）；由复刻的合成鼓组自动演奏，随 `PlaybackSnapshot` 快照拷贝。
- `Project.loopBars`：4 或 8，打开后从头循环前 4/8 小节直到停止；离线渲染只渲染一遍，编辑面试听不循环。
- Tap 测速：2.5s 内连点 ≥2 次，按平均间隔换算 BPM（30–240，四舍五入）。
- 传输栏可修改（仅房主、停止状态）；`project:update` / `project:updated` 携带 `rhythm` 与 `loopBars`（`null` 清除）；
  新建房间默认 `{ style: "pop", busy: false, fills: true, swing: 0 }`，示例工程默认无节拍、不循环。
- **验收**：切换风格 / Busy / Fills / Swing 后下一轮播放改变；非法值返回 `VALIDATION_FAILED`（`INVALID_RHYTHM` / `INVALID_LOOP_BARS`）；
  4/8 小节循环不结束直到停止；离线渲染包含节拍。

### FR-15 片段分享链接（v2.16，#17）
- 本地工作台可分享当前选中的有音符片段，包含当前音符、笔迹、轨道名称和音色，以及工程速度、拍号、网格、PPQ、调式、节拍、循环设置。
- 使用 `?song=v1.…` 的 UTF-8 base64url 载荷。导入前校验内容，成功后替换本地工作台、提交音轨并持久化。持久化成功后清除 `song`，保留其他 URL 参数。
- **验收**：分享链接打开后可播放并编辑，刷新保留导入内容。损坏或不支持的链接会提示错误并保留原工作台。

### FR-16 随机乐句生成（v2.17）
- 画谱板「随机」不再是一键盲抽：工具栏提供「风格」下拉（旋律 / 贝斯线 / 分解和弦 / 长音铺底 / 爵士乐句 / 布鲁斯乐句；鼓轨为「鼓点」）
  与「密度」下拉（稀疏 / 适中 / 密集），点击「随机」按当前选择生成并用一次撤销回退。
- 生成受三类约束：**乐器画像**（音域/中心/惯用型）、**调式画像**（稳定/特征/终止度数、和弦音）、
  **乐句语法**（动机–应答–变奏–收束、休止、重音、力度起伏）；4/4 下旋律/爵士/布鲁斯优先使用原创种子乐句库
  （`client/src/features/drawboard/phrases.ts`，按调式筛选、跨小节拼接、句尾收束到调式终止音），
  其它拍号或调式无匹配时走算法生成；鼓轨按 `Project.rhythm` 的风格（或随机风格）用共享 `BEAT_STYLES` 生成 groove（密度决定 Busy/Fills）。
- 结果仍是普通 `Note[]`：网格对齐、片段内、力度 1–127，不新增字段、不改契约；同一随机种子输出确定（测试用）。
- **验收**：所有生成音符通过 `validateClip` 且不越出所选调式/乐器音域；三种密度产生可感知的疏密差异；鼓点与所选/项目节拍风格一致。

### FR-17 Modal 16 参考版：音色、主控链、和弦上下文与全局 swing（v2.18）
- **音色**：新增 8 种合成音色（`vibes` 颤音琴、`rhodes` 电钢琴、`wurly` 沃利策、`kalimba` 卡林巴、`bells` 钟铃、`mellotron` 磁带长笛、`warm-pad` 暖垫、`electric-bass` 电贝斯），
  参数（FM/AM 风格、包络、滤波、音量）参考 [modal-16](https://github.com/madmonk13/modal-16)（MIT，声明见 `THIRD_PARTY_NOTICES.md`）；
  示例工程改用 vibes 主奏、Rhodes 和弦、电贝斯、合成鼓；旧 v6 存档自动迁移内置轨音色（用户自选音色不动、分享导入不动）。
- **主控链**：低通 ~8.2k（-24 dB）→ 轻 tanh 饱和 → 房间混响（3.2s、湿 14%）→ 磁带抖动（0.55 Hz 延迟调制）→ 压缩器（-16 dB、4:1）→ 增益 0.82 → 安全限幅；
  实时与离线渲染共用 `client/src/audio/master.ts`。
- **和弦上下文**：`client/src/features/drawboard/harmony.ts` 从其它已提交非鼓轨推断每小节和弦（最低音作根音，再用当前调式叠三度七和弦；无其它轨时用调式默认进行；五/六声调式不加约束）；
  随机生成在强拍/长音上重配为和弦音或安全张力音、避开 avoid 音（如 G7 上的 C、Em7/Am7 上的 F）；贝斯跟当前和弦根音、arp 用当前和弦、pad 用 2–3 音和弦 voicing。
- **全局 swing**：`swingTickOffset` 让所有音符轨的播放与离线渲染随 `Project.rhythm` 的 swing 摆动（存储 tick 仍网格对齐；自动鼓组不重复摆动）。
- **验收**：示例工程推断出 Dm7–Dm7–G7–G7–Am7–Em7–Dm7–Dm7；带和弦上下文生成时强拍全部落在和弦音/安全张力音且 avoid 音为 0；v2.15–v2.17 的节拍、分享、协作与测试不回归。

### FR-18 v3 Modal 16 实时即兴音序器（默认入口）
- **入口**：`/` 为「MODAL·16 JAM」实时音序器；原 v2 DAW 工作台完整保留在 `/daw.html`，`/?song=v1…` 分享链接自动转发到 `/daw.html?song=…`。
- **16 步 × 8 轨**：melody / chords / bass（音高）+ kick / snare / hihat / clap / openhat（合成鼓）。每个音高轨有 16 步与音阶音高选择（和弦轨选择根音后自动叠三度、五度）、乐器与电平/密度/LP/混响/延迟/立体声展开；鼓轨有 16 步开关、电平/密度；鼓总线有混响/延迟/低通。
- **初始即演奏**：新建房间或本地打开时，全部轨已由共享 `createSequencerState` 生成 modal-16 初始 pattern（默认 78 BPM、C Dorian、VIBES/PAD/ELECTRIC；pattern drift 8 小节、harmonic drift 16 小节、进行 i-bVII），首次点击/按键即可出声；本地模式在浏览器内用同一条 bar 时钟自动演化。
- **加入某个轨以操控**：`SequencerState.seats` 保存每轨占用人；编辑者/表演者可 `jam:join` 占用空闲轨，占用后该轨的步进、音高、音色、电平、密度、效果、静音与随机都由占用人负责；`jam:leave` 或断线自动释放，空出的轨回到自动生成。只读成员（viewer）只能收听和本地播放/顿音；房主可调全局（BPM/主音/调式/漂移进行/冻结/FX/鼓总线/随机自动轨），并可对任意轨发静音。
- **自动生成进行**：服务器每小节（`60/bpm×4` 秒，仅当房间有人时）调用 `advanceSequencerBar`：未占用轨按 `patternBars` 做 modal-16 式变异、按 `harmonicBars` 推进行进并重配旋律/和声/贝斯音高；占用轨与 `frozen` 时跳过；`jam:state` 广播权威快照（客户端乐观更新，失败回滚）。
- **音频**：`audio/jam-voices.ts` 覆盖 modal-16 全部 25 种音色（10 旋律 / 8 和弦 / 7 贝斯）与 5 种合成鼓；`audio/jam.ts` 为 16 步 lookahead 调度、每轨低通/合唱/混响/延迟、鼓总线、主控 `setFx`（lo-fi / wobble / vinyl）与本地 1×/2× 顿音；状态变化即时生效。
- **交互**：当前步高亮（按 4 步分拍）；空格播放/停止；数字 1–9 静音（1 melody、2 chords、3 bass、4 整组鼓、5–9 鼓分轨），Shift+数字独奏（房主），0 全部取消静音（房主）；Z/X 本地顿音；点击任意处自动开始音频。
- **契约**：新增 `shared/src/sequencer.ts`（`SequencerState`、轨道/全局 patch、生成/演化/随机/校验/权限）与协议消息 `jam:join/leave/track/global/randomize/state`；`session:joined` 新增可选 `roomKind`、`sequencer`；`POST /rooms` 接受 `kind: "daw" | "jam"`（缺省 daw）；`PROTOCOL_VERSION` 仍为 1；DAW 的 `Project/Track/Clip` 契约不变；无新增运行时依赖。
- **验收**：新建/打开即听到自动生成的循环；加入/离开轨正确、他人占用被拒、viewer 被拒、断线自动释放；未占用轨随时间演化而占用轨不被覆盖；占用人修改步进/音色/参数会同步到房间内所有人；旧 `/daw.html`（时间轴、画谱板、分享、房间）不回归；`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿。

### FR-19 步进钢琴窗（手绘/点选）与音序器音色微调（v3.1）
- **初始自动演奏确认**：打开 `/` 后即使没有任何成员加入任何轨，点击「开始演奏」（或首次点击/按键）也会按 `SequencerState` 自动生成的 pattern 与小节时钟持续演奏；未占用轨的自动演化不依赖任何人占座。
- **步进钢琴窗**：旋律 / 和弦 / 贝斯三条音高轨的 16 步下拉选择替换为与音序器分格一致的小型钢琴窗（`StepPianoRoll`）：
  - 横轴与音序器 16 步完全对齐（每 4 步一组拍感），纵轴为当前调式在该轨八度池内的音高行（`sequencerScaleNotes`），高音在上；行集合额外并入该轨已存有的音符，保证房主改调/和声漂移后已写音符不消失（调外行有标记）。
  - **点选**：点击格子写入该步音高（和弦轨写入和弦根音并自动叠三度/五度）；再次点击当前音/根音可取消该步；仍是 `SequencerStep[]`，不新增字段。
  - **手绘**：按住并拖动可跨步画旋律/和弦根音进行；按列吸附并线性插值跨过的列；落点按 `sequencerDrawStride(track, density)` 的步距抽稀（Density 低→每 4 步/4 分音符、中→每 2 步/8 分、高→每步/16 分；笔触首尾列始终保留），避免一笔写成 16 分音符墙；手势覆盖的列由笔触重写（被步距跳过的内部列会清空），范围外保持原样；拖动中实时预览，松手一次提交到房间。
  - 未加入操控时网格为只读展示（显示音符、和弦音与播放头）；鼓轨保持点击开关。
- **音色微调（复用 v2.18 音色 + 面向音序器演奏的合成细节）**：
  - 沿用 v2.18 的 FM/AM/Pad 音色配方（Rhodes / Vibes / Bells / Mellotron / Wurly / Kalimba / 暖垫）并保留 v3.0 全部 modal-16 合成器与鼓；
  - 为 modal-16 的 MonoSynth 类音色（Supersaw / Juno / Acid 303 与全部 7 种贝斯）实现**单音行为**（新音在调度点快速切断上一音，低音线不叠成浑响）与 **portamento 滑音**（Fretless 0.07s、Acid 0.08s）；
  - 电贝斯改用 modal-16 的三角波 MonoSynth 配方；钢琴改为面向音序器节奏的 jam 钢琴音色（更亮的敲击起音、自然衰减与较短释放）；各复用音色做电平配平以适配音序器混音。
- **验收**：无任何人占轨时点击播放即可听到按规则自动生成/演化的音乐；占轨后可在步进钢琴窗点选/拖动写入受当前调式约束的音符（和弦轨得到三和弦）且写入会按 Density 抽稀并经 `room.updateTrack` 同步；只读成员可看到同样网格但不能编辑；`applySequencerDraw` 有单测；`pnpm typecheck` / `pnpm test` / `pnpm build` 全绿。

### FR-20 自动演化时序对齐 + 音色与鼓组重做（v3.2）
- **问题定位（对比 modal-16 重新生成算法）**：
  - 生成公式与参考一致：`makePatterns`（每步按 density 随机激活 + 调内随机音/和弦，鼓按锚点概率）、`driftPatterns`（melody 5 次 / chords 4 次 / bass 2–3 次变异，hihat 4 次，其余鼓 2 次）、`driftHarmonic`（前进一个和弦并对未占音高轨重掷所有音高）、默认 drift 频率 8/16 小节均与 modal-16 相同。
  - 真正的差异在**何时**生效：此前本地房间从打开页面起就按独立计时器演化（音频稍后才开始播放），远程房间按服务器时钟演化，而客户端引擎在收到新状态的下一个十六分音符就立即触发新 pattern，导致大多数漂移/重配落在小节中间；`RANDOM` 自动轨也立即生效；另外，所有音高轨被占用时共享 `advanceSequencerBar` 不推进和声位置（modal-16 仍会推进）。相同的随机变异因为落点不在小节线而被听感放大为「随机得多」，旋律轨最明显。
- **修复**：
  - `client/src/audio/jam-patterns.ts`：`planSequencerPatternSync(livePatterns, next)` 将已占轨标为 `immediate`，未占（自动）轨的 pattern 变化标为 `deferred`，内容相同标为 `unchanged`；`sequencerStepsEqual` 做 active/vel/notes 深比较。
  - `client/src/audio/jam.ts`：引擎维护 `livePatterns` 与 `pendingPatterns`；`setState` 对已占轨立即更新、自动轨排队；每次调度小节第 0 步之前 `applyPendingPatterns()`，因此 drift / 和声重配 / RANDOM 自动轨都在小节线进入声音；停止/重新播放时同步到最新共享状态；顿音（stutter）基于 live patterns。
  - `LocalJamRoom` + `JamRoom.setPlaying`：本地房间打开后不再自行演化，只在播放时运行 bar 时钟；首次 tick 提前 250 ms（配合引擎 120 ms lookahead），保证排队的 pattern 在下一个音频小节线生效；停止暂停并保留当前状态，恢复重新计拍；bpm 变化重排。
  - `shared/src/sequencer.ts`：`advanceSequencerBar` 在和声漂移点即使所有音高轨均有座位也会推进 `harmonicPosition`（只对未占轨重掷音符）；新增共享单测覆盖。
  - 结果：UI 对自动轨可能最多提前一个小节显示新 pattern，但声音只在各端小节线切换；已占轨的手绘、滑杆、RANDOM 指定轨保持即时响应。
- **音色重做（`audio/jam-voices.ts`，不改 `kit.ts` / `/daw.html`）**：
  - 全部 25 种音色（10 旋律 / 8 和弦 / 7 贝斯）直接在 jam 层按 Tone.js 14.7.77 的合成实现重写：
    - 振荡器：`partialWaveCoefficients` 按 Tone 系数/相位生成 `sine/square/sawtooth/triangle` 及 `triangle8/sawtooth8/sawtooth4` 的缓存 `PeriodicWave`；fat 振荡器（`fatsawtooth count 2/3, spread 20/25/30`、`fatsquare 2/15`）按 `count/spread` 分布失谐，`i/count` 相位写入部分波，每个振荡器 `-6-1.1·count` dB 直接相加。
    - 滤波：`-24 dB` 的 MonoSynth 预置用两只同 Q 双二阶低通串联并同时接收滤波包络；`-12 dB` 保持单只；包络为 Tone 的 `base·2^(octaves·env)`。
    - FM（Rhodes/Wurly/Kalimba）：载波 + 带独立 ADSR 的调制器；频偏峰值 `f×modulationIndex×0.31623×modEnv`（Tone 的 −10 dB 调制余量）。AM（Vibes/Bells/MellTron）：载波经增益 `0.5 + 0.15811×modOsc×modEnv`（Tone AudioToGain 的对称 AM 边带）。
    - 单音/滑音：SUPERSW/JUNO/ACID303 + 全部 7 种贝斯保持 v3.1 的单音 15 ms 切断与 Fretless 0.07s、Acid/Acid303 0.08s portamento。
    - 钢琴：11 分音（两把 ±3 cent 主弦 + 轻微非谐泛音，逐分音衰减）+ 带通噪声锤击 + 力度驱动低通（约 3.9–6.8 kHz）+ 自然衰减/释放。
  - 鼓组（`JAM_DRUM_PROFILES` 导出配方）：底鼓为 52 Hz 正弦鼓体 + 215→52 Hz / 60 ms 的音高下潜 + 580 ms 鼓体衰减 + 3 ms 敲击 + tanh 饱和（旧实现误把 Tone `MembraneSynth.octaves` 当作 2 的指数，得到 4.2 kHz 扫频“激光”；参考实现是 C1 频率乘以 7 ≈ 229 Hz 的倍数）；军鼓为 185/330 Hz 模态鼓腔 + 带通噪声（3.1 kHz）+ 4.5 kHz 高频金属丝；踩镲/开镲为六个非谐方波（40 Hz × 2/3/4.16/5.43/6.79/8.21）经 7 kHz 高通与 9.5 kHz 峰值均衡 + 噪声；拍手为 4 连击（11 ms 间隔）+ 尾音 + 6 kHz 空气层。电平按与 Tone 参考离线渲染的频谱/响度对比校准。
- **验收**：`advanceSequencerBar` 全占轨仍推进和声位置；`planSequencerPatternSync` 单测覆盖未占轨延迟、已占轨即时、占座丢弃队列、随机范围；本地房间单测覆盖停止不演化/播放才走 bar 时钟/暂停恢复/关闭重开；浏览器实测初始停止 7 s 不推进 bar/pattern、点击播放后按小节推进、停止后冻结；离线渲染全部 25 音色 + 5 鼓非静音，FM/AM/Pad 频谱质心与 Tone 14.7.77 参考一致（RHODES 480 vs 465 Hz、VIBES 450 vs 442、PAD 202 vs 202 等），底鼓早期能量集中于低频（无激光扫频，实测质心 ~115 Hz、<120 Hz 约 42%、>500 Hz 约 0%，Tone 参考 ~107 Hz / 51%）；`pnpm typecheck` / `pnpm test` / `pnpm build` 全绿。

### FR-21 和声/调式变化时操控轨调外音修复（v3.3）
- **问题**：操控中（`seats[track] !== null`）的旋律/和弦/贝斯轨在 harmonic drift、或房主切换 Key/Scale、和声进行、和声位置、RANDOM auto 重置和声位置后仍保留原音符；其中不在新调式与**该轨八度池**内的音符会留在 pattern 里（`StepPianoRoll` 以 `is-out-of-mode` 行显示），与当前和声冲突。
- **规则**（`repairOffModeMelodicNotes` 统一实现，仅在根音/调式变化时对已占音高轨运行）：
  - 未占（自动）轨保持原有行为：按新根音全量重掷 melody/chords/bass（`rerollMelodicNotes`）；
  - 已占轨保留手绘节奏、`active` 标记与原 `vel`，只修复**非空**且含调外音的步：
    - melody：音不在 `sequencerScaleNotes(root, scale, SEQUENCER_OCTAVES.melody)` → 用正常生成池随机选一个调内音；
    - bass：音不在完整 bass 八度池 → 用正常生成用的前五个低音池随机替换；本来就在池内（即使不在前五个）保留；
    - chords：任一音不在和弦八度池 → 整步用 `pickChord` 按正常和弦生成规则重建（保持和声完整）；全在池内的和弦保留；
    - 清空（`active:false, notes:[]`）的步保持为空；原本调内的音符、`active`、`vel` 不动。
  - 覆盖路径：`advanceSequencerBar` 和声漂移、`driftSequencerHarmonic`、`patchSequencerGlobal` 的 Key/Scale/和声进行/和声位置改动、`randomizeSequencer` 重置和声位置（auto/all 重新生成时仅修复未被重新生成的已占轨；指定轨 RANDOM 不改变根音，不触发修复）。
  - 引擎同步：已占轨的修复随共享状态即时生效（与成员手绘一致）；未占轨的重掷仍按 FR-20 延后到下一小节。
- **验收**：shared 单测覆盖「保留调内音/空步/非激活步/active/vel、替换调外音（melody 池、bass 前五池、chord 池＋pickChord）、Key/Scale 切换、RANDOM auto 重置根音」；`LocalJamRoom` 与 `server` 自动演化测试更新为「操控轨调内音保留、调外音替换」；浏览器实测加入 MELODY 后把 Key 切到 F、Scale 切到 Phrygian：活跃步 `[10,11,13]` 保留、`is-out-of-mode` 行数为 0、无控制台错误；`pnpm typecheck` / `pnpm test` / `pnpm build` 全绿。

### FR-22 移动端 UI 适配与移动端音频修复（v3.4）
- **范围**：`/` 的 MODAL·16 JAM 工作台（`SequencerPage` / `JamWorkbench` / `SequencerTrackRow` / `StepPianoRoll` / `jam.css` / `index.html`）及共享音频兼容层（`audio-compat.ts`、`channel.ts`、`engine.ts`、`jam.ts`）。
- **手机布局（≤760px，用户选定的 B 方案：保留纵向堆叠、折叠全局面板）**：
  - 不做标签分页；Transport / Drift / FX 三个全局面板可折叠，标题行 ≥44px 并显示关键值摘要；手机上默认走带展开、演化与 FX 折叠；桌面 ≥761px 全部展开、无折叠标题且外观不变；滑杆/下拉等控件保持挂载不丢失状态。
  - 走带在手机吸顶（深色背景、`safe-area-inset-top`、不遮挡内容）；房间栏紧凑换行；音轨卡保留 8 条纵向堆叠，头部操作可换行、控件触控友好；步进钢琴窗在 `.jam-steps-wrap` 内横向滚动并显示手机提示（左右滑动/按住拖动绘制），触屏隐藏键盘快捷键图例；按钮/下拉/滑杆触控区 ≥44px 或等效；360/390/430 宽与横屏无页面级横向溢出，`viewport-fit=cover` 保留缩放。
- **移动端音频修复**：
  - `audio-compat.ts`：`createStereoPannerCompat` 在缺少 `createStereoPanner` 的旧内核降级为单声道 `GainNode`（不因构图失败导致整页无声）；`warmUpAudioContext` 在解锁路径播放 1 帧静音 buffer；`resumeAudioContext` 在超时（默认 1.8 s）后校验 `AudioContext.state`，仍非 `running` 时抛出中文提示「浏览器阻止了音频播放，请再点一次播放按钮重试。」
  - 手势与恢复：首次自动启动除桌面 `pointerdown` 外支持 `touchend`/`click`/`keydown`（触摸 pointerdown 不抢先解锁，工具栏播放键仍走自身 click；`startPlayback` 允许多个并发解锁尝试，避免一次未获手势批准的等待阻塞随后的有效点击/触摸，失败提示仅在引擎仍未播放时显示）；播放中任意触摸/点击以及 `visibilitychange`/`focus` 重新调用 `engine.unlock()` 恢复 `suspended`/`interrupted` 上下文；`JamEngine.getAudioState()` 供 UI 轮询，暂停状态显示「继续声音」条，手机显示静音开关/音量提示；`/daw.html` 的 `AudioEngine.unlock()/play()` 复用同一恢复逻辑并受益于 panner 降级。
  - 兼容约束：不新增运行时依赖；`PROTOCOL_VERSION` 与 DAW `Project/Track/Clip` 契约保持不变。
- **验收**：新增 `jam-mobile-audio` 单测（原生/降级 panner、warm-up/resume 成功/超时/拒绝、engine 新 API）；headless Edge 390×844 移动视口实测无页面级横向溢出、全局面板默认折叠与展开、走带吸顶、触控目标与步进钢琴窗横向滚动/触摸绘制、`/daw.html` 仍正常；浏览器删除 `AudioContext.prototype.createStereoPanner` 后仍可启动播放且无控制台错误；`pnpm typecheck` / `pnpm test` / `pnpm build` 全绿。

### FR-23 体感指挥实时叠加演奏（v3.5）
- **范围与权限**：仅对当前成员**已加入操控**的音高轨（MELODY / CHORDS / BASS）生效；多个已操控音高轨时在面板选择目标轨（体感开启期间锁定）；开启时若走带未播放会自动启动播放；体感演奏**只叠加实时音符、不写入 `SequencerState.patterns`**，不改变任何步进/和弦/贝斯 pattern，也不写房间历史。未加入音高轨时禁用并提示先加入操控。
- **时钟与触发**：步进始终跟随总轨 16 步时钟——`JamEngine.setSensorNoteProvider` 在每个 lookahead 调度步（与 pattern 同拍、暂停/顿音时不采样）调用 provider，最多触发一个目标轨实时音符（时值 2 步、力度 0.82）；provider 在步进时读取传感器快照，最近 260 ms 内有上下挥动（β 方向角速度 ≥28°/s 或平滑垂直线性加速度 ≥1.4 m/s²）才触发，静止即休止；关闭体感后立即清空 provider。
- **音高轴（上下挥/倾斜）**：`SensorGestureTracker` 融合 55% 方向倾斜（β 相对校准中性的角度 / 38°）与 45% 泄漏积分的垂直线性加速度信号；首次方向事件自动取中性，面板「校准中性」可重置；快甩后 160 ms 抑制触发；输出 -1..1 经 `sensorNoteForLane` 映射到当前 `currentJamRoot(state)`、`state.scale`、`SEQUENCER_OCTAVES[targetTrack]` 的调式池（中点为池中点、两端为池首尾），保证只在调内与目标轨八度池内。若方向权限不可用但运动可用，则仅由运动分量控制。
- **侧链轴（左右挥/倾斜）**：融合 55% γ 倾斜与 45% 水平加速度；`sensorSidechainValue(base, sidechain)` 在以当前共享 `state.fx[target]` 为基值的增量上夹在 0..1；默认目标 **Lo-fi**，可选 Wobble / Vinyl；通过 `JamEngine.setLiveFx` 仅作用于本机主控效果（覆盖共享 FX 的本地值），不广播、不写入 `state.fx`；关闭体感/卸载时清除本地覆盖，恢复共享 FX。
- **快速甩动切音色**：仅在体感开启时检测；旋转速率模长 ≥520°/s 或线性加速度模长 ≥26 m/s² 判定快甩，700 ms 冷却；在目标轨音色目录（MELODY / CHORDS / BASS 各自目录顺序）中循环到下一个，通过 `room.updateTrack(targetTrack, { instrument })` 更新共享音色并同步 UI；非新建/只读/房间拒绝时用提示条报告错误。
- **设备与提示**：`sensor-device.ts` 在点击手势内同步调用 `DeviceOrientationEvent.requestPermission()` 与 `DeviceMotionEvent.requestPermission()`（iOS 13+）；开启前检查 `window.isSecureContext`——HTTP 局域网地址直接提示需要 HTTPS 或 localhost（可用 `adb reverse tcp:5173 tcp:5173` 后手机访问 `http://localhost:5173/`，或在安卓 Chrome 把该地址加入 `chrome://flags/#unsafely-treat-insecure-origin-as-secure` 的受信任来源），不再误报“浏览器不支持传感器”；微信/夸克等 WebView 一般不会在 HTTP 或任何情况提供体感 API。授权拒绝、API 不支持或 1.6 s 内无传感器事件时给出中文说明（不影响页面其它功能）。面板实时显示当前采样音符（音名与调式级数）、活动/休止状态、音高与侧链仪表及侧链百分比，提供目标轨/侧链目标/校准中性/开关按钮。
- **验收**：新增 `jam-sensor` 单测（角度回绕、调式池与侧链映射、自动/手动校准、活动锁存与 260 ms 释放、左右侧链不影响音符门、上下加速度改变音高并衰减回中、重力回退/全零加速度回退、快甩阈值与 700 ms 冷却/160 ms 抑制）；`jam-mobile-audio` 覆盖 engine `getAudioState`/`setLiveFx`/`setSensorNoteProvider` 挂钩；浏览器合成 `deviceorientation`/`devicemotion` 事件验证面板读数、目标轨音色依序切换（VIBES→BELLS→MLTRON、冷却内忽略）、校准、开关清理，且开启前后步进/pattern 完全一致（不落盘）；另在清空 MELODY pattern 并静音其余 7 轨后实测：静止 0.9 s 振荡器增量 0，挥动约 1.2 s 增量 24（实时叠加确实发声）且 MELODY pattern 仍为空；`pnpm typecheck` / `pnpm test` / `pnpm build` 全绿。

### FR-24 移动端音频加固与诊断（v3.6）
- **问题**：真机反馈「安卓 Chrome 完全无声；微信/夸克有声音但卡顿；三者体感都显示不支持」。前者需排除手势解锁/自动播放与站点静音并给出可诊断信息；中者来自手机 WebView 的实时音频渲染/调度压力（9 秒和弦卷积混响、仅 120 ms lookahead、主线程停顿后补发一串过期音符）；后者是手机浏览器安全上下文限制（HTTP 来源不提供 DeviceOrientation/DeviceMotion），应明确说明而非误报不支持。
- **解锁顺序**：`audio-compat.ts` 的 `primeAudioContext(ctx)` 在 `new AudioContext()` 后立即同步 `warmUpAudioContext` 并调用 `ctx.resume()`，返回 resume promise；`audio/jam.ts` 的 `unlock()` 在构建 master/各轨/混响图之前先 prime，构图完成后再用 `awaitAudioContextRunning(ctx, earlyResume)` 校验，失败仍抛出中文重试错误。已有图的 `unlock` 与 `probeAudio` 继续走 `resumeAudioContext`。
- **卡顿修复**：
  - `LOOKAHEAD_SECONDS` 从 0.12 s 提到 **0.24 s**（scheduler 间隔仍 25 ms），给手机主线程停顿留余量。
  - 新增 `audio/jam-clock.ts` `recoverLateStepClock(nextStepTime, nextStepIndex, now, stepSeconds, stepCount, tolerance = min(0.12, stepSeconds/2))`：迟到超过容差时按整步向前跳并同步步进索引，只允许最多一步略晚触发，不再把积压的过期步一次性补发；替换原「落后 4 步才跳」逻辑。
  - 手机 UA（`isMobileUserAgent`：Android/iPhone/iPad/iPod/Mobile）下 `capReverbSecondsForMobile` 将卷积混响 IR 长度封顶 `MOBILE_MAX_REVERB_SECONDS = 1.8 s`（`jam.ts` 各轨混响及 `master.ts` 主控混响；和弦 9 s→1.8 s、主控 3.2 s→1.8 s），桌面 UA 与 Node 测试不变。
- **诊断与交互**：
  - 走带新增「试音」按钮（`data-jam-probe`，桌面 32px / 手机 44px）：`JamEngine.probeAudio()` 解锁后用独立 660 Hz 正弦（0.28 s 衰减、0.2 增益）直连 `context.destination`，绕过乐器/主控链，返回 `{state, sampleRate, baseLatency?, outputLatency?, graphReady}`；UI 用 toast 显示「已播放试音（660 Hz）：44100 Hz · 基础延迟 … · 输出延迟 …」或失败状态，便于区分“浏览器/音量没打开”与“合成图无声”。
  - 启动/恢复失败把错误详情保存在 `audioError`，音频提示条显示「音频未启动：…」+「重试」；状态变为 `running` 后自动清除；恢复成功清除。
  - 自动起播手势只在非交互区域（空白、卡片、标题等）或键盘触发；按钮/下拉/输入/标签/`[role=button]`/可编辑区域与步进格不再被自动起播抢占，避免 pointerdown 启动后布局变化把 mouseup/click 的落点移走；提示语相应改为「点按 ▶ 或空白处开始演奏」。
- **体感提示**：`SensorPanel.enableSensor()` 在 `window.isSecureContext === false` 时立即给出 HTTP 局域网说明与 `adb reverse` / Chrome 受信任来源方案（不请求权限、不误报不支持）；已授权后的权限拒绝/API 缺失/1.6 s 无数据提示保持。
- **验收**：`jam-clock` 单测覆盖准时/轻度迟到不跳、长停顿跳整步保相位、环绕索引与自定义容差；`jam-mobile-audio` 增加 prime/await（suspended→running、已 running、阻塞超时）与移动 UA 封顶测试；`jam-audio` 原 25 音色/鼓组/主控常量不变；浏览器（headless Edge，手机 UA 44100 Hz）实测「试音」不启动走带、AudioContext running、toast 报告采样率/延迟，移动 UA 下最大 `createBuffer` 长度从桌面 396900（9 s）降为 88200（2 s 噪声床；混响 IR ≤ 1.8 s），桌面 1440 宽仍为 396900 且布局不变；`context.suspend()` 后出现「继续声音」并可恢复；HTTP 局域网（`isSecureContext=false`）点击体感显示新的安全环境说明；`pnpm typecheck` / `pnpm test`（288 = shared 81 + client 189 + server 18）/ `pnpm build` 全绿。

## 7. 非功能需求

| 编号 | 要求 |
| --- | --- |
| NFR-1 | 200 个音符的片段，拖拽绘制时保持 ≥ 50fps（桌面 Chrome） |
| NFR-2 | 不得新增运行时依赖；不引入状态管理库、不引入新 npm 包 |
| NFR-3 | 编辑器 `destroy()` 后无残留：事件监听、`ResizeObserver`、`requestAnimationFrame`、音频节点全部释放 |
| NFR-4 | 纯函数层（映射、合并、覆盖、力度）必须有 vitest 用例，覆盖率不为 0 |
| NFR-5 | `pnpm typecheck` 零错误；`pnpm test` 全绿 |
| NFR-6 | 渲染尺寸/缩放/滚动换算只能来自 `grid.ts`，不允许出现第二套坐标数学 |

## 8. 代码级集成点

```
ArrangementPage.tsx:327  <PianoRoll {...pianoRollProps} mode="edit" onChange={...} />
                         ↑ 传入的 PianoRoll 由 main.tsx 注入
main.tsx                 PianoRoll={PianoRollView}  →  PianoRoll={DrawBoardView}
```

新增文件：

```
client/src/features/drawboard/DrawBoard.ts        # 命令式编辑器：mount/destroy/setClip/setReadonly/getClip
client/src/features/drawboard/DrawBoardView.tsx   # React 适配，实现 PianoRollProps
client/src/features/drawboard/path.ts             # 纯函数：cellsFromStroke / cellsFromNotes / applyStroke / mergeRuns
client/src/features/drawboard/path.test.ts
client/src/features/drawboard/theme.ts            # 随 TrackColor 的配色
client/src/drawboard-dev.ts                       # 自测页 /drawboard.html
```

改动文件（均为小改）：

```
client/src/main.tsx                               # 注入切换
client/src/features/arrangement/ArrangementPage.tsx  # 可选：编辑器切换开关
client/src/features/arrangement/audio-adapter.ts     # previewNote 限频
```

## 9. 坐标与数据映射

设 `gridUnit = ticksPerGrid(ppq, grid)`，`clip.start` 为片段绝对起点。

> v2.2：编辑面的 `grid` 由「每拍音符数」推导，`grid = 4 × density`（density = 1/2/4），
> 因此 `gridUnit = ppq / density`；片段校验仍按工程网格，density 只会比它更粗，不会更细。

```
指针 x（画布内像素，已减去内容偏移）
  → tickLocal = snapTick(round(x / pxPerTick), gridUnit, "nearest")
  → Note.start = tickLocal                    // 相对片段
指针 y（画布内像素）
  → pitch = yToPitch(y)                        // 半音网格，夹在 lowPitch..highPitch
  → pitch = snapToScale(pitch, key)            // key = 吸附开启时的 Project.key，缺省不吸附
格子序号
  → step = tickLocal / gridUnit
```

- **cells → notes**：按 pitch 分组，把 `step` 连续的格子合并成一段，`duration = 段长 × gridUnit`。
- **notes → cells**：把每个 `Note` 按 `gridUnit` 展开成格子，用于渲染折线（保证只读端与编辑端同形）。
- **笔迹数据（v2.5）**：每完成一笔，把指针轨迹按 `(tick, pitch)` 存进 `Clip.strokes?`（每笔 ≤ 512 点、
  每片段 ≤ 64 笔），`Note[]` 仍是播放真相。渲染优先用存储笔迹——它就是作者的手，和弦天然是并行的多条线；
  没有笔迹的片段（旧数据、随机生成、钢琴窗改动）回退到下面的单声部链反推。
- **折线渲染（回退路径）**：同一段音符画成水平线段；按**单声部链**重组：只有「下一条的起始步 =
  当前链的结束步」且该步只有唯一候选时才连线；和弦处候选多于一条，链自动断开（v2.4）。
- **拖拽预览（v2.6）**：按住拖动时画布显示**实时笔迹**（自由=原始轨迹、直线=两点连线、
  阶梯=量化后的折线、点=圆点、橡皮=红色轨迹），松手才落成音符；此时不预先绘制音符块。

## 10. 验收标准（Definition of Done）

功能：

- [ ] 画一条从左到右上升的线，音符 pitch 单调不减，start 全部对齐网格，duration 均为网格整数倍。
- [ ] 一条 4 格横线 → 合并为 1 个 `Note`，时长 = 4 × 网格。
- [ ] 把提交后的 clip 交给 `cellsFromNotes` 再渲染，形状与提交前视觉一致（误差 ≤ 半个格子）。
- [ ] 橡皮擦过音符 → 该音符整体删除，不产生零长或 < 1 网格的碎片。
- [ ] 撤销/重做覆盖新增、覆盖、擦除三类操作。
- [ ] 只读模式任意交互不产生 `onChange`。
- [ ] 画布内无乐器选择控件；音色切换后同一音轨所有音符使用同一 `InstrumentRef`。
- [ ] 工程设置 key 后，一次笔迹产出的所有 pitch 都落在该调式内；关闭吸附后可写出调外音。
- [ ] 「每拍 1/2/4 个音」切换后，新笔迹落在对应网格（1/4、1/8、1/16），已有音符不变形。
- [ ] 「音符块 / 笔迹 / 叠加」三态可切换，笔迹形状由 `cellsFromNotes` 反推。
- [ ] 鼓轨纵向三段分别产出 36 / 38 / 42（底鼓 / 军鼓 / 踩镲），画布上标注段名。
- [ ] 编辑面按 ▶ 可播出含草稿的工程，扫过光带与音符点亮可见；停止后回到静止。
- [ ] 竖直或接近竖直的一笔只产生一个音符（一次音高跳进），不产生和弦；多笔才叠加成和弦。
- [ ] 和弦（多笔或随机生成）在「笔迹」视图里是并行的多条线，不出现跨音高的乱麻折线。
- [ ] 笔迹随草稿/提交同步：另一端只读看到的线与作者画的一致；橡皮擦掉的笔迹不会残留。

协作：

- [ ] 草稿保存后刷新页面，画布还原；未提交时对方播放听不到本轨。
- [ ] 提交后对方只读形状一致，`revision` 递增。
- [ ] 并发提交返回 `REVISION_CONFLICT`，不产生静默覆盖。
- [ ] 断线重连后画布与房间状态一致（`session:joined` 恢复）。

质量：

- [ ] `pnpm typecheck` 0 error、`pnpm test` 全绿、无新增依赖。
- [ ] 200 音符拖拽 ≥ 50fps。
- [ ] `destroy()` 后无残留监听与 rAF。

## 11. 不做清单

- `Note` 不新增字段；`Clip` 的唯一增量是 v2.5 的 `strokes?`（渲染提示，播放只读 `notes`）；
  `shared/` 的模型增量仅限 `Project.key?` 与 `Clip.strokes?` 两个可选字段。
- 不改协议与服务端；笔迹随 `Clip` 的既有 `track:draft` / `track:commit` 传输，不新增消息类型。
- 不做音频导出（`offline.ts` 已具备能力，留作 v2.1 增强）。
- 不做多轨合并画布、笔刷纹理、压感硬件支持。
- 不复制任何第三方站点的源码、素材、文案与视觉。
- 不做账号体系、云端存储、MIDI 硬件输入。

## 12. 里程碑与责任

| 里程碑 | 目标 | 责任 | 退出标准 |
| --- | --- | --- | --- |
| M0 | 规格与纯函数冻结 | D + A | `path.ts` 测试绿，`PianoRollProps` 用法冻结 |
| M1 | 独立可用（不接房间） | D | `/drawboard.html` 能画、能听、能撤销 |
| M2 | 接入主界面 | D + C + P1 | 选轨 → 画 → 存草稿 → 播放 全链路通 |
| M3 | 协作回归 | F + H | 双浏览器提交/只读/快照一致 |
| M4 | 打磨 | G + H | 移动端可用，200 音符流畅 |

组别定义见 [`docs/team-plan.md`](./team-plan.md) §3。

## 13. 风险

| 风险 | 缓解 |
| --- | --- |
| 出现第二套坐标数学，缩放漂移 | NFR-6，评审时搜索 `pxPerTick` 使用点 |
| 笔迹反推与实际笔画观感不同 | M1 做视觉对比；必要时折线加圆角平滑 |
| 覆盖规则含糊产生音符碎片 | `applyStroke` 先写测试再写实现 |
| 每次 pointermove 都 `onChange` | 拖拽期只本地渲染，`pointerup` 提交一次 |
| 触屏与页面滚动冲突 | `touch-action:none` + 自绘滚动 |

## 14. 变更记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v1 | 2026-12-08 | 初始 5 项目标：DAW 主界面、钢琴窗编辑、只读共享、工程播放、传感器混音（已冻结留档） |
| v2 | 2026-12-12 | 第 2 项编辑面改为画谱板；一轨一音色显式化；新增笔迹↔音符映射与五种工具；其余契约不变 |
| v2.1 | 2026-12-13 | 调式升级为工程级 `Project.key?`（`project:update` 可改），画谱板默认吸附；新增 `INVALID_KEY` 校验码；`Project` 之外契约不变 |
| v2.2 | 2026-12-13 | 横向改为每拍 1/2/4 个音；音符块/笔迹/叠加三态显示；鼓轨三段映射；编辑面试听传输（含草稿）+ 扫过与点亮；随机生成；`PianoRollProps` 追加可选 `instrument` / `transport` |
| v2.3 | 2026-12-13 | 笔迹单声部化：同一步只写一个音（平均音高后吸附），竖直笔迹不再产生和弦；裁剪改为按 tick 边界 |
| v2.4 | 2026-12-13 | 笔迹渲染改为单声部链重组：和弦显示为并行线段，不再出现跨音高的乱麻折线 |
| v2.5 | 2026-12-13 | 笔迹成为数据：`Clip.strokes?`（每笔采样点、随草稿/提交同步），渲染优先用存储笔迹，音符仍是播放真相；`INVALID_STROKE` 校验 |
| v2.6 | 2026-12-13 | 拖拽中的实时预览改为**笔迹本身**（自由/直线/阶梯/点各不相同），音符只在松手后出现 |
| v2.7 | 2026-12-13 | 试听位置与主传输分离（主界面不再跟着播）；无有效快照时主播放必重新取快照（消除残段）；空格改为文档级绑定并屏蔽滚动/按钮激活 |
| v2.8 | 2026-12-13 | 调式预设加入五种中古调式（多利亚/弗里吉亚/利底亚/混合利底亚/洛克里亚）；新建房间默认 C 五声（无门槛、好听） |
| v2.9 | 2026-12-13 | 播放状态按客户端会话独立：`play:request` 的 `play:snapshot` 只回发起者，暂停/继续/停止只作用于自己那一轮；`session:joined` 只恢复自己的 `playback`；主传输与编辑面试听不再被其他成员的播放阻断 |
| v2.10 | 2026-12-13 | 只读成员也可以发起/控制自己的播放（听不是编辑）；编辑、提交、`live:control` 仍限相应权限 |
| v2.11 | 2026-12-18 | 清空演示工作区（v1–v5 存储清除，storage 升到 v6）；示例工程改为 `Dorian Sketch`：8 小节 D 多利亚、104 BPM、四轨 + 草稿旋律 |
| v2.12 | 2026-12-18 | 音色引擎复刻 Draw a song 的合成路径：12 种纯合成音色（piano/guitar/strings/flute/trumpet/marimba/bell/chime/synth/choir/bass/drums）+ 合成鼓组（滤波噪声/扫频）；示例音轨改用新合成音色，旧采样器自动迁移；采样器版本打 tag `backup/sampler-v2.11` |
| v2.13 | 2026-12-18 | 空格在无片段/编辑面收起时控制主播放（打开片段时仍是编辑面试听）；UI 向参考站看齐：中性深色 + 黄色强调、胶囊按钮、大播放键、圆角卡片、统一音色面板；产品决定：节拍风格/加花/Swing/Tap 速度放进后续版本（v3） |
| v2.14 | 2026-12-18 | LICENSE = MIT（根目录 `LICENSE`，`package.json` 标 `license: MIT`，`THIRD_PARTY_NOTICES.md` 登记第三方库/音源/参考项目）；产品决定：触屏行高无需放大 |
| v2.15 | 2026-12-18 | 节拍风格（9 种，含 Busy/Fills/Swing）、Tap 测速、4/8 小节循环开工并实现：`Project.rhythm` + `Project.loopBars` 进入模型/校验/协议/快照；合成鼓组自动演奏节拍；引擎支持循环播放；离线渲染与编辑面试听适配 |
| v2.16 | 2026-12-18 | 新增 FR-15，本地工作台支持通过 URL 分享、校验和还原选中片段 |
| v2.17 | 2026-12-18 | 新增 FR-16：随机乐句生成（乐器画像 + 调式色彩 + 乐句结构 + 原创种子乐句库）；画谱板工具栏改为「风格/密度」下拉 + 随机（不再一键盲抽）；鼓轨 groove 复用节拍表；节拍风格新增 `jazz`（8 分反拍 swing 0.55） |
| v2.18 | 2026-12-18 | 新增 FR-17：参考 modal-16（MIT）的 8 种音色、主控听感链（低通/饱和/混响/磁带抖动/压缩）、示例工程换装与存档迁移；从其他轨推断每小节和弦并让随机生成按和弦重配（贝斯跟根音、arp 用当前和弦、pad 为 voicing）；全局 swing 作用于所有音符轨播放/离线渲染 |
| v3.0 | 2026-12-18 | 新增 FR-18：默认入口改为「MODAL·16 JAM」实时即兴音序器（16 步 × 8 轨、全部 modal-16 音色与效果、初始即演奏、每轨座位加入操控、未占用轨由房间 bar 时钟自动生成/漂移、乐观同步与失败回滚）；原 DAW 工作台移到 `/daw.html`，旧分享链接自动转发；新增 `sequencer` 共享模型与 `jam:*` 协议消息（版本仍为 1） |
| v3.1 | 2026-12-18 | 新增 FR-19：旋律/和弦/贝斯步进由下拉选择改为受调式约束的「步进钢琴窗」（点选 + 手绘，与音序器 16 步对齐，按 Density 抽稀落点，和弦根音自动叠三度五度，调外已存音符仍显示）；音色微调：MonoSynth 类音色单音化 + Fretless/Acid 滑音、电贝斯改用 modal-16 MonoSynth 配方、更适配音序器节奏的 jam 钢琴音色与电平配平 |
| v3.2 | 2026-12-18 | 新增 FR-20：自动演化只在播放中按小节线生效（引擎把未占轨 pattern 变化排队到下一小节、本地房间仅播放时走 bar 时钟、RANDOM 自动轨同拍落点、和声位置始终推进），修复听感比 modal-16 过随机；25 种音色按 Tone.js/modal-16 合成细节重做（部分波 PeriodicWave、fat 堆叠、−24 dB 级联滤波、真 FM/AM、11 分音钢琴），鼓组改经典 808/909 化配方（底鼓低频鼓体 + 短促音高下潜 + 敲击/饱和，去掉 4 kHz 激光扫频） |
| v3.3 | 2026-12-18 | 新增 FR-21：和声/调式变化后，操控中的音高轨保留节奏/力度/调内音，仅将不在新调式与八度池的音符按正常生成算法替换（melody 随机调内音、bass 前五低音池、chords pickChord 重建；空步保持为空）；覆盖 harmonic drift、Key/Scale/和声进行/位置切换与 RANDOM auto 重置和声 |
| v3.4 | 2026-12-22 | 新增 FR-22：移动端界面适配（≤760px 保留纵向堆叠，走带/演化/FX 全局面板可折叠，走带吸顶，房间栏/音轨/步进钢琴窗触控与安全区，桌面不变）；移动端音频修复（手势内同步解锁 + touchend/click、静音 buffer 预热、resume 超时与状态校验、触摸/回到前台自动恢复、缺 createStereoPanner 时单声道降级、暂停恢复条与静音提示） |
| v3.5 | 2026-12-22 | 新增 FR-23：体感指挥实时叠加演奏——仅对已操控音高轨实时叠加不落盘；步进跟随总轨 16 步时钟；上下挥/倾斜在当前调式与轨道八度池采样音符，左右挥/倾斜控制本地侧链（默认 Lo-fi，可切 Wobble/Vinyl，不广播），快速甩动按目录依次切换音色；开启自动校准确认权限与错误提示 |
| v3.6 | 2026-12-22 | 新增 FR-24：移动端音频加固与诊断——`AudioContext` 在手势内先 prime/resume 再构图；lookahead 240 ms + `recoverLateStepClock` 跳过过期步；手机 UA 混响 IR 封顶 1.8 s；走带「试音」直通 660 Hz + 状态/采样率/延迟 toast；启动失败详情条与「重试」；自动起播不抢占控件点击；HTTP 局域网点击体感直接说明安全环境要求（`adb reverse`/Chrome 受信任来源），不再误报不支持 |
