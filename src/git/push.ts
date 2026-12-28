import { randomUUID } from 'node:crypto'
import { Git, GitError } from './cli'
import { exclusive, markers } from './operations'
import { oid, type PushInput, type PushPlan, type Meta } from '../protocol'

const stale = (g: Git) => Error(g.t('Push destination or branch changed. Check the remote again.'))
const invalid = (g: Git) => Error(g.t('Invalid or reserved reference name.'))
const full = (branch: string) => 'refs/heads/' + branch

export function displayDestination(url: string) {
  // Exclude userinfo, query parameters, fragments and scp-style SSH users.
  try {
    const u = new URL(url)
    if (u.host) return u.host + u.pathname
  } catch {
    /* A local path or scp-style remote. */
  }
  return url
    .split(/[?#]/)[0]
    .replace(/^.*@/, '')
    .replace(/[\r\n\t]/g, ' ')
}

// Validate the immutable names once, then re-read all mutable state on each check.
async function validateNames(g: Git, input: PushInput, signal: AbortSignal) {
  const { remote, branch, destination, head } = input
  if (
    !oid.safeParse(head).success ||
    [remote, branch, destination].some(
      (s) =>
        !s || s.startsWith('-') || s.startsWith('@{') || /[\x00-\x20\x7f\u202a-\u202e\u2066-\u2069]/.test(s)
    ) ||
    destination.startsWith('+') ||
    destination.startsWith('refs/') ||
    destination === 'HEAD' ||
    destination === '@'
  )
    throw invalid(g)
  await Promise.all(
    [...new Set([full(branch), full(destination), 'refs/remotes/' + remote + '/check'])].map(async (ref) => {
      try {
        await g.run(['check-ref-format', ref], { signal })
      } catch {
        signal.throwIfAborted()
        throw invalid(g)
      }
    })
  )
}

async function route(g: Git, input: PushInput, signal: AbortSignal) {
  const { remote, branch, destination, head } = input
  if (!(await g.line(['remote'], { signal })).split('\n').includes(remote)) throw stale(g)
  const optional = { signal, ok: [1] }
  const [url, mirror, tip, tracking, fetchUrl, active, mapping, symref] = await Promise.all([
    g.line(['remote', 'get-url', '--push', '--all', remote], { signal }),
    g.line(['config', '--type=bool', '--get', 'remote.' + remote + '.mirror'], optional),
    g.line(['show-ref', '--verify', '--hash', full(branch)], optional),
    g.line(['for-each-ref', '--format=%(upstream)', full(branch)], { signal }),
    g.line(['remote', 'get-url', remote], { signal }),
    markers(g),
    g.line(['config', '--get-all', 'remote.' + remote + '.fetch'], optional),
    g.line(
      ['symbolic-ref', '--quiet', '--no-recurse', 'refs/remotes/' + remote + '/' + destination],
      optional
    ),
  ])
  if (!url || /[\r\n]/.test(url) || mirror === 'true')
    throw Error(g.t('Push requires a single non-mirror destination.'))
  // Git also updates local tracking refs as a side effect of push. A custom
  // fetch refspec or symbolic destination could move a local branch or tag.
  const specs = mapping
    .split('\n')
    .filter(Boolean)
    .map((s) => s.replace(/^\+/, ''))
  const prefix = 'refs/remotes/' + remote + '/'
  const canonical = (name: string) => full(name) + ':' + prefix + name
  if (
    symref ||
    specs.some((s) => {
      const branch = s.slice('refs/heads/'.length, s.indexOf(':'))
      return !branch || s !== canonical(branch) || (branch.includes('*') && branch !== '*')
    }) ||
    (input.track && !specs.some((s) => s === canonical('*') || s === canonical(destination)))
  )
    throw Error(
      g.t('Unsafe or unsupported tracking configuration. Check the remote fetch refspec and symbolic refs.')
    )
  if (active.size) throw Error(g.t('Finish the active Git operation first.'))
  if (tip !== head || (input.track && tracking)) throw stale(g)
  return { url, tracking, fetchUrl, mapping }
}

function networkError(g: Git, error: unknown, write: boolean) {
  const message = error instanceof GitError ? error.message : ''
  if (/authenticat|could not read (username|password)|permission denied|access denied|403|401/i.test(message))
    return Error(g.t('Authentication failed. Check Git credentials and remote permissions.'))
  if (!write) return Error(g.t('Cannot read the remote branch. Check connectivity and permissions.'))
  if (/rejected|non-fast-forward|refusing|hook declined|failed to push some refs/i.test(message))
    return Error(g.t('Push rejected. Fetch the remote and review branch protection or hooks.'))
  return Error(g.t('Could not confirm the push. Check the remote before retrying.'))
}

type Route = Awaited<ReturnType<typeof route>>
async function remoteTip(g: Git, input: PushInput, r: Route, signal: AbortSignal) {
  const ref = full(input.destination)
  // ls-remote normally reads the fetch URL. For a distinct push URL use
  // a temporary remote, keeping the credential-bearing URL out of argv.
  const distinct = r.fetchUrl !== r.url
  const name = distinct ? 'git-stave-' + randomUUID() : input.remote
  const env = distinct
    ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'remote.' + name + '.url', GIT_CONFIG_VALUE_0: r.url }
    : undefined
  try {
    const list = await g.line(['ls-remote', '--refs', '--heads', '--', name, ref], { signal, env })
    if (!list) return null
    const exact = list.split('\n').find((line) => line.endsWith('\t' + ref))
    if (!exact) throw stale(g)
    return oid.parse(exact.split('\t')[0])
  } catch (e) {
    signal.throwIfAborted()
    throw networkError(g, e, false)
  }
}

type Pending = { input: PushInput; route: Route; plan: PushPlan }
export class PushService {
  private pending?: Pending
  constructor(private g: Git) {}
  async preview(meta: Meta, input: PushInput, signal: AbortSignal) {
    const g = this.g
    this.pending = undefined
    if (
      !meta.remotes?.includes(input.remote) ||
      !meta.refs.some((r) => r.kind === 'heads' && r.name === input.branch && r.id === input.head)
    )
      throw stale(g)
    await Promise.all([g.checkRoot(), validateNames(g, input, signal)])
    const r = await route(g, input, signal)
    const previous = await remoteTip(g, input, r, signal)
    const { head } = input
    let state: PushPlan['state'] = 'create'
    let count = 0
    const commits: PushPlan['commits'] = []
    if (previous === head) state = 'same'
    else if (previous) {
      const known = await g.line(['rev-parse', '--verify', '-q', previous + '^{commit}'], { signal, ok: [1] })
      if (!known) state = 'unknown'
      else {
        const [behind, ahead] = (
          await g.line(['rev-list', '--left-right', '--count', previous + '...' + head, '--'], { signal })
        )
          .split(/\s+/)
          .map(Number)
        state = behind ? (ahead ? 'diverged' : 'behind') : 'update'
        count = ahead
      }
    }
    if (state === 'create' || state === 'update') {
      const range = previous ? previous + '..' + head : head
      if (!previous) count = Number(await g.line(['rev-list', '--count', head, '--'], { signal }))
      for await (const [id, title] of g.records(
        ['log', '-n8', '--no-notes', '--format=%H%x00%s', '-z', range, '--'],
        2,
        signal
      ))
        commits.push({ id, title: title.slice(0, 240) })
    }
    signal.throwIfAborted()
    const plan: PushPlan = {
      ...input,
      previous,
      state,
      count,
      commits,
      endpoint: displayDestination(r.url),
      token: randomUUID(),
    }
    if (state === 'create' || state === 'update' || (state === 'same' && input.track))
      this.pending = { input: { ...input }, route: r, plan: structuredClone(plan) }
    return plan
  }
  describe(token: string) {
    if (!this.pending || this.pending.plan.token !== token) throw stale(this.g)
    return structuredClone(this.pending.plan)
  }
  async execute(token: string, signal: AbortSignal, guard: () => void) {
    const g = this.g,
      pending = this.pending
    if (!pending || token !== pending.plan.token) throw stale(g)
    this.pending = undefined
    const { input, plan } = pending
    const { branch, head, remote, destination } = input
    const target = remote + '/' + destination
    guard()
    return exclusive(g, async () => {
      const recheck = async () => {
        const r = await route(g, input, signal)
        if (
          r.url !== pending.route.url ||
          r.tracking !== pending.route.tracking ||
          r.fetchUrl !== pending.route.fetchUrl ||
          r.mapping !== pending.route.mapping
        )
          throw stale(g)
        return r
      }
      if ((await remoteTip(g, input, await recheck(), signal)) !== plan.previous) throw stale(g)
      await recheck()
      signal.throwIfAborted()
      guard()
      // Pin the reviewed SHA. Never push a moving HEAD or follow tags.
      // Do not interrupt Git once the remote write has started.
      if (plan.state !== 'same') {
        try {
          const output = await g.run(
            [
              '-c',
              'push.autoSetupRemote=false',
              'push',
              '--porcelain',
              '--no-force',
              '--no-follow-tags',
              '--recurse-submodules=no',
              '--',
              remote,
              head + ':' + full(destination),
            ],
            { write: true }
          )
          if (
            !output
              .split('\n')
              .some((line) => /^[ *=]\t/.test(line) && line.includes(':' + full(destination) + '\t'))
          )
            throw stale(g)
        } catch (e) {
          throw networkError(g, e, true)
        }
      }
      if (input.track) {
        try {
          signal.throwIfAborted()
          await recheck()
          guard()
          const tracking = 'refs/remotes/' + target
          const existing = await g.line(['rev-parse', '-q', '--verify', '--end-of-options', tracking], {
            ok: [1],
          })
          if (!existing && plan.state === 'same')
            await g.run(['update-ref', '--no-deref', tracking, head, '0'.repeat(head.length)], {
              write: true,
            })
          else if (existing !== head) throw stale(g)
          await g.run(['branch', '--set-upstream-to=' + tracking, '--', branch], { write: true })
        } catch {
          if (plan.state === 'same')
            throw Error(g.t('No push was needed. Fetch the branch and set its upstream again.'))
          return g.t('Pushed, but the upstream could not be configured. Check branch settings.')
        }
      }
      return plan.state === 'same'
        ? g.t('Upstream configured for {0}', branch)
        : g.t('Pushed {0} to {1}', branch, target)
    })
  }
}
