# 局域网 HTTPS 与手机登录

> 适用：电脑与手机连接同一 Wi‑Fi/局域网；手机用 Chrome / Safari 打开体感指挥。

## 一条命令准备证书

```powershell
pnpm lan:cert
```

它运行 `scripts/setup-lan-https.ps1`，需要 `openssl`（已找到 `C:\msys64\ucrt64\bin\openssl.exe`、Git 自带 OpenSSL 或 PATH 中的 openssl）。脚本会：

- 在 `.cert/` 生成本地开发 CA：`iart-local-ca.crt` / `iart-local-ca.key`；
- 用该 CA 签发 `iart-lan.crt`（397 天）与 `iart-lan.key`，SAN 自动包含 `localhost`、电脑名、`<电脑名>.local` 及当前所有活动 IPv4（如 `<局域网IP>`、`127.0.0.1`）；
- 把**公钥** CA 复制到 `client/public/iart-local-ca.crt`，供手机下载；
- 把当前 URL 与 CA 信息写到 `.cert/lan-cert.json`。

脚本会打印当前电脑的主 Wi‑Fi 地址、CA 路径与证书指纹。将下面的 `<局域网IP>` 替换为脚本输出的地址：

- 应用：`https://<局域网IP>:5173/`
- 下载 CA：`https://<局域网IP>:5173/iart-local-ca.crt`
- 手机端证书校验指纹（SHA‑256）：以 `pnpm lan:cert` 当次输出或 `.cert/lan-cert.json` 为准。

> `.cert/` 和 `client/public/iart-local-ca.crt` 已写入 `.gitignore`。**`iart-local-ca.key` 是私钥，绝对不能发到公开群、上传或复制到 `client/public`。** 这个 CA 仅用于本地开发；不需要时删除 `.cert/` 并在手机/电脑移除对 `iart Local Dev CA` 的信任即可。

## 启动

在仓库根目录开两个终端：

```powershell
# 终端 1：协作后端（只监听本机回环，经 HTTPS 前端同源代理）
pnpm dev:server

# 终端 2：HTTPS 前端（0.0.0.0:5173 + API/WSS 代理）
pnpm dev:lan:https
```

`pnpm dev:lan:https` 等价于 `vite --mode lan-https`。Vite 配置只在 `lan-https` 模式加载 `.cert/iart-lan.crt` / `iart-lan.key`，并强制绑定 `0.0.0.0:5173`；普通 `pnpm dev` 仍是本地 HTTP，`vite build` 仍是普通生产构建。后端不需要也没有在局域网开放明文 8787 端口，手机只访问 HTTPS 的 5173，由 Vite 代理 `/api/collab` 与 `/ws`（浏览器自动升级为 `wss://`）。

## 手机首次信任本地 CA

浏览器在未信任 CA 时会先报证书警告，需要先安装并信任 **iart Local Dev CA**：

1. 手机与电脑连接同一 Wi‑Fi。
2. 在手机浏览器访问 `https://<局域网IP>:5173/iart-local-ca.crt`（或从电脑传 `client/public/iart-local-ca.crt` 到手机）。首次可能显示“连接不是私密连接”，先临时继续/接受后下载 CA；下载得到的文件名可能叫 `iart-local-ca.crt` 或 `iart-local-ca (1).crt`。
3. **Android（原生 Chrome）**：设置 → 安全/加密与凭据 → 安装证书 → CA 证书 → 选择刚下载的文件；不同品牌路径略有差异。安装后彻底关闭并重开 Chrome，再访问 `https://<局域网IP>:5173/` 应显示安全锁，无警告。
4. **iPhone / iPad（Safari）**：用 Safari 打开 CA 链接 → 允许下载描述文件 → 设置 → 通用 → VPN 与设备管理（或“已下载描述文件”）→ 安装 → 输入锁屏密码 → 再进入 设置 → 通用 → 关于本机 → 证书信任设置 → 对 **iart Local Dev CA** 打开完整信任。
5. 再次打开应用，底部“协作房间”正常创建/加入后，点 ▶ 开始演奏；选中并“加入操控”一条音高轨后开启“体感指挥”，按浏览器提示允许“动作与方向访问”。iOS 的权限请求必须由用户点击触发，Android Chrome 需 HTTPS + 设备方向传感器支持。

