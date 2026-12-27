import { Git } from './cli'
import { metadata } from './history'
import { exclusive, markers } from './operations'
import { localNameTaken } from './branches'
import { items } from './review'
import { oid, type Meta, type Mutation } from '../protocol'

const stale = (g: Git) => Error(g.t('Repository changed. Refresh and try again.'))
const full = (kind: string, name: string) => 'refs/' + kind + '/' + name

export async function containing(g: Git, m: Meta, id: string, signal?: AbortSignal) {
  const refs = await g.run(
    [
      'for-each-ref',
      '--contains=' + oid.parse(id),
      '--format=%(refname)',
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ],
    { signal }
  )
  const known = new Set(refs.split('\n'))
  return m.refs.filter((r) => known.has(full(r.kind, r.name)))
}

export async function resolveCommit(g: Git, m: Meta, value: string, signal?: AbortSignal) {
  const name = value.trim()
  if (name === 'HEAD' && m.head) return m.head
  const refs = m.refs.filter((r) =>
    name.startsWith('refs/') ? full(r.kind, r.name) === name : r.name === name
  )
  if (refs.length === 1) return refs[0].id
  if (!refs.length && /^[0-9a-f]{4,64}$/i.test(name)) {
    const id = await g.line(['rev-parse', '--verify', '-q', '--end-of-options', name + '^{commit}'], {
      signal,
      ok: [1],
    })
    if (oid.safeParse(id).success && id.startsWith(name.toLowerCase())) return id
  }
  throw Error(g.t('Use a longer SHA or an exact reference name.'))
}

export async function stashes(g: Git, signal?: AbortSignal) {
  const list: { label: string; description: string; id: string; base: string | null }[] = []
  for await (const [index, id, parents, title] of g.records(
    ['stash', 'list', '-z', '--format=%gd%x00%H%x00%P%x00%gs'],
    4,
    signal
  )) {
    const [base, , untracked] = parents.split(' ')
    if (!base) continue
    list.push({
      label: index + ' · ' + title,
      description: g.t('Tracked changes'),
      id: oid.parse(id),
      base: oid.parse(base),
    })
    if (untracked)
      list.push({
        label: index + ' · ' + title,
        description: g.t('Untracked files'),
        id: oid.parse(untracked),
        base: null,
      })
  }
  return list
}

async function verify(g: Git, prior: Meta, op: Mutation, signal: AbortSignal) {
  const name = op.name
  if (
    !name ||
    name.startsWith('-') ||
    name.startsWith('@{') ||
    name.startsWith('refs/') ||
    name === '@' ||
    /^(HEAD|FETCH_HEAD|MERGE_HEAD|ORIG_HEAD|REBASE_HEAD|CHERRY_PICK_HEAD|REVERT_HEAD)$/i.test(name) ||
    /[\x00-\x20\x7f]/.test(name)
  )
    throw Error(g.t('Invalid or reserved reference name.'))
  const kind = op.action === 'tag' ? 'tags' : 'heads'
  try {
    await g.run(['check-ref-format', full(kind, name)], { signal })
  } catch {
    throw Error(g.t('Invalid or reserved reference name.'))
  }
  if (op.action === 'tag' && op.annotation.includes('\0')) throw Error(g.t('Invalid selection'))
  const m = await metadata(g, signal)
  if (prior.head !== m.head || prior.branch !== m.branch) throw stale(g)
  if (kind === 'heads' ? localNameTaken(m, name) : m.refs.some((r) => r.kind === 'tags' && r.name === name))
    throw Error(g.t('This name is already in use.'))
  if (op.action === 'rename') {
    const exact = (s: Meta) =>
      s.refs.some((r) => r.kind === 'heads' && r.name === op.previous && r.id === op.id)
    if (!exact(m) || !exact(prior) || op.previous.startsWith('-') || op.previous.startsWith('@{'))
      throw stale(g)
    const inUse = await g.line(['for-each-ref', '--format=%(worktreepath)', full('heads', op.previous)], {
      signal,
    })
    if (inUse && op.previous !== m.branch) throw Error(g.t('Branch is checked out in another worktree.'))
  }
  if ((await markers(g)).size) throw Error(g.t('Finish the active Git operation first.'))
  const [c] = await items(g, [op.id], signal)
  return c.message.split('\n')[0]
}

// All operations use a validated full commit ID, and Git refuses existing names.
export async function updateReference(
  g: Git,
  prior: Meta,
  op: Mutation,
  signal: AbortSignal,
  guard: () => void,
  confirm: (title: string) => Promise<boolean>
) {
  guard()
  await g.checkRoot()
  const title = await verify(g, prior, op, signal)
  signal.throwIfAborted()
  if (!(await confirm(title))) return false
  signal.throwIfAborted()
  return exclusive(g, async () => {
    await verify(g, prior, op, signal)
    guard()
    signal.throwIfAborted()
    if (op.action === 'branch') await g.run(['branch', '--no-track', '--', op.name, op.id], { write: true })
    else if (op.action === 'rename')
      await g.run(['branch', '-m', '--', op.previous, op.name], { write: true })
    else {
      const annotation = op.annotation.trim()
      await g.run(['tag', ...(annotation ? ['-a', '-F', '-'] : []), '--', op.name, op.id], {
        write: true,
        input: annotation || undefined,
      })
    }
    const result = await g.line([
      'rev-parse',
      '--verify',
      '--end-of-options',
      full(op.action === 'tag' ? 'tags' : 'heads', op.name) + '^{commit}',
    ])
    if (result !== op.id) throw stale(g)
    return true
  })
}

export async function fetchBranches(g: Git, prior: Meta, remote: string, guard: () => void) {
  if (!remote || remote.startsWith('-') || !prior.remotes?.includes(remote)) throw Error(g.t('Unknown ref'))
  return exclusive(g, async () => {
    await g.run(['check-ref-format', 'refs/remotes/' + remote + '/sample'])
    if (!(await g.line(['remote'])).split('\n').includes(remote)) throw stale(g)
    guard()
    // No write to local branches, tags, submodules, FETCH_HEAD or the worktree.
    await g.run(
      [
        'fetch',
        '--no-prune',
        '--no-tags',
        '--no-recurse-submodules',
        '--no-write-fetch-head',
        '--refmap=',
        '--',
        remote,
        'refs/heads/*:refs/remotes/' + remote + '/*',
      ],
      { write: true }
    )
  })
}
