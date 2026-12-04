# @iart/client

前端工程包含 Web Audio 音频引擎、[模块 2 DAW 编排工作台](src/features/arrangement/README.md)和音频自测页。

## 运行

```bash
pnpm install
pnpm dev
# http://127.0.0.1:5173
```

`pnpm dev` 会先构建 `@iart/shared`，再启动 Vite。首次点击「播放」才会创建 `AudioContext`（浏览器自动播放策略要求用户手势）。

根路径打开 DAW 工作台，`/audio-demo.html` 打开独立音频自测页。

## 音频引擎 API

```ts
const engine = createAudioEngine();
engine.loadSnapshot(snapshot);       // 替换播放计划并停止
await engine.play(0);                // 从 tick 开始
engine.pause();
engine.seek(3840);
engine.stop();

engine.setTrackMix(trackId, { volume: 0.6, pan: -0.3 }); // 20Hz 调用安全
await engine.previewNote(trackId, 60, 100);

engine.onPosition((tick) => { /* 更新播放指针 */ });
engine.onEnded(() => { /* 回到起点 */ });
```

实现细节：

- **lookahead 调度**：每 25ms 扫描未来 120ms 的事件，按 `AudioContext.currentTime` 排程，避免 `setTimeout` 抖动。
- **tick 为唯一位置单位**：只在调度边界转换成秒，换算全部来自 `@iart/shared`。
- **每轨一条通道**：`PolySynth → Gain → StereoPanner → master → limiter`。
- **参数平滑**：音量/声相使用 `setTargetAtTime`（30ms），传感器 20Hz 更新不会产生阶跃。
- **快照不可变**：播放计划来自 `PlaybackSnapshot`，播放中编辑工程不会改变当前声音。
- **声部上限**：每轨默认 32 个复音，超出时淘汰最老的声部。

## 目录

```
src/audio/
  engine.ts     WebAudioEngine：transport、快照加载、调度循环
  scheduler.ts  快照 → 绝对 tick 事件、lookahead 窗口（纯函数，有测试）
  synth.ts      SynthVoice / PolySynth
  channel.ts    TrackChannel：增益、声相、平滑
  presets.ts    内置合成器预设
  offline.ts    OfflineAudioContext 离线渲染
  types.ts      AudioEngine / InstrumentAdapter 接口
src/demo.ts     两小节演示工程
src/main.ts     E 阶段自测页（非正式 UI）
```

## 测试

```bash
pnpm --filter @iart/client test
pnpm --filter @iart/client typecheck
```

目前覆盖调度事件生成/裁剪、lookahead 窗口、混音参数钳制、预设回退。真实音频链路通过自测页人工验收（播放/暂停/定位/音量/声相/试听）。

## 未实现 / 下一步

- `InstrumentAdapter` 的采样器实现（`smplr` / `spessasynth`），目前 `kind: "sampler"` 会回退到合成器预设；
- 独奏（solo）与静音（mute）在引擎侧的全局计算；
- 导出 `.wav`（`renderSnapshotToBuffer` 已有基础）；
- 与 F 组的 `play:snapshot` 消息对接；
- 音频链路的自动化测试（OfflineAudioContext 渲染 + RMS 断言）。
