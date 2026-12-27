import type { Action, Commit, Meta } from './protocol'
import { translate, type Locale, type Message } from './i18n'
export function linearOrder<T extends { id: string; parents: string[] }>(list: T[]) {
  const byId = new Map(list.map((c) => [c.id, c]))
  const parents = new Set(list.map((c) => c.parents[0]))
  const tip = list.find((c) => !parents.has(c.id))
  const order: T[] = []
  let current = tip
  while (current && current.parents.length < 2 && order.length < list.length) {
    order.unshift(current)
    current = byId.get(current.parents[0])
  }
  return order.length === list.length ? order : undefined
}
// Only draw conclusions that follow from the loaded graph. Missing history
// (pagination, a filter or a folded branch) is checked in Git during preview.
export function ancestry(meta: Meta | undefined, loaded: Commit[]) {
  const commits = new Map(loaded.map((c) => [c.id, c]))
  function walk(tips: string[]) {
    const seen = new Set<string>()
    let complete = true
    while (tips.length) {
      const id = tips.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      const c = commits.get(id)
      if (!c) complete = false
      else for (const parent of c.parents) tips.push(parent)
    }
    return { seen, complete }
  }
  const head = walk(meta?.head ? [meta.head] : [])
  const published = walk(meta?.refs.filter((r) => r.kind === 'remotes').map((r) => r.id) ?? [])
  return { commits, head, published }
}

export function actionReasons(
  meta: Meta | undefined,
  graph: ReturnType<typeof ancestry>,
  rows: { commit: Commit }[],
  selected: Set<string>,
  locale: Locale
) {
  const t = (key: Message) => translate(locale, key)
  const reasons: Record<Action, string> = { squash: '', 'cherry-pick': '', revert: '' }
  const all = (why: string) => ({ squash: why, 'cherry-pick': why, revert: why })
  if (!meta?.branch || !meta.head) return all(t('Check out a local branch first.'))
  if (meta.shallow) return all(t('Cannot establish safe ancestry in a shallow repository.'))
  const items: Commit[] = []
  for (const id of selected) {
    const c = graph.commits.get(id) ?? rows.find((r) => r.commit.id === id)?.commit
    if (!c) return all(t('Wait for history to finish loading.'))
    items.push(c)
  }
  if (!items.length) return all(t('Invalid selection'))
  if (items.some((c) => c.parents.length > 1)) return all(t('Selection includes a merge commit.'))
  if (items.some((c) => graph.head.seen.has(c.id)))
    reasons['cherry-pick'] = t('Already on the current branch.')
  if (graph.head.complete && items.some((c) => !graph.head.seen.has(c.id)))
    reasons.revert = t('Select commits from the current branch.')
  const current = meta.refs.find((r) => r.kind === 'heads' && r.name === meta.branch)
  const remote = meta.refs.filter((r) => r.kind === 'remotes')
  const tracking = remote.find((r) => current?.upstream === 'refs/remotes/' + r.name)
  const chain = linearOrder(items)
  if (items.length < 2 || items.some((c) => !c.parents.length))
    reasons.squash = t('Select at least two non-root commits.')
  else if (!chain) reasons.squash = t('The selection must contain consecutive commits.')
  else if (reasons.revert) reasons.squash = reasons.revert
  else if (graph.published.seen.has(chain[0].id))
    reasons.squash = t('A remote branch already contains this range.')
  else if ((remote.length || meta.remotes?.length || current?.upstream) && !tracking)
    reasons.squash = t('Cannot verify the local range. Check tracking branch and remote history.')
  else {
    let id = meta.head
    for (let n = 0; id !== chain.at(-1)!.id; n++) {
      const c = graph.commits.get(id)
      if (!c) break
      if (c.parents.length !== 1 || n >= 500) {
        reasons.squash = t(
          'Range must lie on the current first-parent chain without later merges (max 500 replays).'
        )
        break
      }
      id = c.parents[0]
    }
  }
  return reasons
}
