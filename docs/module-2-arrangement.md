# 模块 2 · DAW 主界面交接

## 本地运行

使用根目录 `package.json` 指定的 pnpm 版本，在仓库根目录运行。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

通过 Vite 打印的地址打开 `Dorian Sketch`：104 BPM、8 小节 D 多利亚，`Dorian Kit` / `Dorian Bass` / `Dorian Keys` 已提交，`Dorian Lead` 初始只有草稿。`Dorian Keys` 已解锁为可编辑（开发测试用）。示例草稿和提交版本保存在当前浏览器（`iart:night-signals:arrangement-v6`）；v1–v5 的旧演示工作区会在读入时被清除，直接回到新的 D 多利亚示例。`/audio-demo.html` 是 E 组音频自测页，`/drawboard.html` 是画谱板自测页，`/pianoroll.html` 是 v1 钢琴窗自测页。

```sh
pnpm typecheck
pnpm test
pnpm build
```

`client/src/main.tsx` 是演示入口。根目录的启动命令先构建 `@iart/shared` 再启动客户端。构建产物位于 `client/dist/`。

## 实现逻辑

1. **项目状态。** 工作台订阅 `RoomGateway.getProject()` 和 `subscribe()`。字段沿用 `@iart/shared` 的 `Project` 和 `Track`，界面附加成员名、颜色、权限和最少显示小节数。自己编辑 `TrackDraft.content`，他人只读取已提交的 `Track.content`。当前选择用音轨和片段 ID 标识。
2. **编排。** `ticksPerBar`、`ticksPerGrid` 和 `snapTick` 驱动标尺及吸附。拖动期间只更新预览，释放时进行 `validateClip` 检查并保存草稿。同轨片段在移动和缩放时避开重叠，缩短时保留片段内的音符。方向键移动片段，`Shift` 加方向键调整长度。切换网格时，演示房间验证现有提交和草稿。有冲突时保留原网格并显示提示。
3. **提交。** `commitTrack` 返回确认后的正式 `Track`，主界面显示该音轨的版本号。演示房间提交前验证草稿的 `baseRevision` 及内容。正式房间通过 `track:committed` 更新已提交视图。
4. **传输。** 从停止状态点击播放时，先解锁浏览器音频，再把当前指针 tick 传给 `requestPlayback(startTick)`。返回的 `PlaybackSnapshot` 包含各已提交轨的音色、基础混音和每轨效果，音频引擎根据快照片段计算播放终点。暂停后继续沿用本轮快照。位置由适配器的 `onPosition` 返回，工作台用它更新读数和指针。
5. **音色与混音。** 编辑器通道条读取 `Track.instrument`、`Track.mixer` 和 `Track.effects`。混音改动走 `updateTrackSettings()` 后把完整 `MixerState` 推给所有播放通道；换音色调用 `setTrackInstrument()`，保留该轨音量/声相/效果并从当前 tick 继续；效果滑块调用 `setTrackEffects()` 实时更新合唱、延迟和混响。只读音轨锁定音色与效果，音量/声相作为本地监听仍可调整。
6. **钢琴窗试听。** 钢琴窗左侧是带 C 八度标签的键盘槽（`KEYBOARD_WIDTH`），点击或按住滑过琴键会试听该音高，工具栏显示指针所在音高。左键创建音符、抓取音符和拖动换音高时同样试听目标音；同一音高在连续拖动中只触发一次。试听统一走 `AudioEnginePort.previewNote(trackId, pitch, velocity, instrument)`：通道不存在时按传入的 `Track.instrument` 创建，所以尚未进入播放快照的草稿轨也用自己的音色；通道已存在则沿用当前音色，不重建通道。

## 接口与汇总方式

工作台接口在 `client/src/features/arrangement/contracts.ts`。真实房间适配器负责在这些接口和 `@iart/shared` 的 WebSocket 消息之间转换。

