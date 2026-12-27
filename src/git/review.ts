import { linearOrder } from '../selection'
import { createHash } from 'node:crypto'
import { Git, TooLarge } from './cli'
import { oid, type Area, type Change, type Review } from '../protocol'

export type Item = { id: string; parents: string[]; message: string; tree: string }
export async function items(g: Git, ids: string[], signal?: AbortSignal) {
  const wanted = new Set(ids.map((id) => oid.parse(id)))
  if (!ids.length || wanted.size !== ids.length || ids.length > 500) throw Error(g.t('Invalid selection'))
  const found = new Map<string, Item>()
  const text = await g.run(
    ['log', '--no-walk=unsorted', '--no-notes', '-z', '--format=%H%x00%P%x00%T%x00%B', '--stdin'],
    { input: ids.join('\n') + '\n', signal, max: 8000000 }
  )
  const data = text.split('\0')
  for (let i = 0; i < data.length - 1; i += 4) {
    const [id, p, tree, message] = data.slice(i, i + 4)
    found.set(id, { id, tree, parents: p ? p.split(' ') : [], message: message.trimEnd() })
  }
  if (found.size !== ids.length || ids.some((id) => !found.has(id)))
    throw Error(g.t('Missing commit. Refresh history.'))
  return ids.map((id) => found.get(id)!)
}
export { linearOrder } from '../selection'
// git diff-tree --root only compares a root *tip* to the empty tree. A range may
// start at the root and end at any descendant, so use the explicit Git object.
const emptyTree = (tip: string) =>
  createHash(tip.length === 64 ? 'sha256' : 'sha1')
    .update('tree 0\0')
    .digest('hex')
const diffArgs = (base: string | null, tip: string) => [
  'diff-tree',
  '--no-commit-id',
  '--no-ext-diff',
  '--no-textconv',
  '--ignore-submodules=none',
  '-r',
  '-M',
  base ?? emptyTree(tip),
  tip,
]
function argsFor(base: string | null, tip: string, area?: Area) {
  if (!area) return diffArgs(base, tip)
  return [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--ignore-submodules=none',
    '-M',
    ...(area === 'staged' ? ['--cached'] : []),
    ...(area === 'unstaged' ? [] : [base ?? emptyTree(tip)]),
  ]
}
async function files(g: Git, base: string | null, tip: string, signal?: AbortSignal, area?: Area) {
  const args = argsFor(base, tip, area)
  const data = (await g.run([...args, '--raw', '--numstat', '-z', '--'], { signal })).split('\0')
  const out: Change[] = []
  let i = 0
  while (data[i]?.startsWith(':')) {
    const [a, b, , , code] = data[i++].slice(1).split(' ')
    const old = data[i++],
      status = code[0],
      path = status === 'R' || status === 'C' ? data[i++] : old
    out.push({
      old,
      path,
      status,
      base,
      tip,
      ...(area ? { area } : {}),
      submodule: a === '160000' || b === '160000',
      add: -1,
      del: -1,
    })
  }
  const byPath = new Map(out.map((f) => [f.path, f]))
  while (data[i]) {
    const stat = data[i++],
      m = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(stat)
    if (!m) throw Error(g.t('Cannot read file statistics from Git.'))
    let path = m[3]
    if (!path) {
      i++
      path = data[i++]
    }
    const f = byPath.get(path)
    if (f) {
      f.add = m[1] === '-' ? -1 : Number(m[1])
      f.del = m[2] === '-' ? -1 : Number(m[2])
    }
  }
  return out
}
export async function compareSnapshots(
  g: Git,
  base: string | null,
  tip: string | null,
  area: Area | undefined,
  common: boolean,
  signal?: AbortSignal
) {
  if (Boolean(tip) === Boolean(area) || (common && (!base || !tip))) throw Error(g.t('Invalid selection'))
  if (base) oid.parse(base)
  if (tip) oid.parse(tip)
  if (common) {
    const ancestor = await g.line(['merge-base', base!, tip!], { signal, ok: [1] })
    if (!ancestor) throw Error(g.t('No common ancestor found.'))
    base = ancestor
  }
  if (area && (await g.line(['ls-files', '-u', '-z'], { signal })))
    throw Error(g.t('Resolve conflicts in Source Control first.'))
  const right = tip ?? base ?? (await g.line(['hash-object', '-t', 'tree', '--stdin'], { input: '', signal }))
  const changes = await files(g, base, right, signal, area)
  if (area === 'working' || area === 'unstaged') {
    const names = await g.run(['ls-files', '--others', '--exclude-standard', '-z'], { signal })
    for (const path of names.split('\0'))
      if (path)
        changes.push({
          area,
          old: path,
          path,
          base,
          tip: right,
          status: '?',
          add: -1,
          del: -1,
          submodule: false,
        })
  }
  const data: Review = { linear: true, files: changes, messages: [], order: [] }
  return { data, base }
}
export async function review(g: Git, ids: string[], parent = 0, signal?: AbortSignal): Promise<Review> {
  const selected = await items(g, ids, signal)
  const chain = linearOrder(selected)
  const sorted = chain ?? selected
  const filesOut: Change[] = []
  if (chain) filesOut.push(...(await files(g, chain[0].parents[0] ?? null, chain.at(-1)!.id, signal)))
  else {
    for (const c of selected) {
      signal?.throwIfAborted()
      if (parent >= Math.max(1, c.parents.length)) throw Error(g.t('Unknown parent'))
      filesOut.push(...(await files(g, c.parents[parent] ?? null, c.id, signal)))
    }
  }
  return {
    order: sorted.map((c) => c.id),
    messages: sorted.map((c) => c.message),
    files: filesOut,
    linear: !!chain,
  }
}
export async function patch(g: Git, ids: string[], signal?: AbortSignal) {
  const info = await items(g, ids, signal)
  const chain = linearOrder(info)
  const output: Buffer[] = []
  let size = 0
  for (const c of chain ? [chain.at(-1)!] : info.slice().reverse()) {
    const base = (chain?.[0] ?? c).parents[0] ?? null
    const buf = await g.bytes([...diffArgs(base, c.id), '-p', '--binary', '--full-index', '--'], { signal })
    size += buf.length
    if (size > 32000000) throw new TooLarge(g.t('The patch exceeds 32 MB. Select fewer commits.'))
    output.push(buf)
  }
  return Buffer.concat(output)
}
export async function diff(g: Git, f: Change, ignore: boolean, large: boolean, signal?: AbortSignal) {
  if (f.submodule && !large) return { status: 'submodule', text: '' } as const
  if (f.add < 0 && !large) return { status: 'binary', text: '' } as const
  try {
    const args = [
      ...argsFor(f.base, f.tip, f.area),
      '-p',
      '--unified=4',
      ...(ignore ? ['-w'] : []),
      ...(large && f.add < 0 ? ['--binary'] : []),
      '--',
      f.path,
      ...(f.old !== f.path ? [f.old] : []),
    ]
    const text = await g.run(args, { signal, max: large ? 8000000 : 800000 })
    if (!large && text.split('\n', 6001).length > 6000) return { status: 'large', text: '' } as const
    return { status: 'ok', text } as const
  } catch (e) {
    if (!large && e instanceof TooLarge) return { status: 'large', text: '' } as const
    throw e
  }
}
