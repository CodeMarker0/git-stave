import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { fixture, Fixture } from './repo'
import { metadata } from '../src/git/history'
import { PushService, displayDestination } from '../src/git/push'
import type { PushInput } from '../src/protocol'
const signal = new AbortController().signal
async function setup(t: TestContext) {
  const g = await fixture()
  t.after(() => g.close())
  const remote = new Fixture(join(g.cwd, '.git', 'server.git'))
  await g.exec('init', '--bare', '-q', remote.cwd)
  await g.exec('remote', 'add', 'origin', remote.cwd)
  const head = await g.add('initial')
  const p = new PushService(g)
  const check = async (input: Partial<PushInput> = {}) =>
    p.preview(
      await metadata(g),
      {
        head: await g.exec('rev-parse', 'HEAD'),
        branch: 'main',
        remote: 'origin',
        destination: 'main',
        track: false,
        ...input,
      },
      signal
    )
  const push = (token: string) => p.execute(token, signal, () => {})
  return { g, remote, head, p, check, push }
}
test('first push tracks a chosen branch, then only sends reviewed commits even with dirty files and followTags', async (t) => {
  const { g, remote, head, p, check, push } = await setup(t)
  await g.exec('config', 'push.followTags', 'true')
  await g.exec('config', 'remote.origin.push', '+refs/heads/*:refs/heads/*')
  await g.exec('tag', '-a', 'local-only', '-m', 'do not send')
  await g.exec('branch', 'private')
  const plan = await check({ destination: 'team/开发', track: true })
  assert.equal(plan.state, 'create')
  assert.equal(plan.count, 1)
  assert.equal(await remote.exec('branch', '--list'), '')
  assert.equal(p.describe(plan.token).head, head)
  await push(plan.token)
  assert.equal(await remote.exec('rev-parse', 'refs/heads/team/开发'), head)
  assert.equal(
    await g.exec('rev-parse', '--symbolic-full-name', '@{upstream}'),
    'refs/remotes/origin/team/开发'
  )
  assert.equal(await remote.exec('tag', '--list'), '')
  assert.equal(await remote.exec('branch', '--list', 'private'), '')
  await assert.rejects(push(plan.token), /changed/)
  const next = await g.add('update')
  await g.file('item', 'index')
  await g.exec('add', 'item')
  await g.file('item', 'unstaged')
  const index = await g.exec('write-tree')
  const plan2 = await check({ destination: 'team/开发' })
  assert.equal(plan2.state, 'update')
  assert.equal(plan2.count, 1)
  assert.equal(plan2.commits[0].title, 'update')
  await push(plan2.token)
  assert.equal(await remote.exec('rev-parse', 'refs/heads/team/开发'), next)
  assert.equal(await remote.exec('show', 'team/开发:item'), 'update')
  assert.equal(await g.exec('write-tree'), index)
  const same = await check({ destination: 'team/开发' })
  assert.equal(same.state, 'same')
  assert.throws(() => p.describe(same.token))
})
test('preview cannot push a changed source, destination, mirror, additional URL, stale token or cancelled operation', async (t) => {
  const { g, remote, p, check, push } = await setup(t)
  const plan = await check()
  await g.add('new')
  await assert.rejects(push(plan.token), /changed/)
  const next = await check()
  await g.exec('remote', 'set-url', 'origin', g.cwd)
  await assert.rejects(push(next.token), /changed/)
  await g.exec('remote', 'set-url', 'origin', remote.cwd)
  for (const destination of [
    '-f',
    '+refs/heads/main',
    '../wrong',
    'HEAD',
    'refs/tags/tag',
    'foo:bar',
    'a b',
    '@{-1}',
    'team/\u202ehidden',
  ])
    await assert.rejects(check({ destination }))
  await assert.rejects(check({ remote: 'x' }))
  const stop = await check()
  await assert.rejects(p.execute(stop.token, AbortSignal.abort(), () => {}))
  await g.exec('config', 'remote.origin.mirror', 'true')
  await assert.rejects(check(), /non-mirror/)
  await g.exec('config', 'remote.origin.mirror', 'false')
  await g.exec('remote', 'set-url', '--add', '--push', 'origin', remote.cwd)
  await g.exec('remote', 'set-url', '--add', '--push', 'origin', g.cwd)
  await assert.rejects(check(), /non-mirror/)
  assert.equal(await remote.exec('branch', '--list'), '')
})
test('remote changes during confirmation, divergence and missing history never overwrite the remote', async (t) => {
  const { g, remote, p, check, push, head } = await setup(t)
  await push((await check()).token)
  await g.add('on main')
  const ready = await check()
  await g.exec('switch', '-c', 'alternative', head)
  const alt = await g.add('other')
  await g.exec('push', '-q', 'origin', 'alternative:main')
  await g.exec('switch', 'main')
  await assert.rejects(push(ready.token), /changed/)
  const split = await check()
  assert.equal(split.state, 'diverged')
  assert.throws(() => p.describe(split.token))
  await g.exec('branch', 'older', head)
  const behind = await check({ branch: 'older', head })
  assert.equal(behind.state, 'behind')
  const other = await fixture()
  t.after(() => other.close())
  const otherHead = await other.add('remote only')
  await other.exec('push', remote.cwd, 'main:unseen')
  const unknown = await check({ destination: 'unseen' })
  assert.equal(unknown.state, 'unknown')
  assert.throws(() => p.describe(unknown.token))
  assert.equal(await remote.exec('rev-parse', 'main'), alt)
  assert.equal(await remote.exec('rev-parse', 'unseen'), otherHead)
})
test('pushurl is checked separately and rejected hooks do not alter tracking', async (t) => {
  const { g, remote, check, push } = await setup(t)
  const second = new Fixture(join(g.cwd, '.git', 'second.git'))
  await g.exec('init', '--bare', '-q', second.cwd)
  await g.exec('remote', 'set-url', '--push', 'origin', second.cwd)
  await writeFile(
    join(second.cwd, 'hooks', 'pre-receive'),
    '#!/bin/sh\necho secret-not-for-ui >&2\nexit 1\n',
    { mode: 0o755 }
  )
  const plan = await check({ track: true })
  assert.ok(plan.endpoint.includes('second.git'))
  await assert.rejects(
    push(plan.token),
    (e: Error) => /rejected|confirm the push/.test(e.message) && !e.message.includes('secret-not-for-ui')
  )
  assert.equal(await remote.exec('branch', '--list'), '')
  assert.equal(await second.exec('branch', '--list'), '')
  assert.equal(await g.exec('for-each-ref', '--format=%(upstream)', 'refs/heads/main'), '')
})
test('push previews never display embedded credentials or query parameters', () => {
  assert.equal(
    displayDestination('https://name:secret@host.example/team/repo.git?token=some#part'),
    'host.example/team/repo.git'
  )
  assert.equal(displayDestination('git@host.example:team/repo.git'), 'host.example:team/repo.git')
})
test('a push cannot use a custom tracking refspec to move any local branch, tag or backup', async (t) => {
  const { g, head, push, check, remote } = await setup(t)
  const plan = await check()
  for (const bad of [
    'refs/heads/other',
    'refs/heads/main',
    'refs/tags/preserved',
    'refs/git-stave/backups/preserved',
    'refs/remotes/another/main',
  ]) {
    await g.exec('config', 'remote.origin.fetch', '+refs/heads/main:' + bad)
    await assert.rejects(check(), /tracking configuration/)
    assert.equal(await g.exec('rev-parse', 'HEAD'), head)
  }
  await assert.rejects(push(plan.token))
  await g.exec('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*')
  const ok = await check()
  await g.exec('symbolic-ref', 'refs/remotes/origin/main', 'refs/heads/main')
  await assert.rejects(push(ok.token), /tracking configuration/)
  await assert.rejects(check(), /tracking configuration/)
  assert.equal(await remote.exec('branch', '--list'), '')
})
test('opening an existing Git operation or losing workspace access after preview invalidates the push', async (t) => {
  const { g, remote, p, check, head, push } = await setup(t)
  const plan = await check()
  await writeFile(join(g.cwd, '.git', 'MERGE_HEAD'), head + '\n')
  await assert.rejects(push(plan.token), /active Git operation/)
  await assert.rejects(check(), /active Git operation/)
  await g.exec('merge', '--quit')
  const second = await check()
  let calls = 0
  await assert.rejects(
    p.execute(second.token, signal, () => {
      if (++calls === 2) throw Error('workspace changed')
    }),
    /workspace changed/
  )
  assert.equal(await remote.exec('branch', '--list'), '')
  assert.equal(await g.exec('rev-parse', 'HEAD'), head)
})
test('a matching remote tip can be tracked without a second push', async (t) => {
  const { g, remote, check, push, head } = await setup(t)
  // Seed the bare server from its side. Some Git versions match a push URL
  // to origin and create origin/main even when the caller used a path.
  await remote.exec('fetch', '--no-write-fetch-head', g.cwd, 'refs/heads/main:refs/heads/main')
  assert.equal(await g.exec('branch', '-r'), '')
  const plan = await check({ track: true })
  assert.equal(plan.state, 'same')
  assert.match(await push(plan.token), /Upstream configured/)
  assert.equal(await g.exec('rev-parse', '@{upstream}'), head)
})
