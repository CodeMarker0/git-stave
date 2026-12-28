import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { chromium } from 'playwright-core'
import { setTimeout as sleep } from 'node:timers/promises'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'
const win = process.platform === 'win32'
const exe =
  process.env.VSCODE_EXECUTABLE ??
  (win
    ? resolve(
        dirname(execFileSync('where.exe', ['code.cmd'], { encoding: 'utf8' }).trim().split('\r\n')[0]),
        '../Code.exe'
      )
    : 'code')
const dir = mkdtempSync(join(tmpdir(), 'git-stave-host-')),
  workspace = join(dir, 'work'),
  profile = join(dir, 'profile'),
  extensions = join(dir, 'extensions')
const sample = Number(process.argv.find((s) => s.startsWith('--memory='))?.split('=')[1] ?? 0)
const cycles = Number(process.argv.find((s) => s.startsWith('--cycles='))?.split('=')[1] ?? 10)
assert.ok(Number.isInteger(cycles) && cycles > 0 && cycles <= 1000)
const full = process.argv.includes('--full')
const performWrite = full || process.argv.includes('--write')
const installed = performWrite || process.argv.includes('--installed')
const screen = resolve('artifacts/screenshots')
mkdirSync(screen, { recursive: true })
mkdirSync(join(workspace, 'src'), { recursive: true })
mkdirSync(join(profile, 'User'), { recursive: true })
writeFileSync(
  join(profile, 'User', 'settings.json'),
  JSON.stringify({
    'telemetry.telemetryLevel': 'off',
    'git.autofetch': false,
    'workbench.startupEditor': 'none',
    'workbench.welcomePage.walkthroughs.openOnInstall': full,
    'window.dialogStyle': 'custom',
    'update.mode': 'none',
    'workbench.colorTheme': 'Default Dark Modern',
    'workbench.sideBar.location': 'left',
    'extensions.ignoreRecommendations': true,
    'window.zoomLevel': -1,
    'extensions.autoUpdate': false,
    'extensions.autoCheckUpdates': false,
  })
)
const git = (...args) =>
  execFileSync('git', args, { cwd: workspace, windowsHide: true, encoding: 'utf8' }).trim()
git('init', '-qb', 'main')
git('config', 'user.name', 'Alex Li')
git('config', 'user.email', 'alex@example.org')
git('config', 'commit.gpgsign', 'false')
git('config', 'core.autocrlf', 'false')
git('config', 'core.hooksPath', '.git/hooks')
if (sample) {
  const records = []
  for (let n = 1; n <= sample - 7; n++) {
    const title = 'Update worker ' + n
    records.push(
      'commit refs/heads/main\ncommitter Alex Li <alex@example.org> ' +
        (1750000000 + n) +
        ' +0000\ndata ' +
        title.length +
        '\n' +
        title +
        '\nM 100644 inline src/worker.ts\ndata ' +
        String(n).length +
        '\n' +
        n +
        '\n\n'
    )
  }
  execFileSync('git', ['fast-import', '--quiet'], {
    cwd: workspace,
    input: records.join(''),
    windowsHide: true,
  })
  git('restore', '--source=HEAD', '--staged', '--worktree', '--', '.')
}
const file = join(workspace, 'src', 'demo.ts')
const add = (title, content) => {
  writeFileSync(file, content)
  git('add', 'src/demo.ts')
  git('commit', '-qm', title)
}
const original = 'src/初 始.ts'
let launchTarget = workspace
if (full) {
  writeFileSync(join(workspace, original), 'export const timeout = 5000\n')
  git('add', original)
  git('commit', '-qm', 'feat: add Redis deadline')
  git('mv', original, 'src/demo.ts')
  git('commit', '-qm', 'rename the active file')
  const extra = join(dir, 'second')
  mkdirSync(extra)
  execFileSync('git', ['init', '-qb', 'main'], { cwd: extra, windowsHide: true })
  launchTarget = join(dir, 'exercise.code-workspace')
  writeFileSync(launchTarget, JSON.stringify({ folders: [{ path: workspace }, { path: extra }] }))
  writeFileSync(join(workspace, '.git', 'info', 'exclude'), '/large.txt\n')
  writeFileSync(join(workspace, 'large.txt'), 'large\n'.repeat(150005))
} else add('feat: add Redis deadline', 'export const timeout = 5000\n')
const sourceRev = git('rev-parse', full ? 'HEAD~' : 'HEAD')
for (let i = 1; i <= 6; i++)
  add(
    'feat: update worker batch size to ' +
      i +
      (full && i === 6 ? '\n\nLimit concurrent requests to keep Redis latency predictable.' : ''),
    'export const timeout = 5000\nexport const batch = ' + i + '\n'
  )