验证证书是否为我们的 CA：与脚本打印的 SHA‑256 指纹核对；也可在手机证书详情页核对颁发者 `iart Local Dev CA`。

## 登录与使用

1. 手机访问 `https://<局域网IP>:5173/`（或 `?preset=midnight-chrome` / `?preset=cobalt-drill` 选择预设）。
2. 页面的本地自动演奏模式无需登录；点击空白或 ▶ 解锁音频。
3. 想一起协作：展开“协作房间”，在电脑已有房间里可输入房间 ID + 邀请码；也可以由手机点“创建房间”成为房主（`?preset=` 会随建房请求传给后端）。
4. 页面地址栏应为 HTTPS，没有不安全警告；此时 `window.isSecureContext === true`，才可获取方向/运动传感器。HTTP 地址会继续显示原来的安全上下文提示，这是浏览器限制，不是应用授权失败。

## 排错

- **手机完全打不开**：先确认手机与电脑连的是同一个 Wi‑Fi/热点（不是访客隔离网络）；用 `pnpm lan:cert` 输出或 `ipconfig` 确认当前主机 Wi‑Fi IPv4。在电脑 PowerShell（管理员）添加一条临时放行规则：`New-NetFirewallRule -DisplayName "iart LAN HTTPS 5173" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Any`；首次启动 Node/Vite 时也可能弹出 Windows 安全警报，请允许访问。演示结束可用 `Remove-NetFirewallRule -DisplayName "iart LAN HTTPS 5173"` 删除规则。添加防火墙规则需要管理员权限；若 Wi‑Fi 开启客户端隔离，请换用同一手机热点或联系网络管理员。
- **证书警告 / `ERR_CERT_AUTHORITY_INVALID`**：CA 没有安装到手机受信任根，或安装后未启用“完整信任”；核对证书指纹。仅点击“继续前往”不等于安全上下文，传感器未必解锁。
- **`ERR_CERT_COMMON_NAME_INVALID`**：换了 Wi‑Fi/电脑 IP 变化；重新运行 `pnpm lan:cert` 更新含新 IP 的服务器证书（CA 保持原样，无需重装），再使用新地址。Vite 正在运行时可在生成后重启 HTTPS 进程。
- **端口被占用**：`lan-https` 使用 `strictPort`，会直接报 5173 占用而不是悄悄换端口；关闭旧的 Vite / 5173 监听后重试。
- **能开网页但协作/WSS 失败**：确认第一个终端 `pnpm dev:server` 正在运行（8787，仅回环）；手机访问的是 5173 HTTPS 而不是 8787 明文；检查 Vite 代理 `/api/collab` 与 `/ws` 是否 404/502。
- **HTTPS 可以但体感无反应**：HTTP/未受信任证书下浏览器不会放出传感器；部分 Android WebView/内置浏览器（微信、夸克等）不提供 DeviceOrientation/DeviceMotion，请用 Chrome；iOS 需手动授权；桌面无陀螺仪。可用“试音”检查音频是否已解锁。
- **想撤销信任**：Android 在“受信任的凭据/用户凭据”移除；iOS 在描述文件中移除；电脑删除 `.cert/`。运行 `pnpm lan:cert -Force`（或 `scripts/setup-lan-https.ps1 -Force`）会生成全新 CA，旧证书需重新安装。

## 开发者验证记录

2026‑12‑25 在当前电脑实际启动并验证：

- Vite `lan-https`：`0.0.0.0:5173` 监听；后端 `127.0.0.1:8787` 监听；
- 使用 `.cert/iart-local-ca.crt` 作为信任根，对 `https://<局域网IP>:5173/`、`https://localhost:5173/` 与 `<电脑名>.local` 地址的 HTTPS 请求均返回 200；
- `https://<局域网IP>:5173/api/collab/rooms` 成功创建 jam 房间（201）；
- `wss://<局域网IP>:5173/ws` 以 `rejectUnauthorized: true` 校验证书后 `session:joined` 成功，状态 `roomKind=jam`、`bpm=84`；
- CA 文件经 HTTPS 下载与 `client/public/iart-local-ca.crt` 字节一致。

真实手机是否可达取决于同一局域网路由/隔离与 Windows 防火墙；本机验证不等同于真机传感器验收。
