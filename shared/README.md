# @iart/shared

全项目共用的音乐数据模型、时间换算、校验与 WebSocket 协议类型。无运行时依赖。

> Owner：B 组（协议部分与 F 组共管）。修改类型或语义前先看 `docs/team-plan.md` 的契约冻结表。

## 核心约定

| 约定 | 说明 |
| --- | --- |
| tick | 所有位置/长度用整数 tick，PPQ = 960；秒只在音频边界出现 |
| Clip.start | 相对工程时间轴的绝对 tick |
| Note.start | 相对所属 Clip 的 tick |
| 最小单位 | `grid`（1/4、1/8、1/16、1/32），音符长度必须是其整数倍 |
| 提交 | `Track.content` 只存**已提交**内容；草稿在 `TrackDraft` |
| revision | 从 0 开始，0 表示从未提交；每次提交 +1 |
| effects | 每轨 chorus/delay/reverb，范围在 `shared/src/validation.ts` 校验 |
| key（v2.1 / v2.8） | `Project.key?` = `{ root: 0–11, mode }`；`mode` 取 `major/minor/pentatonic/blues` 与五种中古调式 `dorian/phrygian/lydian/mixolydian/locrian`；缺省 = 自由半音。`project:update` 可改，`null` 清除。新建房间默认 `{ root: 0, mode: "pentatonic" }` |
| strokes（v2.5） | `Clip.strokes?` 是绘制提示：每笔采样点 `{ tick, pitch }`（可小数），上限 64 笔 × 512 点；**不参与播放**，音符仍是唯一真相 |
| rhythm（v2.15 / v2.17） | `Project.rhythm?` = `{ style, busy, fills, swing }`；`style` 取 `none/pop/hiphop/rock/house/lofi/jazz/reggaeton/trap/bhangra`（`jazz` 为 v2.17 新增），`swing` 0–0.6（原风格摆反拍十六分，`jazz` 摆反拍八分，见 `beatSwingOffset`）；缺省 = 无自动节拍。`project:update` 可改，`null` 清除。新建房间默认 `{ style: "pop", busy: false, fills: true, swing: 0 }` |
| loopBars（v2.15） | `Project.loopBars?` = 4 或 8（循环前 4/8 小节直到停止）；缺省 = 从头播放到末尾一次。`PlaybackSnapshot` 会拷贝 `rhythm` 与 `loopBars` |
| 快照 | `PlaybackSnapshot` 只包含 revision > 0 的音轨，且深拷贝、不可变 |
| 实时控制 | `live:control` 是临时消息，不进入工程历史 |
| sequencer（v3.0） | 实时音序器房间（`kind: "jam"`）的权威状态：16 步 × 8 轨 pattern、每轨电平/密度/LP/混响/延迟/展开、鼓总线、乐器、全局 FX、漂移设置与每轨座位 `seats`；与 DAW 的 `Project/Track/Clip` 完全独立；`jam:*` 消息在版本 1 协议上追加，缺省房间仍为 `"daw"` |
| factory preset（v3.7） | `JAM_PRESETS` / `createJamPresetState()` 定义手工编写的完整 `SequencerState`；`velvet-dusk`（84 BPM、D Dorian、`RHODES/PAD/ELECTRIC`）为默认，`midnight-chrome`（140 BPM、C Aeolian、`BELLS/CHOIR/SUB`）为暗色半拍 Trap，`cobalt-drill`（128 BPM、D Phrygian、`KALIMBA/SWPAD/FRETLESS`）为滑音低音 Drill；每次返回独立副本 |

## 模块

```
src/model.ts       类型、工厂、commitTrack、createPlaybackSnapshot、cloneContent/cloneStrokes
src/scale.ts       MusicalKey、音阶集合、吸附、标签与选择值解析
src/time.ts        tick ↔ 秒 / 拍 / 小节，网格换算，吸附
src/validation.ts  运行时校验（稳定错误码 + JSON path；含 INVALID_KEY / INVALID_STROKE）
src/sequencer.ts   v3 实时音序器模型：SequencerState、scale/音符/和弦工具、modal-16 生成/漂移/随机、步进钢琴窗手绘 `applySequencerDraw` / `sequencerDrawStride`、patch、validateSequencerState、权限
src/jam-presets.ts 工厂预设：JAM_PRESETS、createJamPresetState（Velvet Dusk / Midnight Chrome / Cobalt Drill 的手写 pattern、音色、混音与演化设置）
src/protocol.ts    WS 客户端/服务端消息联合类型与守卫（project:update 带可选 key；jam:join/leave/track/global/randomize/state）
```

## 用法

```ts
import {
  createProject,
  createTrack,
  createClip,
  createNote,
  commitTrack,
  createPlaybackSnapshot,
  ticksToSeconds,
  validateProject
} from "@iart/shared";

const note = createNote({ pitch: 60, start: 0, duration: 240 });
const clip = createClip({ name: "Lead", start: 0, duration: 1920, notes: [note] });
const track = createTrack({ name: "Lead", ownerId: "user_1", content: { clips: [clip] } });
const project = createProject({ name: "Demo", tracks: [track] });

const committed = commitTrack(track, track.content, "user_1");
const snapshot = createPlaybackSnapshot(
  { ...project, tracks: [committed] },
  "viewer_1"
);

ticksToSeconds(960, project.bpm, project.ppq); // 0.5s at 120 BPM
validateProject({ ...project, tracks: [committed] }); // { ok: true, errors: [] }
```

## 不变量（测试覆盖）

