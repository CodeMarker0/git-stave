# Git Stave

Trace a line of code to its commit and review the diff alongside the Git graph in VS Code.

[**Install**](https://marketplace.visualstudio.com/items?itemName=codemarker0.git-stave) · [User guide](docs/guide.en.md) · [简体中文](README.zh-CN.md) · [Issues](https://github.com/CodeMarker0/git-stave/issues)

![The commit graph with a Redis timeout fix selected on main, its six changed files, and a line-by-line diff](docs/images/history-en.png)

## Explore history

Open a trusted Git repository and click **Git Stave** on the left side of the status bar to open the commit graph. You can also run **Git Stave: Open Commit Graph** from the Command Palette.

- **Inspect a commit.** Click a row to see its files and diff directly below it. Click again to collapse.
- **Create a branch or tag.** Right-click any commit and choose **Create branch** or **Create tag**.
- **Switch branches.** Right-click a branch such as `origin/dev` and choose **Check out**. Git Stave reuses a local tracking branch or creates one.
- **[Push a branch](docs/guide.en.md#push-a-branch).** Click **Push → Check remote**, review outgoing commits and confirm the destination.
- **[Trace a line](docs/guide.en.md#trace-a-line-and-review-changes).** Hover over the current line to see who changed it, why and what changed. Open the commit or diff directly.
- **Compare versions.** Right-click a commit and choose **Select for comparison**. Pick a second commit or branch, then choose **Compare with …**.
- **Check local edits.** Open **More actions → Working changes** to review staged and unstaged changes separately.
- **Organize commits.** Preview Squash, Cherry-pick or Revert. Git Stave [backs up HEAD](docs/guide.en.md#backups-and-recovery) before writing.

## Combine search filters

Choose a branch, author, date or path in the toolbar. Press `Ctrl+F` or `⌘F` to add keywords. You can also type a complete query.

```text
author:"Alex Li" path:internal/ redis
```

![Search results in the light theme with separate filters for author, path and message](docs/images/search-en.png)

Choose **Show in full graph** to see nearby commits. Press `Esc` to return to your place in the results.

---

VS Code 1.96+ · Local Git · English / 简体中文 · No sign-in or telemetry
