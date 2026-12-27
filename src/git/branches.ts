import type { Meta, Ref } from '../protocol'
import { Git, GitError } from './cli'
import { metadata } from './history'
import { collisions, exclusive, markers } from './operations'
import { checkPosition, visibleIndex } from './safety'

export type Destination = {
  local: string
  tip: string
  create: boolean
  source: Ref
}

const full = (r: Ref) => 'refs/' + r.kind + '/' + r.name
export function localNameTaken(m: Meta, name: string) {
  const normalize = (s: string) =>
    process.platform === 'win32' || process.platform === 'darwin' ? s.toLowerCase() : s
  const key = normalize(name)
  return m.refs.some((r) => {
    if (r.kind !== 'heads') return false
    const other = normalize(r.name)
    return other === key || other.startsWith(key + '/') || key.startsWith(other + '/')
  })
}
const changed = (g: Git) => Error(g.t('Branch or HEAD changed. Review the repository again.'))

// Use the local tip even when it has diverged. Never reset it to the remote tip.
export function destinations(meta: Meta, source: Ref): Destination[] {
  if (source.kind === 'tags') return []
  if (source.kind === 'heads') return [{ local: source.name, tip: source.id, create: false, source }]
  const tracking = meta.refs.filter((r) => r.kind === 'heads' && r.upstream === full(source))
  return tracking.map((r) => ({ local: r.name, tip: r.id, create: false, source }))
}

export async function newTrackingBranch(g: Git, m: Meta, source: Ref, local: string): Promise<Destination> {
  if (
    source.kind !== 'remotes' ||
    localNameTaken(m, local) ||
    local.startsWith('-') ||
    local.includes('\0') ||
    !local ||
    local === 'HEAD' ||
    local.startsWith('refs/') ||
    local.startsWith('@{')
  )
    throw Error(g.t('Choose an unused local branch name.'))
  if ((await g.line(['check-ref-format', '--branch', local])) !== local)
    throw Error(g.t('Choose an unused local branch name.'))
  return { local, tip: source.id, create: true, source }
}

async function verify(g: Git, before: Meta, dest: Destination, signal: AbortSignal) {
  const now = await metadata(g, signal)
  const { source, local, tip, create } = dest
  const found = now.refs.find((r) => full(r) === full(source) && source.id === r.id)
  if (!found || source.kind === 'tags' || now.head !== before.head || now.branch !== before.branch)
    throw changed(g)
  if (create) {
    await newTrackingBranch(g, now, found, local)
    if (tip !== found.id) throw changed(g)
    const remotes = now.remotes ?? []
    if (!remotes.some((name) => name && source.name.startsWith(name + '/'))) throw Error(g.t('Unknown ref'))
  } else if (!destinations(now, found).some((d) => d.local === local && d.tip === tip)) throw changed(g)
  if (!now.head) throw Error(g.t('Create your first commit, then refresh.'))
  if (local.startsWith('-') || local.startsWith('@{') || local === 'HEAD') throw changed(g)
  if (local === now.branch) throw Error(g.t('Already on this branch.'))
  if ((await markers(g)).size) throw Error(g.t('Finish the active Git operation first.'))
  if (
    !now.branch &&
    !(await g.line([
      'for-each-ref',
      '--count=1',
      '--contains=' + now.head,
      '--format=%(refname)',
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ]))
  )
    throw Error(g.t('Create a branch for the detached HEAD before switching.'))
  await visibleIndex(g)
  const status = await g.run(
    ['status', '--porcelain=v1', '--untracked-files=normal', '--ignore-submodules=none', '-z'],
    { signal }
  )
  if (status && (await g.line(['ls-files', '-u', '-z'], { signal })))
    throw Error(g.t('Finish the active Git operation first.'))
  return status
}

export async function switchBranch(
  g: Git,
  before: Meta,
  dest: Destination,
  signal: AbortSignal,
  guard: () => void,
  confirm: (dirty: boolean) => Promise<boolean>
) {
  guard()
  await g.checkRoot()
  const status = await verify(g, before, dest, signal)
  signal.throwIfAborted()
  if (!(await confirm(!!status))) return false
  signal.throwIfAborted()
  return exclusive(g, async () => {
    if ((await verify(g, before, dest, signal)) !== status)
      throw Error(g.t('Working tree changed. Check your changes and confirm again.'))
    await collisions(g, [], dest.tip)
    const ref = dest.create ? full(dest.source) : 'refs/heads/' + dest.local
    if ((await g.line(['show-ref', '--verify', '--hash', ref])) !== dest.tip) throw changed(g)
    await checkPosition(g, before.branch, before.head)
    signal.throwIfAborted()
    guard()
    const args = dest.create ? ['-c', dest.local, '--track', '--', full(dest.source)] : ['--', dest.local]
    try {
      // Git performs its own overwrite check while holding the index lock.
      // Never cancel a running write, force a switch, stash, or retry with merge.
      await g.run(['switch', '--no-guess', '--no-overwrite-ignore', '--no-recurse-submodules', ...args], {
        write: true,
      })
    } catch (e) {
      // A post-checkout hook may exit nonzero after Git moved HEAD.
      const switched = await checkPosition(g, dest.local, dest.tip).then(
        () => true,
        () => false
      )
      if (switched)
        return (
          g.t('Switched to {0}, but Git reported an error. Check the working tree.', dest.local) +
          '\n' +
          String(e)
        )
      if (
        e instanceof GitError &&
        /would be overwritten|would be removed|would lose untracked files|not uptodate/i.test(e.message)
      )
        throw Error(g.t('Switch blocked. Commit, stash or move the listed changes first.') + '\n' + e.message)
      throw e
    }
    await checkPosition(g, dest.local, dest.tip)
    return true
  })
}