- 音符 `duration` 必须是 `ticksPerGrid(ppq, grid)` 的整数倍；
- 默认要求 `start` 也对齐网格；导入非量化 MIDI 时传 `requireStartAligned: false`；
- 音符不得超出所在 Clip；
- 同一 TrackContent 内 Clip/Note id 唯一；同一 Project 内 Track id 唯一；
- revision 0 的音轨不得有 `committedAt/committedBy`；revision > 0 必须有 `committedAt`；
- 快照只能引用 revision > 0 的音轨，且修改源工程不影响已生成的快照；
- `Project.key` 存在时 `root ∈ 0…11` 且 `mode` 属于枚举（否则 `INVALID_KEY`）；
- `Clip.strokes` 存在时：id 唯一、tool ∈ free|line|steps|dots、点数 1–512、`tick ∈ [0, clip.duration]`、`pitch ∈ [0, 127]`（否则 `INVALID_STROKE` / `OUT_OF_RANGE`）；
- `cloneContent` / `cloneStrokes` 深拷贝笔迹，快照与编辑器不共享数组。
- `validateSequencerState`：8 条轨 × 16 步完整存在；`level/density/vel/fx ∈ 0…1`，`lpVal/revVal/dlyVal/spreadVal ∈ 0…100`；`bpm ∈ 50…160`、`key ∈ 0…11`、调式/乐器/进行/随机范围枚举；音高 MIDI 24–108、旋律/贝斯每步至多 1 个音、和弦至多 4 个音且不重复、鼓轨不带音；激活的旋律/和弦/贝斯步必须有音；座位为 `null` 或用户 id；`advanceSequencerBar` 只改未占用轨、占用轨与冻结状态下不改 pattern。
- 步进手绘（v3.1）：`applySequencerDraw(track, state, steps, points, { toggle? })` 不修改传入数组；音高吸附到 `sequencerScaleNotes(currentJamRoot(state), state.scale, SEQUENCER_OCTAVES[track])`；跨列线性插值；按 `sequencerDrawStride(track, density)`（4 / 2 / 1 步）抽稀内部落点并始终保留笔触首尾；`toggle:true` 时再次点击已激活音/根音会清空该步；和弦写入 `sequencerChordFromRoot`（根音+三度+五度）。
- 演化（v3.2）：`createSequencerState` 的生成与 `advanceSequencerBar` 的 pattern drift（melody 5 次 / chords 4 次 / bass 2–3 次 / hihat 4 次 / 其余鼓 2 次）及 harmonic drift 与 modal-16 同公式；和声漂移到点时即使所有音高轨均有座位也会推进 `harmonicPosition`（只对 `seats[track] === null` 的音高轨重掷音符）；客户端引擎负责把未占轨的 pattern 变化延后到下一小节线，已占轨即时生效。
- 操控轨调外音修复（v3.3）：`advanceSequencerBar` / `driftSequencerHarmonic` / `patchSequencerGlobal`（Key/Scale/和声进行/位置改动）/ `randomizeSequencer` 重置和声位置时，对 `seats[track] !== null` 的音高轨保留 `active`、`vel`、清空步与调内音，仅将不在新调式与 `SEQUENCER_OCTAVES[track]` 池内的非空音符按正常生成池替换：melody 用全池随机、bass 用前五个低音池、chords 只要含调外音就整步用 `pickChord` 重建；未占轨仍全量重掷。

## 脚本

```bash
pnpm --filter @iart/shared test
pnpm --filter @iart/shared typecheck
pnpm --filter @iart/shared build
```

## 协议要点

- `session:join` 携带房间 ID 和服务端签发的 `token`。`session:joined` 返回用户、角色、房主 ID、工程、私有草稿、在线成员和当前播放状态。
- `project:update` 仅房主可发：`bpm / timeSignature / grid` 可选，`key` 可选（`null` 表示清除为自由半音），`rhythm` 可选（`null` 清除自动节拍），`loopBars` 可选（`null` 取消循环）；广播 `project:updated`（带 `key / rhythm / loopBars`）。非法值返回 `VALIDATION_FAILED`（校验码 `INVALID_KEY` / `INVALID_RHYTHM` / `INVALID_LOOP_BARS`）。
- `track:draft` 返回私有 `track:draft:saved`。`track:commit` 校验 `baseRevision` 后广播 `track:committed`，冲突返回 `REVISION_CONFLICT`。
- `track:commit` 可带可选 `instrument` / `effects`，用于提交音色或效果变更；`track:committed` 会带回它们
- `track:add`、`track:remove`、`track:mix` 分别产生 `track:added`、`track:removed`、`track:mixed`。
- `play:request` 为**发起连接的会话**生成一轮 `play:snapshot`，只回给发起者（不广播）。任何已加入会话（含只读成员）都可以播放；暂停、继续和停止携带 `snapshotId`，只作用于该会话自己的那一轮，也只回给发起者；`session:joined` 恢复的 `playback` 是加入者自己的一轮（v2.9/v2.10 起各用户播放/暂停互不干涉）。
- 在线房间的 `live:control` 需要 `snapshotId` 和单调递增的 `seq`，服务端按 `snapshotId` 找到正在播放该快照的会话并转发，其他轮次不受影响。实时混音独立于文档提交。
- 操作可附 `requestId` 以匹配回包，广播给其他连接时省去请求方的 ID。
- 所有消息带 `v: 1`；错误统一为 `error` + `ProtocolErrorCode`

以上是 C/F 本地联调契约，房间身份和传感器接入字段需要 B/F/G 确认。详细字段见 [`src/protocol.ts`](src/protocol.ts)，令牌签发和运行方式见 [服务端说明](../server/README.md)。
