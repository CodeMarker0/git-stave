import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture, type Fixture } from './repo'
import { metadata } from '../src/git/history'
import { destinations, newTrackingBranch, switchBranch, type Destination } from '../src/git/branches'
import { exclusive } from '../src/git/operations'
import type { Meta } from '../src/protocol'

async function setup(t: TestContext) {
  const g = await fixture()
  t.after(() => g.close())
  await g.add('base', 'shared')
  await g.add('unchanged', 'stable')
  await g.exec('switch', '-qc', 'dev')
  await g.add('edit', 'shared')
  await g.add('new', 'new.txt')
  await g.exec('switch', '-q', 'main')
  return g
}
const file = (g: Fixture, p: string) => readFile(join(g.cwd, p), 'utf8')
const local = (m: Meta, name = 'dev') =>
  destinations(
    m,
    m.refs.find((r) => r.name === name && r.kind === 'heads')!
  )[0]
const run = (
  g: Fixture,
  m: Meta,
  dest: Destination = local(m),
  confirm = async (_dirty: boolean) => true,
  guard = () => {},
  signal = new AbortController().signal
) => switchBranch(g, m, dest, signal, guard, confirm)
async function makeRemote(g: Fixture) {
  await g.exec('remote', 'add', 'origin', '.')
  await g.exec('update-ref', 'refs/remotes/origin/dev', 'dev')
  await g.exec('branch', '-D', 'dev')
  const m = await metadata(g)
  const source = m.refs.find((r) => r.kind === 'remotes')!
  return { m, source }
}
test('checkout creates a tracking branch and reuses its divergent local tip', async (t) => {
  const g = await setup(t)
  const { m, source } = await makeRemote(g)
  const dest = await newTrackingBranch(g, m, source, 'dev')
  assert.ok(await run(g, m, dest))
  assert.equal(await g.exec('rev-parse', '--symbolic-full-name', '@{upstream}'), 'refs/remotes/origin/dev')
  const tip = await g.add('local-only')
  await g.exec('switch', 'main')
  const latest = await metadata(g)
  const [existing] = destinations(latest, source)
  assert.equal(existing.tip, tip)
  await run(g, latest, existing)
  assert.equal(await g.exec('rev-parse', 'HEAD'), tip)
  assert.equal(await g.exec('rev-parse', 'origin/dev'), source.id)
})
test('dirty compatible staged, unstaged and untracked files are carried intact', async (t) => {
  const g = await setup(t)
  await g.file('stable', 'index')
  await g.exec('add', 'stable')
  await g.file('stable', 'working')
  await g.file('临时 file', 'other')
  const m = await metadata(g)
  const status = await g.exec('status', '--porcelain', '-z')
  await run(g, m, local(m), async (dirty) => {
    assert.equal(dirty, true)
    return true
  })
  assert.equal(await g.exec('status', '--porcelain', '-z'), status)
  assert.equal(await g.exec('show', ':stable'), 'index')
  assert.equal(await file(g, 'stable'), 'working')
  assert.equal(await file(g, '临时 file'), 'other')
  assert.equal(await g.exec('stash', 'list'), '')
})
for (const kind of ['staged', 'worktree', 'untracked', 'ignored', 'folder'])
  test(
    kind + ' collision leaves local files, HEAD and index intact, no tracking branch created',
    async (t) => {
      const g = await setup(t)
      const { m, source } = await makeRemote(g)
      const dest = await newTrackingBranch(g, m, source, 'dev')
      const path =
        kind === 'folder'
          ? 'new.txt/inside'
          : kind === 'untracked' || kind === 'ignored'
            ? 'new.txt'
            : 'shared'
      if (kind === 'ignored') await g.file('.gitignore', 'new.txt\n')
      const bytes = Buffer.from([0, 1, 2, 255, 239])
      await g.file(path, '')
      await writeFile(join(g.cwd, path), bytes)
      if (kind === 'staged') await g.exec('add', path)
      const tree = await g.exec('write-tree')
      await assert.rejects(run(g, m, dest), /overwritten|Switch blocked|ignored file/)
      assert.equal(await g.exec('symbolic-ref', 'HEAD'), 'refs/heads/main')
      assert.equal(await g.exec('rev-parse', 'HEAD'), m.head)
      assert.equal(await g.exec('write-tree'), tree)
      assert.deepEqual(await readFile(join(g.cwd, path)), bytes)
      assert.equal(await g.exec('branch', '--list', 'dev'), '')
    }
  )
