import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture } from './repo'
import { metadata } from '../src/git/history'
import { containing, resolveCommit, stashes, updateReference, fetchBranches } from '../src/git/references'
import { compareSnapshots, diff } from '../src/git/review'
import type { Mutation } from '../src/protocol'

const signal = new AbortController().signal
async function setup(t: TestContext) {
  const g = await fixture()
  t.after(() => g.close())
  const a = await g.add('first', 'dir/old name', 'first')
  const b = await g.add('middle', '中 文', 'second')
  await g.exec('mv', 'dir/old name', 'dir/new name')
  await g.exec('commit', '-qm', 'rename')
  const c = await g.exec('rev-parse', 'HEAD')
  const meta = await metadata(g)
  const apply = (op: Mutation, ok = true) =>
    updateReference(
      g,
      meta,
      op,
      signal,
      () => {},
      async () => ok
    )
  return { g, a, b, c, meta, apply }
}

test('two snapshots compare actual endpoints in both directions and track renames', async (t) => {
  const { g, a, b, c } = await setup(t)
  const r = await compareSnapshots(g, a, c, undefined, false)
  assert.equal(r.data.files.length, 2)
  assert.equal(r.data.files.find((f) => f.status === 'R')?.old, 'dir/old name')
  const added = r.data.files.find((f) => f.status === 'A')!
  assert.match((await diff(g, added, false, false)).text, /\+second/)
  const reverse = await compareSnapshots(g, c, a, undefined, false)
  assert.equal(reverse.data.files.find((f) => f.status === 'D')?.path, '中 文')
  assert.equal((await compareSnapshots(g, c, c, undefined, false)).data.files.length, 0)
  await g.exec('switch', '-c', 'feature', b)
  const alt = await g.add('side', 'side')
  const fork = await compareSnapshots(g, c, alt, undefined, true)
  assert.equal(fork.base, b)
  assert.deepEqual(
    fork.data.files.map((f) => f.path),
    ['side']
  )
  await assert.rejects(compareSnapshots(g, c, null, undefined, false))
})
test('working changes separate staged, unstaged and untracked files without modifying the index', async (t) => {
  const { g, c } = await setup(t)
  await g.file('中 文', 'staged line\n')
  await g.exec('add', '中 文')
  await g.file('中 文', 'working line\n')
  await g.file('other', 'not tracked')
  await g.file('.git/info/exclude', 'ignored\n')
  await g.file('ignored', 'secret')
  const before = await g.exec('status', '--porcelain', '-z')
  for (const area of ['working', 'staged', 'unstaged'] as const) {
    const r = await compareSnapshots(g, c, null, area, false)
    const changed = r.data.files.find((f) => f.status === 'M')!
    assert.equal(r.data.files.length, area === 'staged' ? 1 : 2)
    assert.equal(
      r.data.files.some((f) => f.path === 'ignored'),
      false
    )
    assert.equal(
      r.data.files.some((f) => f.status === '?' && f.path === 'other'),
      area !== 'staged'
    )
    const text = (await diff(g, changed, false, false)).text
    assert.ok(text.includes(area === 'staged' ? '+staged line' : '+working line'))
    assert.ok(text.includes(area === 'unstaged' ? '-staged line' : '-second'))
  }
  assert.equal(await g.exec('status', '--porcelain', '-z'), before)
  assert.equal(await g.exec('show', ':中 文'), 'staged line')
})
test('empty history and deleted files compare safely', async (t) => {
  const g = await fixture()
  t.after(() => g.close())
  await g.file('new', 'pending')
  await g.exec('add', 'new')
  const r = await compareSnapshots(g, null, null, 'staged', false)
  assert.equal(r.data.files[0].status, 'A')
  const tip = await g.add('commit')
  await rm(join(g.cwd, 'new'))
  assert.equal((await compareSnapshots(g, tip, null, 'working', false)).data.files[0].status, 'D')
})
test('branch and tag creation, rename, exact lookup and containment are local and preserve HEAD', async (t) => {
  const { g, a, b, c, apply } = await setup(t)
  await apply({ action: 'branch', id: b, name: 'feature/测试' })
  await apply({ action: 'tag', id: a, name: 'v1', annotation: '' })
  await apply({ action: 'tag', id: b, name: 'v2', annotation: 'release\nnotes' })
  assert.equal(await g.exec('cat-file', '-t', 'refs/tags/v2'), 'tag')
  assert.equal(await g.exec('cat-file', '-t', 'refs/tags/v1'), 'commit')
  const m = await metadata(g)
  assert.equal(await resolveCommit(g, m, b.slice(0, 10)), b)
  assert.equal(await resolveCommit(g, m, 'v2'), b)
  assert.equal(await resolveCommit(g, m, 'feature/测试'), b)
  assert.deepEqual((await containing(g, m, b)).map((r) => r.name).sort(), ['feature/测试', 'main', 'v2'])
  await updateReference(
    g,
    m,
    { action: 'rename', name: 'renamed', previous: 'feature/测试', id: b },
    signal,
    () => {},
    async () => true
  )
  assert.equal(await g.exec('rev-parse', 'renamed'), b)
  assert.equal(await g.exec('rev-parse', 'HEAD'), c)
  assert.equal(await g.exec('status', '--porcelain'), '')
})
test('reference writes reject stale or duplicate names, cancellation, locks and option syntax', async (t) => {
  const { g, a, c, meta, apply } = await setup(t)
  for (const name of [
    '-d',
    '--force',
    '../x',
    'refs/foo',
    'foo..bar',
    '@{-1}',
    'HEAD',
    'a\nb',
    'x\0y',
    'dev lock',
    'main',
  ])
    await assert.rejects(apply({ action: 'branch', id: a, name }))
  assert.equal(await apply({ action: 'branch', id: a, name: 'safe' }, false), false)
  assert.equal(await g.exec('branch', '--list', 'safe'), '')
  await assert.rejects(
    updateReference(
      g,
      meta,
      { action: 'branch', id: a, name: 'safe' },
      signal,
      () => {},
      async () => {
        await g.exec('branch', 'safe', c)
        return true
      }
    )
  )
  assert.equal(await g.exec('rev-parse', 'safe'), c)
  await g.exec('tag', 'safe', a)
  await assert.rejects(resolveCommit(g, await metadata(g), 'safe'))
  await assert.rejects(resolveCommit(g, meta, 'HEAD~2'))
  await g.file('.git/index.lock', '')
  await assert.rejects(apply({ action: 'tag', id: a, name: 'v3', annotation: '' }), /active Git/)
  await rm(join(g.cwd, '.git/index.lock'))
  await g.exec('switch', 'safe')
  await assert.rejects(apply({ action: 'branch', id: a, name: 'moved' }), /changed/)
})
test('stash preview separates untracked files and leaves all stashes intact', async (t) => {
  const { g, c } = await setup(t)
  await g.file('other', 'temp')
  await g.file('中 文', 'updated')
  await g.exec('stash', 'push', '-u', '-m', 'one')
  const before = await g.exec('status', '--porcelain', '-z')
  const stash = await g.exec('rev-parse', 'refs/stash')
  const index = await g.exec('write-tree')
  const list = await stashes(g)
  assert.equal(list.length, 2)
  assert.equal(list[0].base, c)
  assert.equal(list[1].base, null)
  for (const [i, s] of list.entries()) {
    const files = (await compareSnapshots(g, s.base, s.id, undefined, false)).data.files
    assert.equal(files[0].path, i ? 'other' : '中 文')
  }
  assert.equal((await g.exec('stash', 'list')).split('\n').length, 1)
  assert.equal(await g.exec('status', '--porcelain', '-z'), before)
  assert.equal(await g.exec('write-tree'), index)
  assert.equal(await g.exec('rev-parse', 'refs/stash'), stash)
})
test('explicit fetch only updates remote-tracking branches, without tags, checkout or pruning', async (t) => {
  const { g, c, meta } = await setup(t)
  const remote = await fixture()
  t.after(() => remote.close())
  const id = await remote.add('remote')
  await remote.exec('tag', 'remote-only')
  await g.exec('remote', 'add', 'origin', remote.cwd)
  await g.exec('update-ref', 'refs/remotes/origin/gone', c)
  await assert.rejects(fetchBranches(g, meta, 'origin', () => {}))
  const m = await metadata(g)
  await fetchBranches(g, m, 'origin', () => {})
  assert.equal(await g.exec('rev-parse', 'origin/main'), id)
  assert.equal(await g.exec('rev-parse', 'origin/gone'), c)
  assert.equal(await g.exec('rev-parse', 'HEAD'), c)
  assert.equal(await g.exec('tag', '--list', 'remote-only'), '')
})
