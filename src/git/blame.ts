import { Git } from './cli'
import { relative } from '../time'
import type { Locale } from '../i18n'

export interface Attribution {
  id: string
  author: string
  email: string
  date: string
  zone: string
  title: string
  line: number
  path: string
  previous?: { id: string; path: string }
}

function unquote(value: string) {
  if (!value.startsWith('"')) return value
  return value
    .slice(1, -1)
    .replace(/\\([0-7]{3}|.)/g, (_, x: string) =>
      x.length === 3
        ? String.fromCharCode(parseInt(x, 8))
        : (({ n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', v: '\v', f: '\f' } as Record<string, string>)[
            x
          ] ?? x)
    )
}

export async function blame(g: Git, path: string, first: number, last: number, signal?: AbortSignal) {
  const result = new Map<number, Attribution>()
  const raw = await g.run(
    ['-c', 'core.quotePath=false', 'blame', '--line-porcelain', '-L', first + ',' + last, '--', path],
    { signal, max: 2000000 }
  )
  let item: Attribution | undefined,
    key = 0
  for (const s of raw.split('\n')) {
    const m = /^([a-f0-9]{40,64}) (\d+) (\d+)/.exec(s)
    if (m) {
      key = +m[3]
      item = { id: m[1], line: +m[2], author: '', email: '', date: '', zone: '', title: '', path }
      continue
    }
    if (!item) continue
    if (s.startsWith('author ')) item.author = s.slice(7)
    if (s.startsWith('author-mail ')) item.email = s.slice(12).replace(/^<|>$/g, '')
    if (s.startsWith('author-time ')) {
      const d = new Date(Number(s.slice(12)) * 1000)
      if (Number.isFinite(+d)) item.date = d.toISOString()
    }
    if (s.startsWith('author-tz ')) item.zone = s.slice(10)
    if (s.startsWith('summary ')) item.title = s.slice(8)
    const prior = /^previous ([a-f0-9]{40,64}) (.*)$/.exec(s)
    if (prior) item.previous = { id: prior[1], path: unquote(prior[2]) }
    if (s.startsWith('filename ')) {
      item.path = unquote(s.slice(9))
      if (!/^0+$/.test(item.id)) result.set(key, item)
      item = undefined
    }
  }
  return result
}

const oneLine = (text: string) => text.replace(/[\r\n\t\u202a-\u202e\u2066-\u2069]/g, ' ')
const trim = (s: string, n: number) =>
  s.length <= n ? s : s.slice(0, n - 1).replace(/[\ud800-\udbff]$/, '') + '…'
export function authoredAt(item: Attribution) {
  const zone = /^([+-])(\d\d)(\d\d)$/.exec(item.zone)
  if (!zone || !item.date) return item.date
  const mins = (Number(zone[2]) * 60 + Number(zone[3])) * (zone[1] === '-' ? -1 : 1)
  const stamp = new Date(Date.parse(item.date) + mins * 60000)
  return stamp.toISOString().slice(0, 19).replace('T', ' ') + ' ' + item.zone
}

export function inlineText(item: Attribution, locale: Locale, format: string, now = Date.now()) {
  const fields: Record<string, string> = {
    author: trim(item.author, 42),
    email: trim(item.email, 75),
    sha: item.id.slice(0, 8),
    ago: relative(item.date, locale, now),
    date: authoredAt(item).slice(0, 10),
    message: trim(item.title, 120),
    line: String(item.line),
    file: item.path,
  }
  const template = format.trim() || '{author} · {ago} · {sha} · {message}'
  return trim(
    oneLine(
      template
        .slice(0, 256)
        .replace(/\{([a-z]+)\}/g, (literal, key) => (Object.hasOwn(fields, key) ? fields[key] : literal))
    ),
    220
  )
}

// Match by original line number in the blamed revision, including moved files.
// Show a bounded excerpt of the actual hunk, never pair unrelated old/new lines.
export function lineExcerpt(raw: string, line: number) {
  const sections = raw.split(/^@@ /m)
  for (const section of sections.slice(1)) {
    const match = /^-\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(section)
    if (!match) continue
    const start = Number(match[1]),
      length = Number(match[2] ?? 1)
    if (line < start || line >= start + length) continue
    const rows = section.split('\n').slice(1)
    const removed = rows.filter((r) => r.startsWith('-'))
    const added = rows.filter((r) => r.startsWith('+'))
    const at = line - start
    if (!added[at]) return ''
    const shown = added.slice(Math.max(0, at - 1), at + 2)
    return [
      ...removed.slice(0, 3),
      ...(removed.length > 3 || at > 1 ? ['…'] : []),
      ...shown,
      ...(at + 2 < added.length ? ['…'] : []),
    ]
      .map((s) => trim(s, 160))
      .join('\n')
  }
  return ''
}

type BlameSummary = { body: string; files: number; added: number; removed: number }
const summaries = new WeakMap<Git, Map<string, BlameSummary>>()
async function summary(g: Git, id: string, signal: AbortSignal) {
  const cache = summaries.get(g) ?? new Map<string, BlameSummary>()
  summaries.set(g, cache)
  const hit = cache.get(id)
  if (hit) return hit
  const raw = await g.run(
    [
      'log',
      '-1',
      '--no-show-signature',
      '--no-ext-diff',
      '--no-textconv',
      '--no-notes',
      '-M',
      '-l200',
      '--diff-merges=first-parent',
      '--shortstat',
      '--format=%b%x00',
      id,
      '--',
    ],
    {
      signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      max: 96000,
    }
  )
  const [body, stats = ''] = raw.split('\0')
  const result = {
    body: trim(body.trim(), 900),
    files: Number(/(\d+) files? changed/.exec(stats)?.[1] ?? 0),
    added: Number(/(\d+) insertions?/.exec(stats)?.[1] ?? 0),
    removed: Number(/(\d+) deletions?/.exec(stats)?.[1] ?? 0),
  }
  if (cache.size >= 32) cache.delete(cache.keys().next().value!)
  cache.set(id, result)
  return result
}
export async function details(g: Git, item: Attribution, lineText: string, signal: AbortSignal) {
  const previous = item.previous
  const [commit, excerpt] = await Promise.all([
    summary(g, item.id, signal).catch(() => ({ body: '', files: 0, added: 0, removed: 0 })),
    previous
      ? g
          .run(
            [
              'diff',
              '--no-ext-diff',
              '--no-textconv',
              '--unified=0',
              '--inter-hunk-context=0',
              '--no-color',
              '-M',
              previous.id,
              item.id,
              '--',
              item.path,
              ...(item.path === previous.path ? [] : [previous.path]),
            ],
            { max: 600000, signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]) }
          )
          .then((raw) => lineExcerpt(raw, item.line))
          .catch(() => '')
      : Promise.resolve('+' + trim(lineText, 160)),
  ])
  signal.throwIfAborted()
  return { ...commit, excerpt }
}
