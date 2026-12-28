# Git Stave user guide

[Overview](../README.md) · [简体中文](guide.md) · [Search](#search-commits) · [Backups and recovery](#backups-and-recovery)

## Get started

[Install Git Stave](https://marketplace.visualstudio.com/items?itemName=codemarker0.git-stave) in VS Code 1.96 or later, or use the command line.

```sh
code --install-extension codemarker0.git-stave
```

For offline installation, choose **Extensions → … → Install from VSIX** or run `code --install-extension ./git-stave.vsix`. Use Git 2.41 or later for best results. In WSL or a remote SSH session, install the extension and Git on the workspace host.

On first use, the Git Stave walkthrough shows you how to open the graph, find a commit and review a change. It respects the VS Code setting `workbench.welcomePage.walkthroughs.openOnInstall`.

Open a trusted Git repository and click **Git Stave** on the left side of the status bar to open the commit graph. Click it again to return to the same tab. You can also run **Git Stave: Open Commit Graph** from the Command Palette or click the graph icon in the Source Control toolbar.

Git Stave uses the Git installation on the workspace host. Git runs only in trusted workspaces. History and blame work locally. Remote checks, fetches and pushes require an explicit action. Git Stave does not build a background index or collect telemetry.

**Language** follows the VS Code display language. Chinese language packs use Simplified Chinese. All other languages use English. Run **Configure Display Language** and restart VS Code to change languages. Commit messages, file contents and Git's own diagnostics are shown as received.

## Switch branches and browse tags

Right-click a branch in the graph, branch navigator or toolbar dropdown and choose **Check out**. Review the repository, destination and commit before confirming.

- **Remote branches.** For `origin/dev`, Git Stave reuses a local tracking branch and keeps its unpushed commits. Choose between multiple tracking branches if needed. If none exists, it creates `dev` or prompts for another name when taken. Switching uses local refs and does not fetch or pull.
- **Uncommitted work.** Save open editors first. Git carries compatible changes across the switch and blocks overwrites. If blocked, review the file paths and commit, stash or move those changes yourself. Git Stave never forces a switch or automatically stashes your work.
- **Tags.** Click a tag in the graph to choose **Go to commit** or **Filter history**. Click × next to the branch or tag to remove only that filter. You can also press `Esc` when no menu or other query is active.

## Compare versions and working changes

- **Two commits.** Right-click the first commit and choose **Select for comparison**. Right-click the second and choose **Compare with …**. Alternatively, Ctrl-click or ⌘-click two commits, then choose **Compare selected snapshots**. This compares the actual endpoints, even on different branches. Swap sides or start from the common ancestor to focus on changes on the right.
- **Branches and tags.** Click a ref and choose **Compare with HEAD** or **Compare with working tree**. Double-click a changed text file between two committed versions for a native diff.
- **Local files.** Open **More actions → Working changes**. Working tree and Staged compare against the selected revision, which defaults to HEAD. Unstaged compares disk with the index. Save edits and refresh. Untracked files appear with a `?` and a link to Source Control.
- **Stashes.** Choose **More actions → Browse stashes**. Tracked changes and separately saved untracked files appear as distinct entries. Previewing a stash never applies or drops it.

![Working changes with separate working tree, staged and unstaged views](images/working-en.png)

## Create branches and tags

Right-click a commit or ref, choose **Create branch** or **Create tag**, enter the name, then verify the repository and starting commit in VS Code. Creating a branch keeps the current checkout. Use the local branch menu to rename a branch. Existing names are protected. Enter a message for an annotated tag or leave it blank for a lightweight tag by default. Git signing settings still apply.

In **More actions → Fetch from remote**, choose a configured remote and confirm to update its remote-tracking branches. Git Stave does not fetch automatically, merge, push, prune or switch the working tree during a fetch. Git on the workspace host handles network access and authentication.

## Push a branch

1. Click **Push** in the toolbar for the current branch, or right-click a local branch and choose **Push**. You can publish another branch without switching to it.
2. Select a remote and check the destination branch. For a new branch you can choose to set the upstream. **Check remote** contacts that remote and reads its tip without sending commits.
3. Check the endpoint, source SHA and target. For a fast-forward, the preview counts outgoing commits and shows the latest eight. For a new branch it counts the reachable history, including commits the server may already have. Choose **Push** and confirm in VS Code.

![Fast-forward preview for main showing the destination and four outgoing commits](images/push-en.png)

Only the selected branch is pushed. Staged files, unstaged edits and tags stay local. If both tips match you can set a missing upstream without pushing again. Git Stave preserves an existing upstream.

Git Stave rechecks the plan before sending. If the remote is ahead, has diverged or contains unknown commits, use **More actions → Fetch from remote** and review the history first. Force pushes, mirror remotes, multiple push URLs and nonstandard tracking mappings are blocked. Git handles credentials and hooks. If the connection drops during a push, check the remote again before retrying.

## Jump to commits and open previous versions

Press `Ctrl+G` or `⌘G` for a SHA, branch or tag. Disambiguate names with `refs/heads/dev` or `refs/tags/dev`. Right-click a commit to list containing branches and tags, copy the short SHA or copy its full message. With the history list focused, `Ctrl+C` or `⌘C` copies the selected full hashes. Click a parent ID in commit details to jump to it.

Right-click a changed file for **Show file history**, **Open file at revision**, **Compare with working tree** or **Copy path**. Historical documents are read-only. For a deletion the previous version opens.

## Search commits

Use the branch, author, date and path menus in the toolbar. The date menu offers today, the last 7 or 30 days and custom ranges. Press `Ctrl+F` or `⌘F` to edit keywords without losing those filters. Click a filter chip to remove it.

You can also type a complete query. Put double quotes around values containing spaces.

| Find | Query |
| --- | --- |
| Redis changes by one author, excluding merges | `author:"Alex Li" path:internal/diagnosis/ redis -is:merge` |
| Your commits in the first quarter of 2026 | `@me after:2026-01-01 before:2026-04-01` |
| A file on the history reachable from main | `branch:main file:"src/components/History Panel.vue"` |
| A commit by SHA prefix | `sha:7ac219e` |

Plain text matches the full commit message literally, ignoring case. Multiple values for one field match any of those values. Different fields must all match. Dates use the author timestamp and the calendar on the workspace host. The start date is inclusive and the end date is exclusive.

- **Filter** shows matching commits. The result count updates as history loads. Choose **Show in full graph** on a result to see its context. Press `Esc` to return to your previous scroll position.
- **Find** keeps the graph visible while you step through matches.
- **Show Path History** is available when you right-click a file or directory in Explorer. Paths are literal and relative to the repository root. Search the old path separately for changes before a rename.

The default view includes locally available branches and tags. It excludes stashes, internal backup refs and unreachable objects. A shallow clone can only show the history it contains.

## Trace a line and review changes

Place the cursor on a saved, committed line to see the author, relative time, short SHA and subject. Hover over the line for the email, original timestamp and time zone, commit details, file and line counts, and a snippet of the change. Use the links to open the commit graph, review the native diff, copy the full SHA or browse file history. The editor context menu also offers **Show Line in Commit Graph**.

![A change to the worker batch size, with commit details and four hover actions in VS Code](images/blame-en.png)

Customize `gitStave.inlineBlameFormat` using `{author}`, `{email}`, `{ago}`, `{date}`, `{sha}`, `{message}`, `{file}` and `{line}`. For example, `{author} · {date} · {message}` shows the author’s calendar date. Set `gitStave.inlineBlameHover` to `false` to keep just the inline text. The extra details load on hover and may be shortened or omitted for large changes.

Use `gitStave.inlineBlame` to choose `auto`, `on` or `off`. Auto hides Git Stave's annotation when VS Code's built-in Git annotation is enabled. **Toggle Inline Blame** changes only the current workspace.

| Action | Result |
| --- | --- |
| Click a commit | Expand the files and diff just below the row. Click again to collapse. |
| Press ↑ or ↓, then Enter or Space | Move between commits and toggle details |
| Use arrow keys in the file list or double-click a file | Move between files or open VS Code’s diff editor |
| Shift-click a range | Review the combined changes and export a single net patch |
| Ctrl-click or ⌘-click individual commits | Toggle selection without opening details. Press `Enter` or **Compare selected commits** to inspect the selection. |

The batch toolbar and context menus disable incompatible actions based on the history already loaded. Hover for the reason. Squash uses parent links, so even adjacent search results can be nonconsecutive. The extension checks the actual Git state again before writing.

For a merge, Git Stave compares against the first parent by default. Choose another parent in the inspector. Load binary patches on demand.

### Customize the view

Open **Branch navigator** to favorite branches and pin lanes. Use the arrow on a merge row to fold an eligible side branch. **Layout** controls first-parent history, the inspector, columns and row height.

Drag a divider to resize, double-click to reset it or focus it and use the arrow keys. Details scroll with the selected commit. In narrow windows, use the file dropdown to switch between changes.

## Organize local commits

Save your work and make sure nothing else is writing to the repository. Check the repository, target branch, original HEAD, order and backup ref. Expand **Source changes** to see file paths. The counts describe the selected commits. Revert applies changes in reverse. VS Code asks you to confirm the action and target again before writing.

Git Stave blocks writes if this window has unsaved files in the repository or the index has `assume-unchanged` or `skip-worktree` entries. This can affect sparse checkouts. Use a full checkout for these operations. When exporting a patch, choose a new file name to avoid overwriting an existing file.

### Squash

Shift-click two or more consecutive local commits, check their combined diff and choose **Squash**. Edit the new commit message and review any later commits that will be replayed. Squashing changes the IDs of both the selected and replayed commits.

![Squash preview on main showing the four commits in execution order, the new message and the backup ref](images/squash-en.png)

The selection must be on the current branch's first-parent chain. It cannot include a root or merge commit, and later commits must not include merges. A local-only repository is supported. If remotes exist, configure a verifiable upstream. Git Stave checks existing remote-tracking refs and blocks ranges already contained in them. Check the current remote state yourself before rewriting history.

Git Stave works in a temporary detached worktree, replays later commits, verifies trees and parents, and updates the branch only if it still points to the original HEAD. The result shows both commit IDs.

### Cherry-pick and Revert

Cherry-pick applies commits in dependency order. Revert undoes them in reverse order. The entire batch is rejected if it contains a merge, a Cherry-pick target already reachable from HEAD, or a Revert target outside the current branch's history.

## Backups and recovery

Before Squash, Cherry-pick or Revert, Git Stave checks the branch, HEAD, working tree, index, untracked files, ignored files at risk of being overwritten, shallow history and ongoing Git operations. It takes a repository lock and saves the original HEAD under `refs/git-stave/backups/`. Git hooks and signing requirements still apply.

- **Resolve conflicts.** Open **More actions → Recovery & backups** or run **Git Stave: Manage Backups and Pending Operations**. Resolve and stage only the files in conflict, then continue. Git Stave checks for untracked files, unstaged edits and unrelated staged changes. After a restart, reopen the original workspace.
- **Abort a paused operation.** The original conflict contents and index must still match. Save edited resolutions separately before handling a manual abort. If earlier steps created commits, Git Stave retains the partial result under `refs/git-stave/partial/` before aborting. For older or unverifiable sessions, inspect `git status` and finish manually.
- **Restore a backup.** You can restore a successful operation only if the branch and HEAD match the recorded result and no new work is at risk. A remote-tracking ref containing the result blocks restoration. The result is saved under `refs/git-stave/results/`. If a check blocks restoration, inspect the backup with `git show <backup-ref>` before proceeding manually.
- **Interrupted restore.** If files changed before the branch could move, inspect `git status`, `git diff --cached` and both saved refs. Copy important files elsewhere before proceeding. Git Stave does not force a rollback.
- **Check a stale lock.** After an interruption, inspect the process ID in `git-stave-write.lock` in the common Git directory. Check the actual Git state and verify that no linked worktree is writing before handling the lock. Backups are retained until removed manually.

**Backup scope.** Run `git for-each-ref refs/git-stave/` to list saved refs. These local refs protect committed history. Keep separate backups of uncommitted work and protect against repository or disk loss.

[0.1.5 safety test report (中文)](qa-0.1.5.md) · [Recovery tests](../tests/recovery.test.ts) · [Process exit tests](../tests/interruption.test.ts)

## Limits and development

Selection and replay are each limited to 500 commits. Diffs above 800 KB or 6,000 lines load on demand as unified patch text up to 8 MB. Exported patches are limited to 32 MB. Blame is disabled for files above roughly 6 million characters or 150,000 lines.

Use Node.js 22.12 or later, npm and Chrome. The project is tested on Node.js 24. Run these commands from the repository root.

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

Press F5 to launch an Extension Development Host. `npm run dev` opens a browser preview with the same components and sample repository used for the documentation screenshots. Try `?lang=en`, `?theme=light&lang=zh-CN`, `?theme=high-contrast` or `?error=1`. The production bundle excludes the preview and sample data.

Set `CHANNEL=msedge` to test the browser UI in Edge or `VSCODE_EXECUTABLE` to select a VS Code executable. Packaging writes `git-stave.vsix` at the repository root. The full host test installs that package into an isolated environment with a temporary profile and test repositories. Screenshots are saved under `artifacts/screenshots/` and performance data under `artifacts/bench.json`.
