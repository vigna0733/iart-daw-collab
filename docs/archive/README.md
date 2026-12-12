# 历史版本留档（v1）

> 目的：需求升级到 v2（画谱编辑器）时，**v1 的每一条开发线都必须可完整找回**。
> 原则：**分支可以删，tag 不能动。** 留档一律用附注 tag（annotated tag），指向具体 commit，
> 与分支的后续提交完全解耦。

## 1. 留档清单

| tag | commit | 日期 | 内容 |
| --- | --- | --- | --- |
| `archive/v1-main-pianoroll` | `96e6d8b` | 2026-12-08 | v1 基线：main 分支（钢琴窗编辑器 + 协作协议 + 音频引擎） |
| `archive/v1-arrangement-workbench` | `40557da` | 2026-12-11 | v1 集成：排列页 + 房间工作台 + 音频引擎接入（PR #7 分支尖端） |
| `archive/v1-local-collaboration` | `c552a49` | 2026-12-11 | v1 早期：WebSocket 房间与 DAW 工作台的本地协作联调 |
| `archive/v1-performance-sensors` | `f92b816` | 2026-12-11 | v1 表演端：移动端传感器混音（PR #8） |
| `archive/v1-arrangement-workspace` | `227517f` | 2026-12-04 | v1 早期：排列工作区实验线 |
| `archive/pre-drawboard` | `4604beb` | 2026-12-11 | **v2 开工点**：画谱编辑器动工前的最后一版工作台 |

同时保留的同名远端分支（`feat/arrangement-workspace-rebased`、`feat/local-daw-collaboration`、
`feat/performance-sensors`、`feat/arrangement-workspace`）可以继续开发或删除，**不影响**上表留档。

## 2. 取回方式

```bash
# 一次性把 tag 拉到本地
git fetch --tags

# 方式 A：临时检出（只读查看）
git switch --detach archive/v1-main-pianoroll

# 方式 B：开一个独立工作目录，边看边跑，不打断当前分支
git worktree add ../iart-v1 archive/v1-main-pianoroll
cd ../iart-v1 && pnpm install && pnpm dev

# 方式 C：从留档点拉一条新分支继续开发
git switch -c feat/from-v1 archive/v1-arrangement-workbench
```

GitHub 上也可直接在 **Tags → 对应 tag → Download ZIP** 下载任意版本快照，无需本地 git。

## 3. 差异对比

```bash
git diff archive/v1-main-pianoroll archive/pre-drawboard        # v1 基线 → v2 开工点
git log --oneline archive/v1-main-pianoroll..archive/pre-drawboard
git diff archive/pre-drawboard..HEAD -- client/src/features     # 画谱编辑器改了什么
```

## 4. 维护约定

1. **禁止**对 `archive/*` 执行 `git tag -f`、`git push --force` 或删除后重建。
2. 每次需求版本升级（v2 → v3）时，先在本表追加一行，再动代码。
3. 留档 tag 只指向「可运行、可演示」的提交，不从半成品提交打 tag。
4. 若某个实验分支最终被废弃，保留其 tag，分支可删。
5. 需要长期可读的说明文档（如 v1 的分工方案），在 tag 内即为原始快照，无需另存副本，
   避免出现「副本与历史不一致」的第二真相源。