| 对接模块 | 接口 | 接入方式 |
| --- | --- | --- |
| **模块 1 时间核心** | `ticksPerBeat`、`ticksPerBar`、`ticksPerGrid`、`snapTick`、`tickToBarBeat`、`ticksToSeconds` | 已作为 workspace 依赖直接调用。`Clip.start` 和 `Note.start` 分别相对工程和片段。长度字段为 `duration`，单位是 tick。 |
| **模块 3 钢琴窗** | `PianoRollProps` 的 `clip`、`timing`、`color`、`mode`、`onChange`、`onPreview` | 已通过 `PianoRollView.tsx` 注入 D 组画布编辑器。`onChange` 只存在于 `edit` 模式。音符和试听力度使用 MIDI `0–127`。钢琴窗自带的左侧键盘与「创建/拖动即试听」都通过 `onPreview` 回调到 C。 |
| **模块 4 音频** | `AudioEnginePort.unlock`、`loadSnapshot`、`play`、`pause`、`stop`、`seek`、`onPosition`、`setTrackMix`、`setTrackInstrument`、`setTrackEffects`、`previewNote` | `loadSnapshot` 接收 `PlaybackSnapshot`。适配器将引擎的 tick 和结束事件合成为 `{ tick, state }`，并通过 `onPosition` 返回取消订阅函数。混音音量为 `0–1`，声相为 `−1` 到 `1`。换音色保留混音与效果；效果为 `TrackEffects` 的完整对象。`previewNote` 的第 4 个可选参数是音色，只在通道尚未建立时生效。 |
| **模块 5 房间** | `RoomGateway.getProject`、`subscribe`、`setTiming`、`saveClip`、`commitTrack`、`requestPlayback`、`updateTrackSettings` | 演示房间 `createDemoRoom()` 已实现本地草稿/提交/版本/只读。`updateTrackSettings` 可携带混音、`instrument` 和 `effects`；只读音轨仅允许混音。状态更新前保持 `getProject()` 的返回引用稳定。提交携带原 `baseRevision`，版本冲突后保留草稿。正式房间替换为 F 组的 `requestId` + `play:snapshot` 和 `project:update`。 |
| **模块 6 表演端** | `live:control`、`AudioEnginePort.setTrackMix` | 正式音频适配器通过播放会话接收传感器帧，并叠加到基础混音。共享协议当前提供 `trackId` 和 `seq`，本轮会话归属由房间与音频模块约定。 |
| **模块 7 页面挂载** | `ArrangementPage({ room, audio, PianoRoll })` | 房间加载后挂载工作台。按 `roomId` 设置 React `key`，切房时清理订阅与播放。 |

```tsx
<ArrangementPage
  key={roomId}
  room={roomGateway}
  audio={audioEngine}
  PianoRoll={PianoRollEditor}
/>
```

工作台通过 `audio-adapter.ts` 接入 E 组音频引擎，通过 `PianoRollView.tsx` 注入 D 组钢琴窗。`RoomWorkbench.tsx` 切换本地演示与协作房间，`websocket-room.ts` 对接 F 组协议。`src/demo/` 保留本地房间和种子工程。独立五轨音频自测入口为 `/audio-demo.html`，钢琴窗自测入口为 `/pianoroll.html`。

## 验收

- 播放初始示例，快照有三轨。播放中提交 `Blue Vibes`，本轮继续播放原快照。停止后再次播放，快照有四轨。
- 打开 `Comp Piano` 的片段，确认只读标记、试听和编辑限制。移动本人的片段时，确认边界和音符采用同一套 tick 网格。
- 在钢琴窗点左侧琴键、点空白格创建音符、把音符拖到别的音高，确认每次都能听到目标音高，工具栏读数和听到的音一致。
- 在有十六分音符的示例中尝试改用八分网格，确认界面提示冲突且原网格保留。
- 播放中把 `Brush Kit` 换成钢琴音色，确认从当前 tick 继续；展开效果调整合唱/延迟/混响，确认实时生效且刷新后保留。`Comp Piano` 为只读，音色和效果应禁用，音量和声相仍可调。
- 协作房间使用 `pnpm dev:server` 加 `pnpm dev` 启动。用两个独立浏览器会话验证建房和加入、草稿隔离、只读、提交和快照广播。播放中的音色与效果按快照锁定，实时混音使用表演端帧。
- 手机表演页面和移动端真机验收待接入。服务端消息与角色见 [F 组协作后端](../server/README.md)。
