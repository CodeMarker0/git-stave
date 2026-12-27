import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actionReasons, ancestry } from '../src/selection'
import type { Commit, Meta } from '../src/protocol'
const commit = (id: string, ...parents: string[]): Commit => ({
  id,
  parents,
  author: 'A',
  email: 'a@b.org',
  date: '',
  title: id,
})
const list = [commit('d', 'c'), commit('c', 'b'), commit('x', 'b'), commit('b', 'a'), commit('a')]
const base: Meta = {
  head: 'd',
  branch: 'main',
  refs: [{ id: 'd', name: 'main', kind: 'heads' }],
  shallow: false,
  me: '',
}
const check = (ids: string[], meta = base, loaded = list) =>
  actionReasons(
    meta,
    ancestry(meta, loaded),
    list.map((commit) => ({ commit })),
    new Set(ids),
    'en'
  )
test('eligibility uses parent links even if another branch is interleaved or rows are hidden by search', () => {
  assert.equal(check(['b', 'c']).squash, '')
  assert.equal(check(['d', 'b']).squash, 'The selection must contain consecutive commits.')
  assert.ok(check(['d']).squash)
  assert.ok(check(['b', 'a']).squash)
  assert.ok(check(['b', 'x']).squash)
  assert.ok(check(['d', 'x'])['cherry-pick'])
  assert.ok(check(['d', 'x']).revert)
  assert.equal(check(['d', 'b']).revert, '')
  assert.equal(check(['x'])['cherry-pick'], '')
  assert.equal(check(['x'], base, [list[0]]).revert, '')
})
test('detached HEAD, shallow history, merges, missing tracking refs and published commits disable incompatible actions', () => {
  for (const m of [
    { ...base, shallow: true },
    { ...base, branch: '' },
  ])
    assert.ok(Object.values(check(['d', 'c'], m)).every(Boolean))
  assert.ok(Object.values(check(['d'], base, [commit('d', 'x', 'c')])).every(Boolean))
  assert.ok(check(['c', 'b'], { ...base, remotes: ['origin'] }).squash)
  const m: Meta = {
    ...base,
    refs: [
      { ...base.refs[0], upstream: 'refs/remotes/origin/main' },
      { kind: 'remotes', id: 'b', name: 'origin/main' },
    ],
  }
  assert.equal(check(['d', 'c'], m).squash, '')
  assert.match(check(['c', 'b'], m).squash, /remote branch/)
})