test('same name on a different branch is never reset or silently reassigned', async (t) => {
  const g = await setup(t)
  const { source } = await makeRemote(g)
  await g.exec('branch', 'dev', 'main')
  const m = await metadata(g)
  for (const name of ['dev', '-f', '--discard-changes', '@{-1}', 'refs/heads/other', 'HEAD', 'a..b', 'a b'])
    await assert.rejects(newTrackingBranch(g, m, source, name))
  const dest = await newTrackingBranch(g, m, source, 'team/my-dev')
  await run(g, m, dest)
  assert.equal(await g.exec('rev-parse', 'dev'), m.head)
  assert.equal(await g.exec('branch', '--show-current'), 'team/my-dev')
  assert.equal(await g.exec('rev-parse', '--symbolic-full-name', '@{upstream}'), 'refs/remotes/origin/dev')
})
test('cancellation, unsaved editors and concurrent confirmation changes are rejected', async (t) => {
  const g = await setup(t)
  const m = await metadata(g)
  const d = local(m)
  assert.equal(await run(g, m, d, async () => false), false)
  await assert.rejects(
    run(
      g,
      m,
      d,
      async () => true,
      () => {
        throw Error('unsaved')
      }
    ),
    /unsaved/
  )
  const c = new AbortController()
  await assert.rejects(
    run(
      g,
      m,
      d,
      async () => {
        c.abort()
        return true
      },
      undefined,
      c.signal
    )
  )
  await assert.rejects(
    run(g, m, d, async () => {
      await g.file('other', 'x')
      return true
    }),
    /changed/
  )
  await rm(join(g.cwd, 'other'))
  await assert.rejects(
    run(g, m, d, async () => {
      await g.exec('branch', '-f', 'dev', 'HEAD')
      return true
    }),
    /changed/
  )
  assert.equal(await g.exec('branch', '--show-current'), 'main')
})
test('lock, other worktree, pending merge and hidden index entries block switching', async (t) => {
  const g = await setup(t)
  const m = await metadata(g)
  await exclusive(g, async () => {
    await assert.rejects(run(g, m), /in progress/)
  })
  await g.file('.git/MERGE_HEAD', m.head + '\n')
  await assert.rejects(run(g, m), /active Git operation/)
  await rm(join(g.cwd, '.git/MERGE_HEAD'))
  await g.exec('update-index', '--assume-unchanged', 'shared')
  await assert.rejects(run(g, m), /assume-unchanged/)
  await g.exec('update-index', '--no-assume-unchanged', 'shared')
  await g.exec('worktree', 'add', 'other', 'dev')
  await assert.rejects(run(g, m), /worktree|already (checked out|used)/)
  assert.equal(await g.exec('branch', '--show-current'), 'main')
})
test('post-checkout failure reports the actual new branch instead of retrying', async (t) => {
  const g = await setup(t)
  await writeFile(join(g.cwd, '.git/hooks/post-checkout'), '#!/bin/sh\necho hook-message >&2\nexit 1\n', {
    mode: 0o755,
  })
  const result = await run(g, await metadata(g))
  assert.match(String(result), /Switched to dev.*reported an error/)
  assert.equal(await g.exec('branch', '--show-current'), 'dev')
})
test('moving a remote after confirmation and removing its upstream both invalidate the switch', async (t) => {
  const g = await setup(t)
  const { m, source } = await makeRemote(g)
  const dest = await newTrackingBranch(g, m, source, 'dev')
  await assert.rejects(
    run(g, m, dest, async () => {
      await g.exec('update-ref', 'refs/remotes/origin/dev', 'main')
      return true
    }),
    /changed/
  )
  assert.equal(await g.exec('branch', '--show-current'), 'main')
  await g.exec('branch', '--track', 'alternate', 'origin/dev')
  const now = await metadata(g)
  const [tracked] = destinations(
    now,
    now.refs.find((r) => r.kind === 'remotes')!
  )
  await assert.rejects(
    run(g, now, tracked, async () => {
      await g.exec('branch', '--unset-upstream', 'alternate')
      return true
    }),
    /changed/
  )
  assert.equal(await g.exec('branch', '--show-current'), 'main')
})
test('detached commits must remain reachable, dirty editor changes at confirmation block the write', async (t) => {
  const g = await setup(t)
  const before = await metadata(g)
  let dirty = false
  await assert.rejects(
    run(
      g,
      before,
      local(before),
      async () => {
        dirty = true
        return true
      },
      () => {
        if (dirty) throw Error('unsaved')
      }
    ),
    /unsaved/
  )
  assert.equal(await g.exec('branch', '--show-current'), 'main')
  await g.exec('switch', '--detach')
  const tip = await g.add('only in detached HEAD')
  await assert.rejects(run(g, await metadata(g)), /detached HEAD/)
  assert.equal(await g.exec('rev-parse', 'HEAD'), tip)
  await g.exec('branch', 'saved')
  assert.ok(await run(g, await metadata(g)))
  assert.equal(await g.exec('rev-parse', 'saved'), tip)
})
