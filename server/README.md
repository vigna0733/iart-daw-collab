# F 组 · 协作后端

服务端管理房间身份、音轨权限、草稿与提交版本、播放快照和实时混音转发。每个房间在一个 Node.js 进程内按接收顺序处理消息。网络使用 HTTP 和 [ws](https://github.com/websockets/ws)。

## 本地运行

在仓库根目录使用 `package.json` 指定的 pnpm 版本执行。

```sh
pnpm install --frozen-lockfile
pnpm dev:server
pnpm --filter @iart/server test
```

默认监听 `127.0.0.1:8787`。健康检查是 `GET /health`，WebSocket 地址为 `ws://127.0.0.1:8787/ws`。可以用 `IART_SERVER_HOST` 和 `IART_SERVER_PORT` 更改监听地址。房间、令牌、草稿和播放状态目前保存在内存，进程重启会重建状态。

新建 `kind: "jam"` 的房间默认以工厂预设 **Velvet Dusk** 作为初始 `sequencer` 状态（状态名使用建房时填写的房间名）。`POST /rooms` 可带可选 `preset`：`"velvet-dusk"`、`"midnight-chrome"`、`"cobalt-drill"` 或 `"random"`（旧随机生成）；其它值返回 `400 VALIDATION_FAILED`。之后房主仍可修改全局参数或 `jam:randomize`，未认领轨道继续按小节时钟自动演化。详见 [预设说明](../docs/presets.md)。

## HTTP 接口

| 路径 | 请求 | 返回 |
| --- | --- | --- |
| `POST /rooms` | JSON `{ name, userName }` | `{ projectId, token, user, role, editorInvite, viewerInvite }`。建房者是房主。 |
| `POST /rooms/:projectId/join` | JSON `{ invite, userName }` | `{ projectId, token, user, role }`。邀请类型决定成员是编辑者还是查看者。 |
| `POST /rooms/:projectId/performer` | `Authorization: Bearer <编辑者 token>` | `{ projectId, token, user, role }`。表演令牌与原编辑者共享用户 ID，拥有该用户音轨的实时混音权限。 |

建立 WebSocket 后，发送 `{ "v": 1, "type": "session:join", "projectId": "…", "token": "…" }`。服务端从令牌确定用户和角色。`session:joined` 返回 `self`、`role`、`ownerId`、`project`、`drafts`、`playback` 和 `members`。断线后使用同一令牌重新加入。重连时 `playback.positionTick` 表示最近一次播放传输操作的位置，各端按需要同步显示。

## 消息与状态

| 发送 | 回包或广播 | 说明 |
| --- | --- | --- |
| `track:add`、`track:remove`、`track:mix` | `track:added`、`track:removed`、`track:mixed` | 编辑者新增本人的音轨，音轨归属者可删除或修改该轨基础混音。 |
| `track:draft` | `track:draft:saved` | 返回给请求连接。重连时，草稿只发给所属编辑者。 |
| `track:commit` | `track:committed` | 校验权限、内容和 `baseRevision`，生成新版本。可同时提交 `instrument` 和 `effects`。 |
| `project:update` | `project:updated` | 房主修改曲速、拍号和网格。网格变更须通过现有提交及草稿的校验。 |
| `play:request` | `play:snapshot` | 使用 `startTick` 和当时的已提交版本。快照包含音色、基础混音和效果。 |
| `play:pause`、`play:resume`、`play:stop` | `play:state` 或 `play:stopped` | 携带 `snapshotId`，由发起播放的编辑者或房主操作。暂停和继续还携带 `positionTick`。 |
| `live:control` | `live:control` | 需要当前轮次的 `snapshotId`、`trackId`、单调递增的 `seq` 以及 `pan` 或 `volume`。服务端补充 `userId`、`sourceId` 和 `serverTime`。 |
| `ping`、`presence:update` | `pong`、`presence:state` | 检查连接并更新成员选择、光标。 |

建议文档或播放操作带唯一 `requestId`。服务端按令牌缓存最近 32 个成功回包，用原 ID 重试会收到同一结果。广播给其他连接的消息省去请求方的 `requestId`。失败通过 `error` 返回，包括 `REVISION_CONFLICT`。完整字段见 [共享协议](../shared/src/protocol.ts)。

## 前端接线

- **DAW** 已通过 `WebSocketRoomGateway` 接入。运行 `pnpm dev:server` 后，在另一终端运行 `pnpm dev`，打开 Vite 打印的地址，从「协作房间」创建或加入。Vite 将 `/api/collab` 和 `/ws` 转发到本地后端。房主可将房间 ID 与编辑或只读邀请码交给其他浏览器。发起播放的桌面负责出声，其他客户端显示房间播放状态。
- **传感器页面** 用表演令牌加入同一房间，从工程归属和活动快照选择音轨。发送端可继续使用现有的 20 Hz 映射，接收端用 `snapshotId`、`sourceId` 和 `seq` 识别有效帧，再调用 `setTrackMix`。停止、暂停或切换轮次时丢弃旧帧。真机接入时通过 HTTPS 和 WSS 暴露同一服务。

测试使用真实的本地 HTTP 请求和多条 WebSocket 连接，覆盖房间隔离、只读权限、同时编辑不同音轨、版本冲突、请求重试、未提交轨排除、快照恢复及传感器帧过滤。
