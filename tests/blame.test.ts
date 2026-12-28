import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './repo'
import { authoredAt, blame, details, inlineText, lineExcerpt, type Attribution } from '../src/git/blame'

const sample: Attribution = {
  id: 'abcdef1234'.repeat(4),
  author: 'Alex Li',
  email: 'alex@example.org',
  date: '2026-04-11T20:31:29.000Z',
  zone: '+0530',
  line: 7,
  path: '试验/a.ts',
  title: 'Fix cache miss',
}
const signal = new AbortController().signal
test('inline template keeps the original author date and Unicode intact, including across midnight', () => {
  const now = Date.parse(sample.date)
  assert.equal(inlineText(sample, 'en', '', now), 'Alex Li · just now · abcdef12 · Fix cache miss')
  assert.equal(authoredAt(sample), '2026-04-12 02:01:29 +0530')
  assert.equal(authoredAt({ ...sample, zone: '-0930' }), '2026-04-11 11:01:29 -0930')
  assert.equal(
    inlineText(sample, 'zh-CN', '{email} · {date} · {file}#{line} · {unknown}', now),
    'alex@example.org · 2026-04-12 · 试验/a.ts#7 · {unknown}'
  )
  const long = inlineText({ ...sample, title: '\r\n\u202e' + '😃'.repeat(256) }, 'en', '{message}'.repeat(20))
  assert.ok(long.length <= 220 && long.endsWith('…'))
  assert.doesNotMatch(long, /[\n\r\u202e]|[\ud800-\udbff]…/)
})
test('excerpt matches the target hunk and limits large replacements', () => {
  const raw =
    'diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-old\n+new\n@@ -10,1 +10,5 @@ fn\n-before\n+1\n+2\n+3\n+4\n+5\n@@ -22,1 +25,0 @@\n-removed\n'
  assert.equal(lineExcerpt(raw, 1), '-old\n+new')
  assert.equal(lineExcerpt(raw, 6), '')
  assert.equal(lineExcerpt(raw, 12), '-before\n…\n+2\n+3\n+4\n…')
  assert.equal(lineExcerpt(raw, 25), '')
  assert.equal(lineExcerpt('@@ -1 +1 @@\n-' + 'a'.repeat(800) + '\n+new', 1).length, 165)
})
test('blame follows a rename, fetches the matching old and new lines, commit body and shortstat only on hover', async (t) => {
  const g = await fixture()
  t.after(() => g.close())
  const old = '旧 文件.ts',
    path = 'nested/新 文件.ts'
  const id = await g.add('initial', old, 'first\nsecond\nthird\nfourth\nfifth')
  await g.file(path, 'first\nsecond\nthird\nfourth\nfifth\n')
  await g.exec('rm', '-q', '--', old)
  await g.exec('add', '--', path)
  await g.exec('commit', '-qm', 'move')
  const moved = await g.exec('rev-parse', 'HEAD')
  await g.file(path, 'first\nupdated\nthird\nfourth\nlast\n')
  await g.exec('add', '--', path)
  await g.exec('commit', '-qm', 'changes', '-m', 'Body with **markdown** and [link](command:example)')
  const rows = await blame(g, path, 1, 5)
  const root = rows.get(1)!
  assert.equal(root.path, old)
  assert.equal(root.id, id)
  assert.equal(root.email, 'alex@example.org')
  assert.deepEqual(await details(g, root, 'first', signal), {
    body: '',
    files: 1,
    added: 5,
    removed: 0,
    excerpt: '+first',
  })
  const item = rows.get(2)!
  assert.deepEqual(item.previous, { id: moved, path })
  assert.equal(item.path, path)
  assert.match(item.zone, /^[+-]\d{4}$/)
  const d = await details(g, item, 'updated', signal)
  assert.deepEqual(d, {
    body: 'Body with **markdown** and [link](command:example)',
    files: 1,
    added: 2,
    removed: 2,
    excerpt: '-second\n+updated',
  })
  assert.equal((await details(g, rows.get(5)!, 'last', signal)).excerpt, '-fifth\n+last')
  await assert.rejects(details(g, item, 'updated', AbortSignal.abort()), { name: 'AbortError' })
  await g.file(path, 'edited\nupdated\nthird\nfourth\nlast\n')
  assert.equal((await blame(g, path, 1, 2)).has(1), false)
})
test('a rename with edits uses the previous filename and a bounded body', async (t) => {
  const g = await fixture()
  t.after(() => g.close())
  const id = await g.add('start', 'file 1', 'one\ntwo\nthree\nfour\nfive\nsix')
  await g.exec('mv', 'file 1', 'file 2')
  await g.file('file 2', 'one\ntwo\nthree\nfour\nfive\nSIX\n')
  await g.exec('commit', '-qam', 'rename', '-m', 'x'.repeat(2000))
  const item = (await blame(g, 'file 2', 6, 6)).get(6)!
  assert.deepEqual(item.previous, { id, path: 'file 1' })
  const d = await details(g, item, 'SIX', signal)
  assert.equal(d.excerpt, '-six\n+SIX')
  assert.equal(d.body.length, 900)
  assert.equal(d.files, 1)
  assert.equal(d.added, 1)
  assert.equal(d.removed, 1)
})
