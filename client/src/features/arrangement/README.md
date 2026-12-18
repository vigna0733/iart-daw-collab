# 模块 2 · DAW 主界面

模块 2 负责工程编排工作台。使用者可以在时间轴上编排音轨和片段，进入钢琴窗编辑或查看，在同一界面提交音轨、控制工程播放、切换音色并调节混音与效果。

> 工作台接入了共享模型、画谱板编辑器、E 组音频引擎和 F 组 WebSocket 房间。单浏览器可运行 `Dorian Sketch` 演示，协作房间使用独立的本地后端。[音频引擎说明](../../../README.md) · [协作后端](../../../../server/README.md)

## 功能

| 区域 | 支持的操作 |
| --- | --- |
| 时间轴 | 按小节和拍绘制标尺，支持缩放、定位和跟随播放指针。 |
| 传输控制 | 播放、暂停、继续、停止和回到开头。支持设置 BPM、拍号及吸附网格。 |
| 音轨与片段 | 新增和删除音轨，调节音量、声相、静音及独奏。创建、移动和缩放片段，并打开钢琴窗。 |
| 音色与效果 | 在编辑器通道条切换采样器/合成器音色，调整合唱、延迟和混响。换音色保留当前混音与效果，播放中从当前 tick 继续。 |
| 草稿与共享 | 编辑本人的草稿，提交后生成新版本。通过只读入口查看同伴的已提交片段。 |
| 工程播放 | 请求包含已提交内容的播放快照。播放期间提交的新版从下一轮生效。 |

## 运行与验收

在仓库根目录使用 `package.json` 指定的 pnpm 版本运行。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开终端打印的本地地址。演示工程 `Dorian Sketch`（8 小节 D 多利亚）用本地房间、画谱板编辑器和 E 组 Web Audio 引擎运行，草稿及提交版本存储在当前浏览器。访问 `/audio-demo.html` 可单独验收引擎，访问 `/drawboard.html` 可单独验收画谱板，`/pianoroll.html` 保留 v1 钢琴窗自测。

1. 点击 **播放**，确认初始快照包含三条已提交音轨，并观察播放指针。暂停后点击继续，确认从暂停位置恢复。
2. 在播放中选中 `Blue Vibes` 并提交。确认本轮仍显示三轨。停止并重新播放，确认快照变为四轨。
3. 打开 `Dorian Keys` 的片段，确认可以编辑、删除和提交（开发阶段已解锁；其他只读音轨仍受限制）。
4. 选中自己的片段后拖动或缩放，确认位置和长度按网格吸附。有十六分音符时尝试切换到八分网格，确认界面提示冲突并保留原网格。
5. 在通道条把 `Dorian Kit` 换成钢琴音色，播放中确认从当前 tick 继续；展开「效果」调整合唱/延迟/混响，确认声音变化且刷新后保留。只读音轨只能调音量与声相。

```sh
pnpm typecheck
pnpm test
pnpm build
```

## 实现与接口

音乐时间统一使用整数 tick。`Clip.start` 相对于工程，`Note.start` 相对于片段，长度使用 `duration`。时间轴、钢琴窗和播放调度均使用共享模型的 PPQ、网格及时间换算。编辑写入 `TrackDraft.content`，只读查看使用已提交的 `Track.content`。[共享模型契约](../../../../shared/README.md)

从停止状态发起播放时，工作台把指针位置传给 `requestPlayback(startTick)`。返回的 `PlaybackSnapshot` 锁定本轮的音轨版本、音色、基础混音和每轨效果。音频适配器把它交给引擎，并通过 `onPosition` 向界面提供当前 tick 和播放状态。静音/独奏和效果由引擎在通道上计算，工作台只推送完整 `MixerState`。

`ChannelStrip.tsx` 通过 `RoomGateway.updateTrackSettings()` 更新音色、音量、声相和效果。本地演示即时应用音色和效果，协作房间将它们随音轨提交并在下一轮快照中生效。协作房间的基础混音由音轨负责人更新，并通过服务端广播。

| 对接模块 | 模块 2 使用的接口 |
| --- | --- |
| 音乐模型与时间核心 | 从 `@iart/shared` 调用 `ticksPerBar`、`ticksPerGrid`、`snapTick`、`ticksToSeconds` 和 `validateClip`。 |
| 钢琴窗 | `PianoRollProps` 提供 `clip`、`timing`、`mode` 和 `onPreview`。编辑模式通过 `onChange` 回传修改，音符和试听力度使用 MIDI `0–127`。钢琴窗左侧的键盘与「创建/拖动即试听」都通过 `onPreview` 回调。 |
| 音频引擎 | `AudioEnginePort` 提供 `unlock`、`loadSnapshot`、`play`、`pause`、`stop`、`seek`、`onPosition`、`setTrackMix`、`setTrackInstrument`、`setTrackEffects` 和 `previewNote`；`previewNote` 的最后一个可选参数是音色，只在通道尚未建立时生效。 |
| 协作房间 | `RoomGateway` 提供 `getProject`、`subscribe`、`setTiming`、`saveClip`、`commitTrack`、`requestPlayback(startTick)`；`updateTrackSettings` 接受混音、音色和效果。 |

## 当前集成状态

主界面入口为 `client/src/features/arrangement/ArrangementPage.tsx`，接口定义在同目录的 `contracts.ts`。`Timeline.tsx` 管理编排，`Transport.tsx` 管理传输控件。演示依赖位于 `client/src/demo/`，房间适配器的回归测试位于 `client/test/demo-room.test.ts`。

1. **已接入**：`client/src/main.tsx` 挂载 `ArrangementPage({ room, audio, PianoRoll })`，切换工程时按 `roomId` 重建页面。
2. **已接入**：`PianoRollView.tsx` 把 D 组画布编辑器注入 `PianoRoll` 插槽；`audio-adapter.ts` 驱动 E 组 `createAudioEngine()`，把 tick 和结束事件转换成 `{ tick, state }`。[音频引擎接口](../../../README.md#音频引擎-api)
3. `ChannelStrip.tsx` 提供内置音色、音量、声相和每轨效果。
4. `RoomWorkbench.tsx` 在协作房间注入 `WebSocketRoomGateway`。提交携带 `baseRevision`，播放请求与 `play:snapshot` 按 `requestId` 对应。双浏览器已验证草稿隔离、只读共享和快照版本。[联调说明](../../../../docs/module-2-arrangement.md)
