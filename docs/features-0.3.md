# Git Stave 0.3 功能对照

本次按日常操作对照官方文档。下表列出 Git Stave 的实际入口和边界，未对其他产品的不同版本进行跑分或逐项实测。

| 工作任务 | 参考功能 | Git Stave 0.3 |
| --- | --- | --- |
| 创建本地分支或标签 | [GoLand 分支操作](https://www.jetbrains.com/help/go/log-tab.html)、[Git Graph 引用菜单](https://marketplace.visualstudio.com/items?itemName=mhutchie.git-graph) | 右击提交、分支或标签创建。支持轻量标签、附注标签、重命名本地分支。创建后保留当前检出状态。 |
| 比较两个版本 | [Git Graph 版本比较](https://marketplace.visualstudio.com/items?itemName=mhutchie.git-graph)、[GitLens 比较视图](https://help.gitkraken.com/gitlens/side-bar/) | 设为比较起点后选择另一端，也能比较任意两条选中提交的快照。支持交换方向、共同祖先、与 HEAD 比较。 |
| 审查尚未提交的改动 | [GoLand 与工作区比较](https://www.jetbrains.com/help/go/log-tab.html)、[GitLens 提交图](https://help.gitkraken.com/gitlens/gl-features-commit-graph-and-history/) | 分开查看工作区、已暂存、未暂存。未跟踪文件只列路径。提交及暂存操作留在 VS Code 源代码管理中。 |
| 定位、追溯和复核 | [GoLand 日志导航](https://www.jetbrains.com/help/go/log-tab.html)、[Git Graph 提交详情](https://marketplace.visualstudio.com/items?itemName=mhutchie.git-graph) | 按 SHA、分支名、标签名定位，可返回 HEAD、跳到父提交或查看包含某次提交的分支及标签。支持只读打开旧文件、复制路径、完整消息和短 SHA。 |
| 贮藏和远程更新 | [Git Graph 贮藏与远程操作](https://marketplace.visualstudio.com/items?itemName=mhutchie.git-graph)、[GoLand Fetch](https://www.jetbrains.com/help/go/log-tab.html) | 可预览已有贮藏，手动选择远程获取分支，不自动合并、推送或裁剪。 |

## 操作边界

- 查看差异、只读历史文件、贮藏预览和定位提交不会改动工作区。远程获取需要单独确认，使用工作区宿主上的 Git 和既有远程配置。
- 批量审查与端点比较各有用途。连续多选时按 Enter 可看整段提交造成的改动，比较两个快照时只看起点和终点之间的差异。
- 0.3 没有新增删除分支、删除标签、清理工作区、强制重置或强制推送操作。合并、变基、推送、贮藏写入以及暂存仍可使用 VS Code 内置 Git 或 Git 命令行。

[中文使用指南](guide.md) · [English guide](guide.en.md)
