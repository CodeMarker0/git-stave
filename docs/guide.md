# Git Stave 使用指南

[中文首页](../README.zh-CN.md) · [安装扩展](https://marketplace.visualstudio.com/items?itemName=codemarker0.git-stave) · [写入与恢复](#写入与恢复) · [开发与验收](#开发与验收) · [English](guide.en.md)

## 安装和启动

使用 VS Code 1.96 或更高版本。在扩展视图中搜索 `@id:codemarker0.git-stave`，或在终端运行以下命令。

```sh
code --install-extension codemarker0.git-stave
```

离线安装时，在扩展视图的「…」菜单选择「从 VSIX 安装」，也可运行 `code --install-extension ./git-stave.vsix`。从源码构建 VSIX 的步骤见[开发与验收](#开发与验收)。

首次使用时，Git Stave 欢迎页会引导你打开提交图、查找提交和查看代码改动。若已在 VS Code 中关闭 `workbench.welcomePage.walkthroughs.openOnInstall`，欢迎页不会自动打开。

打开受信任的 Git 仓库，点击底部状态栏左侧的 **Git Stave** 即可打开提交图。再次点击可返回同一标签页。你也可以从命令面板执行 **Git Stave: 打开提交图**，或点击源代码管理工具栏中的提交图图标。未受信任的工作区无法运行 Git 命令。

界面跟随 VS Code 的显示语言。中文语言包使用简体中文，其他语言使用英文。切换时请在命令面板运行 `Configure Display Language`，按提示重新启动 VS Code。提交消息、文件内容和 Git 自身的诊断输出保留原文。

扩展调用工作区所在环境的 Git，建议使用 Git 2.41 或更高版本。在 WSL 或 SSH 窗口中，请把扩展和 Git 安装到对应的远程环境。扩展无需登录，无遥测。历史查询和行尾标注在本地运行，不在后台建索引。检查远程、获取和推送都需要你主动操作。

## 切换分支和查看标签

在提交图的分支标记、左侧分支导航或顶部下拉列表中，右键点击分支，选择「检出」。确认窗口会列出仓库、目标分支和提交号。

- **远程分支** · 检出 `origin/dev` 时，优先切换到跟踪它的本地分支，保留尚未推送的提交。若有多个跟踪分支，可选一个。没有时默认新建 `dev`，若名称已被占用，会请你另取名称。切换使用本地已有的远程引用，不自动拉取代码。
- **未提交改动** · 先保存编辑器中的内容。工作区可以有未提交的文件。Git 会保留能随分支切换的改动，需要覆盖文件时会阻止切换。请根据提示先提交、贮藏或移走相关文件。插件不会自动贮藏或强制切换。
- **标签** · 点击提交旁的标签会打开操作菜单。选择「定位到提交」或「筛选历史」。点击工具栏分支名旁边的 × 可单独退出分支或标签筛选。没有其他搜索条件和弹窗时，也可按 `Esc`。

## 比较版本与工作区

- **比较两个提交**。右击第一个提交，选择「设为比较起点」。右击第二个提交，选择「与 … 比较」。也可以按住 `Ctrl` 或 `⌘` 依次点选两条提交，再点「对比两个提交的快照」。两个端点之间可以隔着其他提交，也可以分属不同分支。箭头按钮可交换方向，勾选「从共同祖先开始比较」可只看右侧分支自分叉后的变化。
- **比较分支或标签**。点击图中的分支或标签，选择「与 HEAD 比较」或「与工作区比较」。比较时会显示两端的短 SHA。双击两个已提交版本之间的文本文件可在 VS Code 中查看差异。
- **检查未提交改动**。从「更多操作 → 工作区改动」打开。工作区和已暂存分别以选定版本（默认 HEAD）为基准。未暂存比较磁盘与暂存区。先保存编辑器内容，再点刷新。未跟踪文件以 `?` 标识，可转到「源代码管理」处理。
- **浏览贮藏**。使用「更多操作 → 浏览贮藏」。贮藏中的跟踪文件与额外保存的未跟踪文件分别列出，预览不会应用或删除贮藏。

![工作区改动分为工作区、已暂存和未暂存三个视图](images/working.png)

[查看与 GoLand、Git Graph、GitLens 的功能对照](features-0.3.md)

## 创建分支和标签

右击提交、分支或标签，选择「新建分支」或「新建标签」，输入名称并在 VS Code 原生对话框确认仓库、起始提交和操作。新增分支后仍停留在当前分支。点击本地分支可重命名。已有同名引用不会被强制覆盖。填写标签说明可创建附注标签，留空默认创建轻量标签，Git 签名设置仍然生效。

在「更多操作 → 从远程获取」中选择已配置的远程并确认，可更新该远程的分支跟踪引用。不会自动获取、合并、推送、清理过期引用或切换工作区。网络与认证由工作区宿主的 Git 处理。

## 推送分支

1. 点击工具栏的「推送」推送当前分支。也可以右击任一本地分支，选择「推送」，无需先切换到该分支。
2. 选择远程仓库，核对目标分支名。首次推送可勾选「推送后设为上游分支」。点击「检查远程」会联网读取远程分支的最新提交，此时不会发送提交。
3. 核对目标地址、源提交 SHA 和目标分支。快进更新时会统计待推送提交，并展示最近 8 条。新建分支时统计该分支的全部可达历史，其中可能包含远程已有的提交。点击「推送」，再在 VS Code 确认框中确认。

![推送 main 前核对远程地址、目标分支和 4 条待推送提交](images/push.png)

每次只推送选定的分支。暂存区、工作区和标签保留在本地。两端提交一致时，可以单独设置上游，已有上游会保留。

发送前会重新核对推送计划。远程领先、双方已分叉或本地缺少远程提交时，先用「更多操作 → 从远程获取」查看并整合历史。插件会阻止强制推送、镜像推送、多目标推送和不支持的跟踪映射。认证和钩子由 Git 处理。若推送过程中断网，请先重新检查远程状态再决定是否重试。

## 定位和打开历史文件

按 `Ctrl+G` 或 `⌘G` 输入 SHA、分支名或标签名。重名时使用 `refs/heads/dev` 或 `refs/tags/dev`。右击提交可查看包含它的分支和标签，复制短 SHA 或完整提交信息。列表聚焦时，`Ctrl+C` 或 `⌘C` 可复制选中项的完整 SHA。点击详情中的父提交编号可跳转。

右击变更文件，选择「查看文件历史」「打开此版本的文件」「与工作区比较」或「复制路径」。历史版本以只读文档打开。文件在该提交中被删除时，显示删除前的版本。

## 搜索提交

用工具栏中的分支、作者、日期和路径下拉菜单组合筛选。日期可选今天、近 7 天、近 30 天或自定义范围。路径相对于仓库根目录。按 `Ctrl+F` 或 `⌘F` 输入关键词，修改关键词会保留下拉菜单中的条件。点击条件标签可单独移除。

也可以直接输入完整的查询。带空格的值用双引号括起来。

| 想查什么 | 输入示例 |
| --- | --- |
| 某位作者在指定目录中提到 Redis 的普通提交 | `author:"Alex Li" path:internal/diagnosis/ redis -is:merge` |
| 自己在 2026 年第一季度的提交 | `@me after:2026-01-01 before:2026-04-01` |
| 从 main 开始查指定文件的历史 | `branch:main file:"src/components/History Panel.vue"` |
| 已知 SHA 前缀的提交 | `sha:7ac219e` |

普通词按完整提交消息匹配，忽略大小写，按字面量解释。相同字段取并集，不同字段取交集。日期使用工作区宿主的本地日历和提交的作者时间，包含 `after` 当天，不含 `before` 当天。

- **筛选** 只列出匹配的提交，计数随加载更新。点击结果行的定位按钮进入完整提交图，按 `Esc` 回到原来的结果和滚动位置。
- **查找** 保留完整提交图，在匹配项之间逐个跳转。
- **查看路径历史** 在资源管理器中右键单击文件或目录即可使用。路径按字面量匹配，重命名前的旧路径需另查。

默认搜索本地已有的分支和标签，排除 stash、内部备份和不可达对象。浅克隆只能展示本地已有的历史。

## 追溯代码与检查差异

把光标放在已保存、已提交的非空行上，行尾会显示作者、相对时间、短 SHA 和提交标题。悬停可查看邮箱、带时区的原始提交时间、正文、变更统计和当前行的差异。卡片底部可定位提交图、打开原生差异视图、复制完整 SHA 或查看文件历史。也可以右击代码，选择「在提交图中查看此行」。

![VS Code 中的行尾标注和悬浮卡片，展示批次大小从 5 到 6 的改动](images/blame-en.png)

在 `gitStave.inlineBlameFormat` 中组合 `{author}`、`{email}`、`{ago}`、`{date}`、`{sha}`、`{message}`、`{file}`、`{line}` 自定义格式。例如 `{author} · {date} · {message}` 会显示作者当地的提交日期。把 `gitStave.inlineBlameHover` 设为 `false` 可只保留行尾文字。正文、统计和差异按需加载，超大改动可能只显示部分信息。

设置 `gitStave.inlineBlame` 可选 `auto`、`on` 或 `off`。自动模式下，启用 VS Code 内置 Git 行尾标注时，Git Stave 会隐藏自己的标注。命令「切换行尾 Blame」只更新当前工作区。

| 操作 | 效果 |
| --- | --- |
| 单击提交行 | 在该行下方展开变更文件和差异，再点一次收起 |
| 上下方向键、`Enter` 或空格 | 切换提交、展开或收起详情 |
| 在文件列表中按方向键、双击文件 | 切换文件、打开 VS Code 原生差异视图 |
| 按住 `Shift` 连选 | 查看这段历史的净变化，导出净差异补丁 |
| 按住 `Ctrl` 或 `⌘` 点选 | 只改变选区。按 `Enter` 或点击「对比选中的提交」打开详情，非连续选择会逐条比较 |

提交菜单、批量工具栏和更多菜单会根据已加载的历史禁用不适用的操作。悬停可查看原因。Squash 的连续性按提交的父子关系判断，筛选后的相邻行可能并不连续。执行前还会通过 Git 核对实际仓库状态。

合并提交默认与第一个父提交比较，也可切换父提交。二进制文件可以按需查看 Git 二进制补丁。

### 调整布局

- 打开左上角的分支导航，用星标收藏分支，用图钉调整轨道优先级。点击合并行的箭头可折叠符合条件的侧支。
- 在布局菜单中切换第一父链、提交详情、列和行高。详情随提交一起滚动。窄窗口中通过下拉菜单切换变更文件。
- 拖动分隔线调整尺寸，双击复位，聚焦后也可用方向键调整。提交行和图共用滚动坐标，只绘制可见区域。

## 写入与恢复

请先保存编辑器中的工作，并确认没有其他程序同时修改仓库。预览会列出仓库、目标分支、旧 HEAD、执行顺序和备份引用。展开「源提交变更」可查看路径。这里的增删行数来自所选提交，Revert 会反向应用它们。还需在 VS Code 原生窗口再次确认操作和目标。

扩展会拦截当前窗口中未保存的仓库文件以及标记为 `assume-unchanged` 或 `skip-worktree` 的索引项。稀疏检出可能触发这项保护，建议在完整检出的工作树中整理提交。导出补丁请选择新文件名，扩展拒绝覆盖已有文件。

### 合并本地提交

例如，当前分支有六条尚未发布的提交，按住 `Shift` 选中其中连续的四条。检查净变化，点击 **Squash**，编辑新的提交消息。如果选区之后还有提交，请检查重放列表。合并会改变所选提交及重放提交的 SHA。

![Squash 预览列出 main 分支上的四条提交、六个文件、新提交消息和备份引用](images/squash.png)

- Squash 只接受当前分支第一父链上至少两条连续的非根普通提交，后续历史不能包含合并提交。
- 无远端的仓库也可使用。有远端时需配置可核验的上游。如果远端跟踪引用已包含所选区间，扩展会拒绝操作。判断仅依据本地信息，操作前请自行确认最新远端状态。
- 扩展在临时分离工作树中提交，逐条重放后续树并核对父链和树 ID。分支仍指向旧 HEAD 时才更新分支。完成后提交图会显示新旧 HEAD。

### Cherry-pick 与 Revert

Cherry-pick 按依赖顺序应用提交，Revert 按逆序撤销提交。若选区中有合并提交、Cherry-pick 目标已应用，或 Revert 目标从当前分支不可达，扩展会拒绝整批操作并说明原因。

### 备份与冲突处理

执行 Squash、Cherry-pick 和 Revert 前，扩展检查 HEAD、分支、工作区、暂存区、未跟踪及可能被覆盖的忽略文件、浅克隆边界和进行中的 Git 操作。每个仓库使用独占锁，并在 `refs/git-stave/backups/` 下保存旧 HEAD。仓库钩子和签名要求仍然生效。凭据、签名或钩子失败时请查看提示。

- **解决冲突** 打开「更多 → 恢复与备份」，或运行「管理备份和未完成的操作」。只编辑并暂存本次冲突的文件，再选择继续。重启后请回到原工作区恢复。若发现未跟踪文件、未暂存编辑、无关暂存或无法核实原操作，扩展会拒绝继续。
- **中止操作** 仅在暂停后的冲突文件和暂存区保持原样时可中止。若已编辑解决结果，请先另存到仓库外。批处理中止前，扩展会把已产生的中间提交保存在 `refs/git-stave/partial/` 下。旧版留下的冲突缺少核验记录，请先运行 `git status` 再手动处理。
- **还原操作** 分支和 HEAD 与成功记录一致且没有新工作时，才允许还原。若本地远端跟踪引用已包含操作结果，扩展会拒绝还原。还原会把操作结果保存在 `refs/git-stave/results/`。若保护检查拒绝操作，可先用 `git show <备份引用>` 审查备份，再手动处理。
- **还原中断** 若文件已经更新而分支未移动，先检查 `git status` 和 `git diff --cached`。核对备份与结果引用，另存仍需保留的文件，再手动处理。插件不会用强制重置覆盖现场。
- **处理遗留锁** 备份不会自动删除。异常断电可能在 Git 公共目录中留下 `git-stave-write.lock`。先核实锁文件中的进程号和实际 Git 状态，确认所有关联工作树均无写入操作后再处理遗留锁。

**备份范围** 上述引用仅保留本地 Git 提交，无法恢复从未提交的编辑，也无法应对仓库或磁盘损坏。请保留独立备份。用 `git for-each-ref refs/git-stave/` 查看全部引用。

## 开发与验收

准备 Node.js 22.12+、npm 和本地 Chrome，仓库使用 Node.js 24 验证。在仓库根目录运行以下命令。

```sh
npm ci
npm run build
npm run check
npm run lint
npm test
npm run test:ui
npm run test:host
npm run bench
npm run package
npm run test:full
```

- `F5` 启动独立扩展开发宿主。`npm run dev` 启动共用组件的浏览器预览，可添加 `?theme=light&lang=zh`、`?theme=high-contrast` 或 `?error=1`。文档截图来自预览中的示例仓库。预览入口和测试数据不进入生产包。
- 浏览器测试用 Playwright 控制本机 Chrome，设置环境变量 `CHANNEL=msedge` 可改用 Edge。截图保存在 `artifacts/screenshots/`，性能记录在 `artifacts/bench.json`。
- 打包生成根目录的 `git-stave.vsix`。`npm run test:full` 在隔离环境安装并测试该包。可用 `VSCODE_EXECUTABLE` 指定 VS Code 可执行文件。测试使用临时用户目录、扩展目录和 Git 仓库。

按需单独验证安装版、写入流程和不同历史规模下的内存占用。

```sh
npm run test:host -- --installed
npm run test:host -- --installed --write
npm run test:host -- --installed --memory=10000
npm run test:host -- --installed --memory=100000
```

选择和重放各限 500 条。普通 Diff 超过 800 KB 或 6000 行需按需加载。手动加载超大差异时以原始统一补丁文本显示，上限 8 MB，补丁上限 32 MB。约 600 万字符或 15 万行以上的文件会停用 Blame。

[0.1.5 写入安全验收](qa-0.1.5.md) · [0.1.2 回归与性能验证](qa-0.1.2.md) · [首版验收记录](acceptance.md) · [发布流程](publishing.md)

## English quick start

[Full English guide](guide.en.md)

[Install Git Stave](https://marketplace.visualstudio.com/items?itemName=codemarker0.git-stave) in VS Code 1.96 or later. Open a trusted Git folder and run **Git Stave: Open Commit Graph**. For WSL or SSH, install the extension and Git in the remote environment.

- Right-click a saved, committed line and choose **Show Line in Commit Graph** to see the commit and its diff.
- Press `Ctrl+F` or `⌘F` to search messages. Try `author:"Alex Li" path:internal/diagnosis/ redis -is:merge`. Use Find to jump between matches in the full graph.
- Shift-select a range to review the net diff. Preview Squash, Cherry-pick or Revert before confirming. Use **Manage Backups and Pending Operations** in the original workspace to resolve conflicts or restore a backup.

Git Stave reads history locally and collects no telemetry. Choose **Push → Check remote** to review outgoing commits before confirming a push.