if (full) {
  git('checkout', '-qb', 'incoming', 'HEAD~2')
  for (const n of [1, 2]) {
    writeFileSync(join(workspace, 'added.txt'), String(n) + '\n')
    git('add', 'added.txt')
    git('commit', '-qm', 'from-side ' + n + ' <img src=x onerror=alert(1)>')
  }
  git('checkout', '-q', 'main')
  git('tag', 'stable', 'HEAD~4')
}
const server = createServer()
await new Promise((res) => server.listen(0, '127.0.0.1', res))
const port = server.address().port
await new Promise((res) => server.close(res))
const base = ['--user-data-dir=' + profile, '--extensions-dir=' + extensions]
if (installed) {
  const cliArgs = [...base, '--install-extension', resolve('git-stave.vsix')]
  if (win) {
    const script = readFileSync(join(dirname(exe), 'bin', 'code.cmd'), 'utf8')
    const location = script.match(/%~dp0\.\.\\([^"]+cli\.js)/i)?.[1]
    if (!location) throw Error('VS Code CLI not found')
    cliArgs.unshift(resolve(dirname(exe), location))
  }
  execFileSync(exe, cliArgs, {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'inherit',
    windowsHide: true,
    timeout: 90000,
  })
  mkdirSync(join(dir, 'harness'))
  const harness = {
    name: 'git-stave-harness',
    publisher: 'local',
    version: '0.0.1',
    engines: { vscode: '^1.96.0' },
  }
  // VS Code test mode refuses all modal dialogs. Use a normal Development Host with
  // a test driver in its own isolated directory for writes through the installed VSIX.
  if (performWrite) {
    Object.assign(harness, { main: './driver.cjs', activationEvents: ['onStartupFinished'] })
    const driver =
      readFileSync(resolve('tests/host.cjs'), 'utf8') +
      "\nexports.activate=()=>{setTimeout(()=>exports.run().finally(()=>setTimeout(()=>v.commands.executeCommand('workbench.action.quit'),500)),400)}\n"
    writeFileSync(join(dir, 'harness', 'driver.cjs'), driver)
  }
  writeFileSync(join(dir, 'harness', 'package.json'), JSON.stringify(harness))
}
const args = [
  ...base,
  '--disable-workspace-trust',
  '--disable-updates',
  '--skip-welcome',
  '--skip-release-notes',
  '--disable-telemetry',
  '--disable-gpu',
  '--remote-debugging-port=' + port,
  '--extensionDevelopmentPath=' + (installed ? join(dir, 'harness') : process.cwd()),
  ...(performWrite ? [] : ['--extensionTestsPath=' + resolve('tests/host.cjs')]),
  launchTarget,
]
const child = spawn(exe, args, {
  windowsHide: true,
  env: {
    ...process.env,
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_STAVE_TEST_DIR: dir,
    GIT_STAVE_MEMORY: String(sample),
    GIT_STAVE_CYCLES: String(cycles),
    GIT_STAVE_FULL: full ? '1' : '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
child.stdout.on('data', (s) => {
  if (/error|starting|fatal/i.test(s)) console.log(String(s).slice(0, 600))
})
child.stderr.on('data', (s) => console.log(String(s).slice(0, 600)))
child.once('exit', (code) => console.log('Code exited', code))
const read = (name) => readFileSync(join(dir, name), 'utf8')
const wait = async (check, limit = 500) => {
  for (let i = 0; i < limit; i++) {
    if (child.exitCode !== null && !existsSync(join(dir, 'pass')))
      throw Error('Code exited ' + child.exitCode)
    if (existsSync(join(dir, 'failed'))) throw Error(read('failed'))
    const value = await check()
    if (value) return value
    await sleep(125)
  }
  throw Error('Timed out: ' + check)
}
let browser
try {
  await wait(() =>
    fetch('http://127.0.0.1:' + port + '/json/version')
      .then((r) => r.ok)
      .catch(() => false)
  )
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
  const pages = () => browser.contexts().flatMap((c) => c.pages())
  const page = await wait(() => pages().find((p) => p.url().includes('workbench')))
  if (full) await page.setViewportSize({ width: 1440, height: 900 })
  page.on('console', (m) => {
    if (m.type() === 'error') console.error('Renderer', m.text().slice(0, 500))
  })
  page.on('pageerror', (e) => console.error(e.message))
  if (full) {
    // Newer workbenches also render the walkthrough title in a hidden catalog.
    const welcome = page.locator('h2').filter({ hasText: /^Welcome to Git Stave$/ })
    const status = page.locator('.statusbar-item').filter({ hasText: /^Git Stave$/ })
    const graph = page.locator('.tab .label-name').filter({ hasText: /^Git Stave$/ })
    await welcome.waitFor({ timeout: 30000 })
    await status.waitFor()
    assert.ok((await status.boundingBox()).x < page.viewportSize().width / 2)
    await page.screenshot({ path: join(screen, 'welcome.png') })
    await page.getByText('Open Commit Graph', { exact: true }).click()
    await graph.waitFor()
    writeFileSync(join(dir, 'close-graph'), '')
    await graph.waitFor({ state: 'detached' })
    await status.click()
    await graph.waitFor()
    await status.click()
    assert.equal(await graph.count(), 1)
    writeFileSync(join(dir, 'status-checked'), '')
    console.log('Verified first-run walkthrough, left status bar and single graph tab')
  }
  if (full) {
    await wait(() => existsSync(join(dir, 'blame-ready')))
    await sleep(800)
    await page.screenshot({ path: join(screen, 'host-blame.png') })
    const hover = page.locator('.monaco-hover:visible').filter({ hasText: 'Copy commit SHA' }).first()
    const bounds = await hover.boundingBox({ timeout: 5000 })
    // Electron reports CSS coordinates at the configured workbench zoom.
    const scale = page.viewportSize().width / (await page.evaluate(() => innerWidth))
    if (bounds)
      await page.screenshot({
        path: join(screen, 'blame-card.png'),
        clip: {
          x: Math.max(0, bounds.x * scale - 50),
          y: Math.max(0, bounds.y * scale - 60),
          width: Math.max(bounds.width * scale + 90, 688),
          height: bounds.height * scale + 85,
        },
      })
    await page.keyboard.press('Escape')
    writeFileSync(join(dir, 'blame-captured'), '')
  }
  await wait(() => existsSync(join(dir, 'ready')))
  console.log('Extension host', read('ready'))
  await page
    .locator('.tab .label-name')
    .filter({ hasText: /^Git Stave$/ })
    .first()
    .waitFor({ timeout: 10000 })
  const frames = () => pages().flatMap((p) => p.frames())
  const f = await wait(async () => {
    for (const f of frames())
      if (
        await f
          .locator('.commit')
          .count()
          .catch(() => 0)
      )
        return f
  }, 180)
  await f.locator('.line.plus').first().waitFor({ timeout: 8000 })
  assert.ok((await f.locator('.commit.selected').getAttribute('aria-label')).includes(sourceRev))
  await f.locator('.target-line').waitFor({ timeout: 5000 })
  await sleep(400)
  await page.screenshot({ path: join(screen, installed ? 'installed.png' : 'host.png') })
  if (full) {
    await f.locator('.file.active').filter({ hasText: original }).waitFor({ timeout: 10000 })
    await f.locator('.summary [title="Open in editor"]').click()
    await wait(() => existsSync(join(dir, 'native')))
    assert.equal(read('native'), 'export const timeout = 5000\n')
    console.log('Verified dirty large-file recovery, rename-aware blame and native diff')
  }
  writeFileSync(join(dir, 'next'), '')
  await wait(() => existsSync(join(dir, 'history')))
  await f.locator('.chip').waitFor({ timeout: 8000 })
  assert.match(await f.locator('.chip').innerText(), /src\/demo.ts/)
  if (full) {
    writeFileSync(join(dir, 'dirty-request'), '')
    await wait(() => existsSync(join(dir, 'dirty-ready')))
    assert.equal(git('status', '--porcelain'), '')
    await f.locator('#row3').click({ modifiers: ['Shift'] })
    await f.locator('.multi').getByText('Squash').click()
    await f.locator('dialog .error').filter({ hasText: 'unsaved changes' }).waitFor({ timeout: 10000 })
    assert.equal(await f.locator('dialog .primary').count(), 0)
    assert.equal(git('for-each-ref', 'refs/git-stave'), '')
    await f.locator('.modal-head button').click()
    writeFileSync(join(dir, 'dirty-checked'), '')
    await wait(() => existsSync(join(dir, 'clean-ready')))
    await f.locator('.chip').waitFor({ timeout: 8000 })
    await f.locator('#row0').click()
    console.log('Verified unsaved editor protection with clean Git status')
  }
  await f.locator('#row3').click({ modifiers: ['Shift'] })
  await f.locator('.multi').getByText('Squash').click()
  await f.locator('dialog textarea').waitFor({ timeout: 15000 })
  await page.screenshot({ path: join(screen, 'host-preview.png') })
  if (performWrite) {
    const before = git('rev-parse', 'HEAD')
    if (full) {
      await f.locator('dialog textarea').fill('draft to keep')
      await f.locator('dialog .primary').click()
      await page
        .locator('.monaco-dialog-box .monaco-button')
        .filter({ hasText: 'Cancel' })
        .first()
        .click({ timeout: 8000 })
      await f.locator('dialog textarea:enabled').waitFor({ timeout: 10000 })
      assert.equal(await f.locator('dialog textarea').inputValue(), 'draft to keep')
      await f.locator('dialog .modal-head button').click()
      assert.equal(git('rev-parse', 'HEAD'), before)
      assert.equal(git('for-each-ref', 'refs/git-stave'), '')
      await f.locator('.multi').getByText('Squash').click()
      await f.locator('dialog textarea').waitFor({ timeout: 15000 })
    }
    const tree = git('rev-parse', 'HEAD^{tree}')
    const earlier = git('rev-parse', 'HEAD~4')
    await f.locator('dialog textarea').fill('feat: tune worker batch size')
    await f.locator('dialog .primary').click()
    const confirm = page
      .locator('.monaco-dialog-box .monaco-button')
      .filter({ hasText: /Confirm (Squash|Cherry-pick|Revert)/ })
    await confirm.waitFor({ timeout: 8000 })
    const confirmation = await page.locator('.monaco-dialog-box').innerText()
    assert.ok(
      confirmation.includes('main') &&
        confirmation.includes(before.slice(0, 10)) &&
        confirmation.includes('Confirm Squash')
    )
    await confirm.click({ timeout: 8000 })
    await f.locator('dialog').waitFor({ state: 'hidden', timeout: 30000 })
    assert.equal(git('log', '-1', '--format=%s'), 'feat: tune worker batch size')
    assert.equal(git('rev-parse', 'HEAD~'), earlier)
    assert.equal(git('rev-parse', 'HEAD^{tree}'), tree)
    assert.equal(git('for-each-ref', '--format=%(objectname)', 'refs/git-stave/backups'), before)
    await f
      .locator('.commit.selected .msg')
      .filter({ hasText: 'feat: tune worker batch size' })
      .waitFor({ timeout: 8000 })
    await sleep(400)
    await page.screenshot({ path: join(screen, 'host-squashed.png') })
    await f.locator('.toolbar [title="More actions"]').click()
    await f.locator('.popup').getByText('Recovery & backups').click()
    const picks = page.locator('.quick-input-widget .monaco-list-row:visible')
    await picks.filter({ hasText: 'squash' }).first().click({ timeout: 8000 })
    await picks.filter({ hasText: 'Restore original HEAD' }).first().click({ timeout: 8000 })
    await page
      .locator('.monaco-dialog-box .monaco-button')
      .filter({ hasText: 'Restore original HEAD' })
      .click({ timeout: 8000 })
    await wait(() => git('rev-parse', 'HEAD') === before, 80)
    assert.equal(git('status', '--porcelain'), '')
    console.log('Confirmed squash and restored backup in the isolated host')
    if (full) {
      // Other tips may lead the topological order, especially with equal timestamps.
      const restored = f.locator('.commit:has(.ref.current)').filter({ hasText: 'size to 6' })
      await restored.waitFor({ timeout: 20000 })
      assert.ok((await restored.getAttribute('aria-label')).includes(before))
      await sleep(750)
      const choose = async (label) => {
        await f.locator('.toolbar .repo').click()
        const repos = f.locator('.popup.repo button')
        assert.deepEqual((await repos.allInnerTexts()).map((x) => x.trim()).sort(), ['second', 'work'])
        await repos.filter({ hasText: label }).click({ timeout: 8000 })
      }
      await choose('second')
      await f.locator('.empty strong').filter({ hasText: 'No commits' }).waitFor({ timeout: 10000 })
      await choose('work')
      await f.locator('.commit.selected').waitFor({ timeout: 8000 })
      // A branch switch without a change of SHA should still update the active label.
      git('checkout', '-qb', 'same-head')
      await f.locator('.ref.current').filter({ hasText: 'same-head' }).waitFor({ timeout: 18000 })
      git('checkout', '-q', 'main')
      await f.locator('.ref.current').filter({ hasText: 'main' }).waitFor({ timeout: 18000 })
      console.log('Verified distinct workspace roots and same-commit branch refresh')
      const search = f.locator('.search input')
      assert.equal(await f.locator('.inline-review').count(), 0)
      await f.locator('#row0').click()
      await f.locator('.inline-review .file').first().waitFor({ timeout: 10000 })
      await f.locator('#row0').click()
      await f.locator('.inline-review').waitFor({ state: 'detached' })
      await f.locator('.facet.authorFilter').click()
      await f.locator('.suggestions button').filter({ hasText: 'Alex Li' }).first().click()
      await f.locator('.chip').filter({ hasText: 'Alex Li' }).waitFor()
      await f.locator('.facet.pathFilter').click()
      const pathInput = f.locator('input[name=path]')
      await pathInput.fill('src/demo.ts')
      await pathInput.press('Enter')
      await f.locator('.chip').filter({ hasText: 'src/demo.ts' }).waitFor()
      await f.locator('.facet.dateFilter').click()
      await f.locator('input[name=from]').fill('2000-01-01')
      await f.locator('.field-actions .primary').click()
      await f.locator('.chip').filter({ hasText: '2000-01-01' }).waitFor()
      await search.fill('update worker')
      await search.press('Enter')
      await f.locator('.chip').filter({ hasText: 'worker' }).waitFor()
      await f
        .locator('.conditions [role=status]')
        .filter({ hasText: '6 results' })
        .waitFor({ timeout: 15000 })
      assert.equal(await f.locator('.commit').count(), 6)
      await f.locator('.conditions .link').click()
      await f.locator('.conditions').waitFor({ state: 'detached' })
      assert.equal(git('status', '--porcelain'), '')
      console.log('Verified inline details and independent author, path, date and message filters')
      const applyBatch = async (query, action) => {
        await search.fill(query)
        await search.press('Enter')
        await f
          .locator('.chip')
          .filter({ hasText: query.split(' ')[0] })
          .waitFor({ timeout: 10000 })
        await f
          .locator('.conditions [role=status]')
          .filter({ hasText: '2 results' })
          .waitFor({ timeout: 15000 })
        assert.equal(await f.locator('.commit').count(), 2)
        assert.equal(await f.locator('.commit img').count(), 0)
        await f.locator('#row0').click()
        await f.locator('#row1').click({ modifiers: ['Shift'] })
        await f.locator('.multi').getByText(action).click({ timeout: 12000 })
        await f.locator('dialog .primary').click({ timeout: 20000 })
        await confirm.click({ timeout: 8000 })
        await f.locator('dialog').waitFor({ state: 'hidden', timeout: 30000 })
        await f.locator('.toast').filter({ hasText: '→' }).waitFor({ timeout: 10000 })
        await sleep(1000)
      }
      await applyBatch('branch:incoming from-side', 'Cherry-pick')
      assert.equal(git('show', 'HEAD:added.txt'), '2')
      assert.equal(git('rev-parse', 'HEAD~2'), before)
      await applyBatch('branch:main from-side', 'Revert')
      assert.equal(git('rev-parse', 'HEAD^{tree}'), tree)
      assert.equal(git('status', '--porcelain'), '')
      assert.equal(git('for-each-ref', '--format=%(refname)', 'refs/git-stave/backups').split('\n').length, 3)
      console.log(
        'Verified native cancellation, multiple repositories, empty history, safe HTML, cherry-pick and revert'
      )
      // Exercise a real Git sequencer stop and recovery from the Webview.
      // A temporary branch changes the same line as the checked-out branch.
      const beforeConflict = git('rev-parse', 'HEAD')
      git('checkout', '-qb', 'disputed', before + '~1')
      add('disputed-worker-setting', 'export const timeout = 5000\nexport const batch = 999\n')
      const disputed = git('rev-parse', 'HEAD')
      git('checkout', '-q', 'main')
      await f.locator('.toolbar [title="Refresh"]').click()
      await sleep(900)
      await search.fill('branch:disputed disputed-worker-setting')
      await search.press('Enter')
      await f.locator('.conditions [role=status]').filter({ hasText: '1 result' }).waitFor({ timeout: 15000 })
      await f.locator('#row0').filter({ hasText: 'disputed-worker-setting' }).click()
      await f.locator('.toolbar [title="More actions"]').click()
      await f.locator('.popup').getByText('Cherry-pick').click()
      await f
        .locator('dialog .plan-row')
        .filter({ hasText: 'disputed-worker-setting' })
        .waitFor({ timeout: 15000 })
      await f.locator('dialog .primary').click()
      await confirm.click({ timeout: 8000 })
      await f
        .locator('dialog .error')
        .filter({ hasText: 'refs/git-stave/backups/' })
        .waitFor({ timeout: 30000 })
      assert.equal(git('rev-parse', 'CHERRY_PICK_HEAD'), disputed)
      assert.equal(git('rev-parse', 'HEAD'), beforeConflict)
      await f.locator('dialog .link').click()
      const pending = picks.filter({ hasText: 'Pending' }).first()
      await pending.waitFor({ timeout: 12000 })
      const resolved = 'export const timeout = 5000\nexport const batch = 17\n'
      writeFileSync(file, resolved)
      git('add', 'src/demo.ts')
      await pending.click()
      await picks.filter({ hasText: 'Continue' }).first().click({ timeout: 12000 })
      await page
        .locator('.monaco-dialog-box .monaco-button')
        .filter({ hasText: 'Continue' })
        .first()
        .click({ timeout: 8000 })
      await wait(() => git('rev-parse', 'HEAD') !== beforeConflict, 120)
      await wait(() => !existsSync(join(workspace, '.git', 'git-stave-write.lock')), 120)
      assert.equal(git('rev-parse', 'HEAD~'), beforeConflict)
      assert.equal(readFileSync(file, 'utf8'), resolved)
      assert.equal(git('status', '--porcelain'), '')
      assert.equal(git('for-each-ref', '--format=%(refname)', 'refs/git-stave/backups').split('\n').length, 4)
      git('fsck', '--full')
      console.log('Verified conflict stop, staged resolution, native Continue and final repository integrity')
      // A local URL and remote-tracking ref exercise checkout without any network access.
      const cleanHead = git('rev-parse', 'HEAD')
      git('remote', 'add', 'origin', '.')
      git('update-ref', 'refs/remotes/origin/dev', beforeConflict)
      await f.locator('.conditions .link').click()
      await f.locator('.toolbar [title="Refresh"]').click()
      await f.locator('.ref.remotes').filter({ hasText: 'origin/dev' }).waitFor({ timeout: 15000 })
      const branchMenu = async (name) => {
        await f.locator('.facets .scope').click()
        await f.locator('.scope-option [title="' + name + '"]').click({ button: 'right' })
        await f.locator('.popup.reference .checkout').click()
      }
      const switchPrompt = page
        .locator('.monaco-dialog-box .monaco-button')
        .filter({ hasText: 'Switch branch' })
        .first()
      const hasBranch = async (name) => {
        await wait(() => git('branch', '--show-current') === name, 100)
        await f
          .locator('.toast')
          .filter({ hasText: 'Switched to ' + name })
          .waitFor({ timeout: 15000 })
        await f.locator('.ref.current').filter({ hasText: name }).waitFor({ timeout: 15000 })
      }
      await branchMenu('origin/dev')
      await switchPrompt.waitFor({ timeout: 15000 })
      await page.locator('.monaco-dialog-box .monaco-button').filter({ hasText: 'Cancel' }).first().click()
      await f.locator('.toast').filter({ hasText: 'Cancelled' }).waitFor()
      assert.equal(git('branch', '--list', 'dev'), '')
      writeFileSync(file, 'uncommitted local content\n')
      await branchMenu('origin/dev')
      await switchPrompt.waitFor({ timeout: 15000 })
      assert.match(await page.locator('.monaco-dialog-box').innerText(), /Uncommitted changes/)
      await switchPrompt.click()
      await f.locator('.switch-error').filter({ hasText: 'src/demo.ts' }).waitFor({ timeout: 15000 })
      assert.equal(git('rev-parse', 'HEAD'), cleanHead)
      assert.equal(git('branch', '--list', 'dev'), '')
      assert.equal(readFileSync(file, 'utf8'), 'uncommitted local content\n')
      await f.locator('.modal-head button').click()
      writeFileSync(file, resolved)
      const carry = join(workspace, 'carry.txt')
      writeFileSync(carry, 'index')
      git('add', 'carry.txt')
      writeFileSync(carry, 'unstaged')
      await branchMenu('origin/dev')
      await switchPrompt.click({ timeout: 15000 })
      await hasBranch('dev')
      assert.equal(git('rev-parse', 'HEAD'), beforeConflict)
      assert.equal(git('rev-parse', '--symbolic-full-name', '@{upstream}'), 'refs/remotes/origin/dev')
      assert.equal(git('show', ':carry.txt'), 'index')
      assert.equal(readFileSync(carry, 'utf8'), 'unstaged')
      await branchMenu('main')
      await switchPrompt.click({ timeout: 15000 })
      await hasBranch('main')
      assert.equal(git('rev-parse', 'HEAD'), cleanHead)
      assert.equal(git('show', ':carry.txt'), 'index')
      assert.equal(readFileSync(carry, 'utf8'), 'unstaged')
      git('fsck', '--full')
      console.log(
        'Verified cancelled, blocked and successful remote checkout, upstream and mixed index changes'
      )
      // Exercise comparisons and ref creation from the shipped Webview.
      const originalStatus = git('status', '--porcelain', '-z')
      const originalIndex = git('write-tree')
      const working = f.locator('.comparison')
      const dismissModal = async () => {
        await f.locator('.modal-head button').click()
        await f.locator('dialog').waitFor({ state: 'hidden' })
      }
      await f.locator('.toolbar [title="More actions"]').click()
      await f.locator('.popup.more').getByText('Working changes', { exact: true }).click()
      await working.locator('.line.plus').filter({ hasText: 'unstaged' }).first().waitFor({ timeout: 15000 })
      await working.getByText('Staged', { exact: true }).click()
      await working.locator('.line.plus').filter({ hasText: 'index' }).first().waitFor({ timeout: 15000 })
      await working.getByText('Unstaged', { exact: true }).click()
      await working.locator('.line.minus').filter({ hasText: 'index' }).first().waitFor({ timeout: 15000 })
      await working.locator('.line.plus').filter({ hasText: 'unstaged' }).first().waitFor()
      await page.screenshot({ path: join(screen, 'host-working.png') })
      await dismissModal()
      await f.locator('.scope').first().click()
      await f.locator('.scope-option [title="origin/dev"]').click({ button: 'right' })
      await f.locator('.popup.reference').getByText('Compare with HEAD').click()
      await working
        .locator('.line.plus')
        .filter({ hasText: 'batch = 17' })
        .first()
        .waitFor({ timeout: 15000 })
      await working.locator('[title="Swap sides"]').click()
      await working
        .locator('.line.minus')
        .filter({ hasText: 'batch = 17' })
        .first()
        .waitFor({ timeout: 15000 })
      await dismissModal()
      const addRef = async (kind, name, cancel) => {
        await f.locator('.toolbar [title="More actions"]').click()
        await f
          .locator('.popup.more')
          .getByText('Create ' + kind + '…')
          .click()
        await f.locator('input[name=refName]').fill(name)
        if (kind === 'tag') await f.locator('.ref-form textarea').fill('Release review note')
        await f.locator('.ref-form .primary').click()
        const answer = cancel ? 'Cancel' : 'Create ' + kind
        await page
          .locator('.monaco-dialog-box .monaco-button')
          .filter({ hasText: answer })
          .first()
          .click({ timeout: 15000 })
        if (cancel) {
          await f.locator('input[name=refName]:enabled').waitFor({ timeout: 10000 })
          assert.equal(await f.locator('input[name=refName]').inputValue(), name)
          await dismissModal()
        }
        await f.locator('dialog').waitFor({ state: 'hidden', timeout: 20000 })
      }
      await addRef('branch', 'topic/cancelled', true)
      assert.equal(git('branch', '--list', 'topic/cancelled'), '')
      await addRef('branch', 'topic/发布', false)
      assert.equal(git('rev-parse', 'refs/heads/topic/发布'), cleanHead)
      await addRef('tag', 'trial-v3', false)
      assert.equal(git('cat-file', '-t', 'refs/tags/trial-v3'), 'tag')
      assert.equal(git('rev-parse', 'trial-v3^{}'), cleanHead)
      assert.equal(git('rev-parse', 'HEAD'), cleanHead)
      assert.equal(git('branch', '--show-current'), 'main')
      assert.equal(git('status', '--porcelain', '-z'), originalStatus)
      assert.equal(git('write-tree'), originalIndex)
      git('fsck', '--full')
      console.log(
        'Verified live working tree, index, snapshot reversal, branch and annotated tag creation, cancellation and integrity'
      )
      // Verify the actual local-only push pipeline with a disposable bare remote.
      // No network protocols are available to the extension host in this test.
      const bare = join(dir, 'push-target.git')
      git('init', '--bare', '-q', bare)
      git('remote', 'set-url', 'origin', bare)
      const server = (...args) => git('--git-dir=' + bare, ...args)
      await f.locator('.push-button').click({ timeout: 15000 })
      const pushForm = f.locator('.push-form')
      assert.equal(await pushForm.locator('[name="remote"]').inputValue(), 'origin')
      assert.equal(await pushForm.locator('[name="destination"]').inputValue(), 'main')
      await pushForm.locator('[name="destination"]').fill('review/验证')
      assert.equal(await pushForm.getByRole('checkbox').isChecked(), true)
      await pushForm.locator('[type=submit]').click()
      await pushForm
        .locator('.push-state')
        .filter({ hasText: 'Create remote branch' })
        .waitFor({ timeout: 30000 })
      assert.equal(server('branch', '--list'), '')
      const send = pushForm.getByRole('button', { name: 'Push', exact: true })
      await page.screenshot({ path: join(screen, 'host-push.png') })
      await send.click()
      const confirmBox = page.locator('.monaco-dialog-box')
      await confirmBox.filter({ hasText: 'review/验证' }).waitFor({ timeout: 12000 })
      await confirmBox.locator('.monaco-button').filter({ hasText: 'Cancel' }).first().click()
      await send.waitFor({ timeout: 10000 })
      assert.equal(server('branch', '--list'), '')
      await send.click()
      await confirmBox.locator('.monaco-button').filter({ hasText: 'Confirm push' }).first().click()
      await pushForm.waitFor({ state: 'hidden', timeout: 50000 })
      assert.equal(server('rev-parse', 'refs/heads/review/验证'), cleanHead)
      assert.equal(server('tag', '--list'), '')
      assert.equal(git('rev-parse', '--symbolic-full-name', '@{upstream}'), 'refs/remotes/origin/review/验证')
      assert.equal(git('status', '--porcelain', '-z'), originalStatus)
      assert.equal(git('write-tree'), originalIndex)
      assert.equal(readFileSync(carry, 'utf8'), 'unstaged')
      server('fsck', '--full')
      console.log(
        'Verified preview, native push cancellation, explicit single-branch push, tracking, unchanged files and index'
      )
    }
  }
  writeFileSync(join(dir, 'done'), '')
  if (sample) {
    const visibleMs = []
    for (let i = 0; i < cycles; i++) {
      await wait(() => existsSync(join(dir, 'opening' + i)))
      const frame = await wait(async () => {
        for (const frame of frames())
          if (
            await frame
              .locator('.commit.selected')
              .count()
              .catch(() => 0)
          )
            return frame
      })
      visibleMs.push(Date.now() - Number(read('opening' + i)))
      await frame.locator('.commit.selected').click()
      await frame.locator('.viewer .line').first().waitFor({ timeout: 10000 })
      writeFileSync(join(dir, 'view' + i), '')
    }
    await wait(() => existsSync(join(dir, 'heap')))
    const output = { sample, cycles, visibleMs, heap: JSON.parse(read('heap')), rss: JSON.parse(read('rss')) }
    console.log(JSON.stringify(output))
    writeFileSync(
      resolve('artifacts/host-' + sample + (cycles === 10 ? '' : '-' + cycles + 'x') + '.json'),
      JSON.stringify(output, null, 2)
    )
  }
  await wait(() => existsSync(join(dir, 'pass')))
  console.log('Host commands, blame target, path history and squash preview passed')
} catch (e) {
  console.error(e, dir)
  for (const p of browser?.contexts().flatMap((c) => c.pages()) ?? []) {
    for (const frame of p.frames()) {
      // Only log text from the generated fixture's Git Stave view, not the IDE.
      const view = frame.locator('main .workspace, main .toast, main .empty')
      const state = await view.allTextContents().catch(() => [])
      if (state.length) console.error('Fixture state', state.join(' ').slice(0, 1000))
      console.error(
        (
          await frame
            .locator('dialog, .monaco-dialog-box')
            .allTextContents()
            .catch(() => [])
        )
          .join(' ')
          .slice(-500)
      )
    }
  }
  for (const p of browser?.contexts().flatMap((c) => c.pages()) ?? []) {
    console.error(
      p.url(),
      p.frames().map((f) => f.url().slice(0, 90))
    )
    if (p.url().includes('workbench'))
      await p.screenshot({ path: join(screen, 'host-debug.png') }).catch(() => {})
  }
  process.exitCode = 1
} finally {
  writeFileSync(join(dir, 'next'), '')
  writeFileSync(join(dir, 'done'), '')
  await browser?.close().catch(() => {})
  for (let i = 0; i < 80 && child.exitCode === null; i++) await sleep(100)
  if (child.exitCode === null) child.kill()
  if (process.env.GIT_STAVE_KEEP_TEST_DIR !== '1')
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
