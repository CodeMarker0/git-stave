<script setup lang="ts">
import { computed, shallowRef, ref, onMounted, onUnmounted, nextTick, watch } from 'vue'
import type {
  Bridge,
  Mutation,
  Change,
  Ref as GitRef,
  Commit,
  Action,
  Plan,
  Response,
  Summary,
} from '../src/protocol'
import { serialize, quote, parse, type Term } from '../src/query'
import { short, t, locale } from './client'
import History from './History.vue'
import PushDialog from './PushDialog.vue'
import ComparisonView, { type Comparison } from './Comparison.vue'
import Inspector from './Inspector.vue'
import { useHistory } from './useHistory'
const p = defineProps<{ bridge: Bridge }>()
const {
  root,
  repos,
  meta,
  table,
  width,
  height,
  small,
  prefs,
  scope,
  reasons,
  input,
  query,
  filters,
  draft,
  find,
  syntax,
  showBack,
  terms,
  flat,
  hits,
  matches,
  rows,
  busy,
  searching,
  more,
  version,
  progress,
  selected,
  folded,
  parent,
  data,
  file,
  patch,
  current,
  error,
  reviewError,
  toast,
  line,
  inspecting,
  ids,
  names,
  call,
  cancel,
  choose,
  copy,
  close,
  open,
  loadAuthors,
  changeScope,
  fold,
  back,
  locate,
  step,
  mode,
  type,
  submit,
  refresh,
  page,
  select,
  inspect,
  preview,
  start,
  stop,
  notify,
} = useHistory(p.bridge)
const mac = navigator.platform.includes('Mac')
const bar = ref<HTMLInputElement>(),
  popup = ref<HTMLElement>(),
  menu = ref(''),
  dialog = ref(''),
  x = ref(0),
  y = ref(0),
  context = ref<Commit>()
const reference = shallowRef<GitRef>()
const refChoices = shallowRef<GitRef[]>([])
const switching = ref(false)
const pushSource = shallowRef<GitRef>()
const currentBranch = computed(() =>
  meta.value?.refs.find(
    (r) => r.kind === 'heads' && r.name === meta.value?.branch && r.id === meta.value?.head
  )
)
const invalidDraft = computed(() => !!syntax.value || draft.value !== query.value)
const writesBlocked = computed(
  () => switching.value || writing.value || busy.value || searching.value || invalidDraft.value
)
function startPush(source?: GitRef) {
  if (!source || source.kind !== 'heads' || writesBlocked.value) return
  hide()
  pushSource.value = source
  dialog.value = 'push'
}
function pushed(result: Response) {
  writing.value = false
  dismiss()
  notify(result)
}
function composing(e: KeyboardEvent) {
  return e.isComposing || e.keyCode === 229
}
function searchKey(e: KeyboardEvent) {
  if (composing(e)) return
  if (e.key === 'Enter') {
    e.preventDefault()
    if (find.value && draft.value === query.value) step(e.shiftKey ? -1 : 1)
    else submit()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (!invalidDraft.value) focusFirst()
  }
}
const refKey = (r: GitRef) => 'refs/' + r.kind + '/' + r.name
const isCurrent = (r: GitRef) => r.kind === 'heads' && (r.name === meta.value?.branch || r.name === 'HEAD')
function checkedOut(r: GitRef) {
  if (r.kind !== 'remotes') return isCurrent(r)
  const local = meta.value?.refs.filter((x) => x.kind === 'heads' && x.upstream === refKey(r)) ?? []
  return local.length === 1 && isCurrent(local[0])
}
const refIcon = (r: GitRef) => (r.kind === 'tags' ? 'tag' : r.kind === 'remotes' ? 'cloud' : 'git-branch')
function referenceMenu(e: MouseEvent, r: GitRef) {
  reference.value = r
  show('reference', e)
}
function referenceList(e: MouseEvent, refs: GitRef[]) {
  refChoices.value = refs
  show('ref-list', e)
}
function goToRef(r: GitRef) {
  hide()
  locate(r.id)
}
function checkout(r: GitRef) {
  if (writesBlocked.value || r.kind === 'tags' || checkedOut(r)) return
  hide()
  switching.value = true
  call({ op: 'switch', kind: r.kind, name: r.name, id: r.id }, (res) => {
    switching.value = false
    if (res.type === 'switched') {
      choose(root.value)
      notify({ type: 'notice', text: t('Switched to {0}', res.branch), refresh: false })
    } else if (res.type === 'error') {
      dialog.value = 'switch'
      problem.value = res.message
      refresh()
    } else notify(res)
  })
}
function unavailable(a: Action) {
  return writesBlocked.value ? t('Wait for history to finish loading.') : reasons.value[a]
}
function compare() {
  if (inspecting.value) close()
  else open()
}
function copyMessages() {
  if (data.value) copy(data.value.messages.join('\n\n'))
  else
    call(
      { op: 'review', ids: ids.value, parent: 0 },
      (res) => {
        if (res.type === 'review') copy(res.data.messages.join('\n\n'))
        else notify(res)
      },
      'review'
    )
}
const comparing = shallowRef<Comparison>()
const pinned = ref('')
const fileMenu = shallowRef<Change>()
const mutationAction = ref<Mutation['action']>('branch')
const refName = ref(''),
  refNote = ref(''),
  originalName = ref(''),
  startId = ref('')
const contained = shallowRef<GitRef[]>()
const mutationLabel = computed(() =>
  t(
    mutationAction.value === 'tag'
      ? 'Create tag'
      : mutationAction.value === 'branch'
        ? 'Create branch'
        : 'Rename branch'
  )
)
const title = computed(() => {
  switch (dialog.value) {
    case 'push':
      return t('Push branch')
    case 'switch':
      return t('Branch switch failed')
    case 'info':
      return t('Commit details')
    case 'references':
      return t('Branches and tags containing commit')
    case 'compare':
      return t(comparing.value?.tip ? 'Compare snapshots' : 'Working changes')
    case 'ref-edit':
      return mutationLabel.value
    case 'failure':
      return t('Operation failed')
    default:
      return t('{0} preview', actionName(action.value))
  }
})
const targetId = computed(() =>
  menu.value === 'reference'
    ? reference.value?.id
    : menu.value === 'context'
      ? context.value?.id
      : meta.value?.head
)
function snapshots(base: string | null, tip: string | null, path?: string, label?: string) {
  hide()
  comparing.value = { base, tip, path, title: label }
  dialog.value = 'compare'
}
function pin(id: string) {
  hide()
  pinned.value = id
}
function showFile(e: MouseEvent, f: Change) {
  fileMenu.value = f
  show('fileMenu', e)
}
function openHistory(path: string) {
  hide()
  pickPath(path)
}
function newReference(action: Mutation['action'], id: string, previous = '') {
  if (writesBlocked.value) return
  hide()
  mutationAction.value = action
  refName.value = originalName.value = previous
  startId.value = id
  refNote.value = problem.value = ''
  dialog.value = 'ref-edit'
}
watch([refName, refNote], () => {
  if (dialog.value === 'ref-edit') problem.value = ''
})
function createReference() {
  if (!refName.value || writesBlocked.value) return
  const base = { name: refName.value, id: startId.value }
  const op: Mutation =
    mutationAction.value === 'rename'
      ? { ...base, action: 'rename', previous: originalName.value }
      : mutationAction.value === 'tag'
        ? { ...base, action: 'tag', annotation: refNote.value }
        : { ...base, action: 'branch' }
  writing.value = true
  problem.value = ''
  call({ op: 'reference', mutation: op }, (res) => {
    writing.value = false
    if (res.type === 'error') {
      problem.value = res.message
      return
    }
    if (res.type === 'notice' && !res.refresh) return
    dismiss()
    notify(res)
  })
}
function showContaining(id: string) {
  hide()
  contained.value = undefined
  dialog.value = 'references'
  call({ op: 'refs', id }, (r) => {
    if (dialog.value !== 'references') return
    if (r.type === 'refs') contained.value = r.refs
    else if (r.type === 'error') problem.value = r.message
  })
}
function navigate(id: string) {
  hide()
  if (dialog.value) dismiss()
  locate(id)
}
function quick(op: 'jump' | 'stash' | 'fetch' | 'scm') {
  if (writing.value || switching.value) return
  hide()
  if (op === 'fetch') writing.value = true
  call({ op }, (r) => {
    if (op === 'fetch') writing.value = false
    if (r.type === 'error') {
      problem.value = r.message
      dialog.value = 'failure'
    } else if (r.type === 'jump') navigate(r.id)
    else if (r.type === 'stash') snapshots(r.base, r.id, undefined, r.label)
    else notify(r)
  })
}
const editing = ref<number[]>([])
let values: Term[] = []
const fieldError = ref('')
let trigger: HTMLElement | undefined
const author = ref(''),
  path = ref(''),
  branch = ref(''),
  startDay = ref(''),
  endDay = ref(''),
  noMerge = ref(false),
  refFilter = ref('')
const nav = computed(() => prefs.value.nav && !small.value)
const available = computed(() => width.value - (nav.value ? prefs.value.navWidth : 0))
const compact = computed(() => available.value < 960)
const branchTerm = computed(() =>
  terms.value
    .filter((term) => term.key === 'branch')
    .map((term) => term.value)
    .join(', ')
)
const scopeLabel = computed(
  () =>
    branchTerm.value ||
    (scope.value === 'all'
      ? t('All branches')
      : scope.value === 'current'
        ? t('Current branch')
        : scope.value.replace(/^refs\/[^/]+\//, ''))
)
const groups = computed(() =>
  ['favorites', 'heads', 'remotes', 'tags'].map((kind, i) => ({
    label: [t('Favorites'), t('Local branches'), t('Remotes'), t('Tags')][i],
    items:
      meta.value?.refs.filter(
        (r) =>
          (kind === 'favorites' ? prefs.value.favorites.includes(r.name) : r.kind === kind) &&
          r.name.toLowerCase().includes(refFilter.value.toLowerCase())
      ) ?? [],
  }))
)
const authors = computed(() =>
  names.value.filter((n) => n.toLowerCase().includes(author.value.toLowerCase())).slice(0, 30)
)
const summary = shallowRef<Summary>()
const selectionKey = computed(() =>
  [root.value, meta.value?.head, meta.value?.branch, ...ids.value].join('|')
)
const plan = ref<Plan>(),
  message = ref(''),
  problem = ref(''),
  writing = ref(false),
  action = ref<Action>('squash')
const actions = ['squash', 'cherry-pick', 'revert'] as const
const actionName = (a: Action) => (a === 'cherry-pick' ? 'Cherry-pick' : a === 'revert' ? 'Revert' : 'Squash')
const count = computed(() => new Set(data.value?.files.map((f) => f.path)).size)
const density = [24, 28, 32]
const visibleViews = ['showAuthor', 'showDate', 'showSha'] as const
function toggleOption(list: string[], item: string) {
  const i = list.indexOf(item)
  if (i >= 0) list.splice(i, 1)
  else list.push(item)
}
function hide() {
  if (popup.value?.contains(document.activeElement)) trigger?.focus({ preventScroll: true })
  menu.value = ''
}
function dismiss() {
  if (writing.value) return
  if (dialog.value === 'references') cancel('refs')
  dialog.value = ''
  comparing.value = undefined
  plan.value = undefined
  summary.value = undefined
  message.value = ''
  problem.value = ''
}
function show(name: string, e: MouseEvent, c?: Commit) {
  if (c && !selected.value.has(c.id)) select(rows.value.findIndex((r) => r.commit.id === c.id))
  if (menu.value === name && name !== 'context' && name !== 'reference') {
    hide()
    return
  }
  menu.value = name
  context.value = c
  trigger = e.currentTarget as HTMLElement
  const rect = trigger.getBoundingClientRect()
  fieldError.value = ''
  const pointer = (c || e.type === 'contextmenu') && (e.clientX || e.clientY)
  x.value = pointer ? e.clientX : rect.left
  y.value = pointer ? e.clientY : rect.bottom + 4
  if (isField(name) || name === 'filter') {
    if (name === 'authorFilter' || name === 'filter') loadAuthors()
    try {
      values = parse(draft.value, locale.value)
    } catch {
      hide()
      submit()
      bar.value?.focus()
      return
    }
    editing.value = []
    const field = (keys: string[]) => {
      const index = values.findIndex((a) => keys.includes(a.key))
      if (index === -1) return ''
      editing.value.push(index)
      return values[index].value
    }
    author.value = field(['author', 'me'])
    path.value = field(['path'])
    branch.value = field(['branch'])
    startDay.value = values.find((a) => a.key === 'after')?.value ?? ''
    endDay.value = values.find((a) => a.key === 'before')?.value ?? ''
    noMerge.value = values.some((a) => a.key === 'exclude')
  }
  refFilter.value = ''
  nextTick(() => {
    const el = popup.value
    if (!el) return
    x.value = Math.max(4, Math.min(x.value, innerWidth - el.offsetWidth - 6))
    y.value = Math.max(4, Math.min(y.value, innerHeight - el.offsetHeight - 6))
    const focus = el.querySelector<HTMLElement>('input') ?? el.querySelector<HTMLElement>('button')
    focus?.focus({ preventScroll: true })
    if (focus instanceof HTMLInputElement && focus.type === 'text') focus.select()
  })
}
const fields = computed(() =>
  [
    { id: 'authorFilter', label: t('Author'), icon: 'person', keys: ['author', 'me'] },
    { id: 'dateFilter', label: t('Date'), icon: 'calendar', keys: ['after', 'before'] },
    { id: 'pathFilter', label: t('Path'), icon: 'folder', keys: ['path'] },
  ].map((item) => {
    const selected = terms.value.filter((a) => item.keys.includes(a.key))
    const value =
      item.id === 'dateFilter' && selected.length
        ? (selected.find((a) => a.key === 'after')?.value || '…') +
          ' – ' +
          (selected.find((a) => a.key === 'before')?.value || '…')
        : selected.map((a) => a.value).join(', ')
    return { ...item, value }
  })
)
const isField = (name: string) => fields.value.some((item) => item.id === name)
const paths = computed(() =>
  Array.from(new Set(data.value?.files.map((f) => f.path)))
    .filter((p) => p.toLowerCase().includes(path.value.toLowerCase()))
    .slice(0, 8)
)
function setField(keys: string[], additions: Term[]) {
  let raw: Term[]
  try {
    raw = parse(input.value, locale.value)
  } catch {
    submit()
    hide()
    bar.value?.focus()
    return
  }
  try {
    parse(additions.map(serialize).join(' '), locale.value)
  } catch (e) {
    fieldError.value = (e as Error).message
    return
  }
  const keep = (term: Term) => !keys.includes(term.key)
  submit(raw.filter(keep).map(serialize).join(' '), [...filters.value.filter(keep), ...additions])
  hide()
}
function removeTerm(index: number) {
  // Chips describe the last accepted query, never overwrite an in-flight edit.
  if (draft.value !== query.value) return
  const rawCount = terms.value.length - filters.value.length
  submit(
    terms.value
      .slice(0, rawCount)
      .filter((_, i) => i !== index)
      .map(serialize)
      .join(' '),
    filters.value.filter((_, i) => i + rawCount !== index)
  )
}
function applyField(clear = false) {
  const field = fields.value.find((item) => item.id === menu.value)
  if (!field) return
  const next: Term[] = []
  if (!clear) {
    if (menu.value === 'authorFilter' && author.value.trim())
      next.push({ key: author.value.trim() === '@me' ? 'me' : 'author', value: author.value.trim() })
    if (menu.value === 'pathFilter' && path.value) next.push({ key: 'path', value: path.value })
    if (menu.value === 'dateFilter') {
      if (startDay.value) next.push({ key: 'after', value: startDay.value })
      if (endDay.value) next.push({ key: 'before', value: endDay.value })
    }
  }
  setField(field.keys, next)
}
function recent(days: number) {
  const day = new Date()
  const localDay = () =>
    [
      day.getFullYear(),
      String(day.getMonth() + 1).padStart(2, '0'),
      String(day.getDate()).padStart(2, '0'),
    ].join('-')
  day.setDate(day.getDate() - days + 1)
  startDay.value = localDay()
  day.setDate(day.getDate() + days)
  endDay.value = localDay()
  applyField()
}
function apply() {
  const q = values
    .filter((a, i) => !editing.value.includes(i) && !['after', 'before', 'exclude'].includes(a.key))
    .map(serialize)
  if (author.value.trim()) q.push(author.value === '@me' ? '@me' : 'author:' + quote(author.value.trim()))
  if (path.value) q.push('path:' + quote(path.value))
  if (branch.value) q.push('branch:' + quote(branch.value))
  if (startDay.value) q.push('after:' + startDay.value)
  if (endDay.value) q.push('before:' + endDay.value)
  if (noMerge.value) q.push('-is:merge')
  hide()
  submit(q.join(' '))
}
function clearAll() {
  submit('')
  if (scope.value !== 'all') changeScope('all')
}
function scopeTo(s: string) {
  hide()
  if (branchTerm.value) setField(['branch'], [])
  changeScope(s)
}
function keyboard(e: KeyboardEvent) {
  if (composing(e)) return
  if (
    e.key === 'Escape' &&
    e.target instanceof HTMLInputElement &&
    (menu.value === 'filter' || isField(menu.value))
  ) {
    hide()
    e.preventDefault()
    return
  }
  if (e.key === 'Escape') {
    if (dialog.value) dismiss()
    else if (menu.value) hide()
    else if (pinned.value) pinned.value = ''
    else if (showBack.value) back()
    else if (draft.value || query.value || syntax.value) submit('')
    else if (scope.value !== 'all') scopeTo('all')
    else if (inspecting.value) close()
    else return
    e.preventDefault()
    return
  }
  if (dialog.value) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g' && meta.value) {
    e.preventDefault()
    if (invalidDraft.value) bar.value?.focus()
    else quick('jump')
    return
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !window.getSelection()?.toString()) {
    e.preventDefault()
    hide()
    bar.value?.focus()
    bar.value?.select()
  }
}
function planFor(a: Action) {
  hide()
  if (unavailable(a)) return
  if (dialog.value || !ids.value.length || writing.value) return
  const key = selectionKey.value
  action.value = a
  dialog.value = 'plan'
  plan.value = undefined
  problem.value = ''
  call({ op: 'plan', ids: ids.value, action: a }, (r) => {
    if (dialog.value !== 'plan' || key !== selectionKey.value || problem.value) return
    if (r.type === 'error') problem.value = r.message
    if (r.type === 'plan') {
      if (r.plan.branch !== meta.value?.branch || r.plan.head !== meta.value?.head || r.plan.action !== a) {
        problem.value = t('Review the selection again. The repository or selection changed.')
        return
      }
      summary.value = r.summary
      plan.value = r.plan
      message.value = r.plan.message
    }
  })
}
watch(root, () => {
  pinned.value = ''
  hide()
  switching.value = false
  writing.value = false
  dismiss()
})
watch(selectionKey, () => {
  if (dialog.value === 'plan' && !writing.value && !problem.value) {
    problem.value = t('Review the selection again. The repository or selection changed.')
    plan.value = undefined
  }
})
function run() {
  if (!plan.value || writing.value) return
  writing.value = true
  call({ op: 'apply', token: plan.value.token, message: message.value }, (r: Response) => {
    writing.value = false
    if (r.type === 'error') {
      problem.value = r.message
      plan.value = undefined
      refresh()
    } else if (r.type !== 'notice' || r.refresh) {
      dismiss()
      notify(r)
    }
  })
}
function manage() {
  hide()
  dismiss()
  call({ op: 'manage' })
}
function resize() {
  width.value = innerWidth
  height.value = innerHeight
  hide()
}
function outside(e: PointerEvent) {
  if (!popup.value?.contains(e.target as Node) && !(e.target as HTMLElement).closest('[aria-haspopup]'))
    hide()
}
function setParent(n: number) {
  parent.value = n
  inspect()
}
function focusFirst() {
  if (rows.value.length) {
    select(0)
    table.value?.go(0, true)
  }
}
function pickPath(s: string) {
  submit('path:' + quote(s))
}
function openInfo() {
  dialog.value = 'info'
  hide()
}
const modal = ref<HTMLDialogElement>()
watch(writing, async (value) => {
  if (value || !dialog.value) return
  await nextTick()
  if (!modal.value?.open) return
  const selector =
    dialog.value === 'push'
      ? '[name=destination]'
      : dialog.value === 'ref-edit'
        ? '[name=refName]'
        : 'textarea, .actions .primary'
  modal.value.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
})
watch(dialog, async (value) => {
  await nextTick()
  if (value) {
    if (!modal.value?.open) modal.value?.showModal()
    if (value === 'push') {
      modal.value?.querySelector<HTMLElement>('select[name=remote]:invalid, input[name=destination]')?.focus()
    }
    if (value === 'ref-edit') {
      const input = modal.value?.querySelector<HTMLInputElement>('input[name=refName]')
      input?.focus()
      input?.select()
    }
  } else modal.value?.close()
})
onMounted(() => {
  start()
  window.addEventListener('resize', resize)
  window.addEventListener('keydown', keyboard)
  window.addEventListener('pointerdown', outside)
})
onUnmounted(() => {
  stop()
  window.removeEventListener('resize', resize)
  window.removeEventListener('keydown', keyboard)
  window.removeEventListener('pointerdown', outside)
})
</script>
<template>
  <main :class="{ small, compact }">
    <header class="toolbar bar">
      <button
        class="icon"
        :class="{ on: nav }"
        :title="t('Branch navigator')"
        :disabled="!meta"
        @click="small ? show('scope', $event) : (prefs.nav = !prefs.nav)"
      >
        <Icon name="layout-sidebar-left" />
      </button>
      <button class="repo" aria-haspopup="menu" :title="t('Switch repository')" @click="show('repo', $event)">
        <Icon name="repo" /><span class="ellipsis">{{
          repos.find((r) => r.key === root)?.name || t('Repository')
        }}</span
        ><Icon name="chevron-down" />
      </button>
      <span class="divider" />
      <span v-if="meta?.shallow" class="warning" :title="t('Only locally available commits are shown')">{{
        t('Shallow')
      }}</span>
      <div class="search bar" :class="{ invalid: syntax }">
        <Icon name="search" />
        <input
          ref="bar"
          name="search"
          autocomplete="off"
          v-model="input"
          spellcheck="false"
          :aria-label="t('Search history')"
          :placeholder="small ? t('Search') : t('Search commits…')"
          @input="type"
          @compositionstart="type"
          @keydown="searchKey"
        />
        <kbd v-if="!input && !compact">{{ mac ? '⌘ F' : 'Ctrl F' }}</kbd>
        <button v-if="input" class="icon" :title="t('Clear search (Esc)')" @click="submit('', filters)">
          <Icon name="close" />
        </button>
        <button class="mode" :class="{ on: find }" :title="t('Switch between Filter and Find')" @click="mode">
          {{ find ? t('Find') : t('Filter') }}<Icon name="arrow-swap" />
        </button>
        <div v-if="syntax" role="alert" class="syntax">{{ syntax }}</div>
      </div>
      <div class="facets bar" role="group" :aria-label="t('Filters')">
        <button
          class="scope"
          :class="{ on: scope !== 'all' || branchTerm }"
          :title="scopeLabel"
          aria-haspopup="dialog"
          :aria-expanded="menu === 'scope'"
          @click="show('scope', $event)"
        >
          <Icon
            :name="
              scope.startsWith('refs/tags/')
                ? 'tag'
                : scope.startsWith('refs/remotes/')
                  ? 'cloud'
                  : 'git-branch'
            "
          /><span class="ellipsis">{{ scopeLabel }}</span
          ><Icon name="chevron-down" />
        </button>
        <button
          v-if="scope !== 'all' || branchTerm"
          class="icon clear-scope"
          :title="t('Clear branch or tag filter')"
          @click="scopeTo('all')"
        >
          <Icon name="close" />
        </button>
        <button
          v-for="item in fields"
          :key="item.id"
          :class="['facet', item.id, { on: item.value || menu === item.id }]"
          :title="item.label + (item.value ? ' · ' + item.value : '')"
          :aria-label="item.label"
          aria-haspopup="dialog"
          :aria-expanded="menu === item.id"
          @click="show(item.id, $event)"
        >
          <Icon :name="item.icon" /><span class="ellipsis">{{ item.value || item.label }}</span
          ><Icon name="chevron-down" />
        </button>
      </div>
      <button
        class="icon"
        :class="{ on: menu === 'filter' || terms.some((a) => a.key === 'exclude') }"
        aria-haspopup="dialog"
        :title="t('Filters')"
        @click="show('filter', $event)"
      >
        <Icon name="filter" />
      </button>
      <button
        class="push-button"
        :title="
          currentBranch
            ? t('Push {0}…', currentBranch.name)
            : t('Push requires a local branch with at least one commit.')
        "
        :aria-label="t('Push…')"
        :disabled="!currentBranch || writesBlocked"
        @click="startPush(currentBranch)"
      >
        <Icon name="cloud-upload" /><span>{{ t('Push') }}</span>
      </button>
      <button
        class="icon work-button"
        :disabled="!meta"
        :title="t('Working changes')"
        @click="snapshots(meta!.head || null, null)"
      >
        <Icon name="diff" />
      </button>
      <button
        class="icon head-button"
        :disabled="!meta?.head"
        :title="t('Go to HEAD')"
        @click="navigate(meta!.head)"
      >
        <Icon name="target" />
      </button>
      <button class="icon" :title="t('Refresh')" @click="refresh"><Icon name="refresh" /></button>
      <button class="icon" aria-haspopup="menu" :title="t('Layout')" @click="show('layout', $event)">
        <Icon name="layout" />
      </button>
      <button class="icon" aria-haspopup="menu" :title="t('More actions')" @click="show('more', $event)">
        <Icon name="ellipsis" />
      </button>
      <div v-if="progress || switching" class="progress"></div>
    </header>
    <div v-if="pinned" class="conditions pin-note bar">
      <Icon name="pin" /><span class="fill ellipsis">{{
        t('Pick a commit or branch to compare with {0}.', short(pinned))
      }}</span>
      <button v-if="meta?.head && meta.head !== pinned" class="link" @click="snapshots(pinned, meta!.head)">
        {{ t('Compare with HEAD') }}
      </button>
      <button class="icon" :title="t('Close (Esc)')" @click="pinned = ''"><Icon name="close" /></button>
    </div>
    <div v-if="query" class="conditions bar">
      <button v-if="showBack" class="back" @click="back">
        <Icon name="arrow-left" />{{ t('Back to results') }}
      </button>
      <div class="chips fill">
        <button
          v-for="(term, i) in terms"
          :key="i"
          class="chip"
          :title="serialize(term)"
          :disabled="draft !== query"
          @click="removeTerm(i)"
        >
          <span class="ellipsis">{{ serialize(term) }}</span><Icon name="close" />
        </button>
      </div>
      <span role="status">{{
        searching
          ? t('Found {0} · searching…', hits.length)
          : t(hits.length === 1 ? '{0} result' : '{0} results', hits.length)
      }}</span>
      <template v-if="find"
        ><button class="icon" :title="t('Previous match')" @click="step(-1)">
          <Icon name="arrow-up" /></button
        ><button class="icon" :title="t('Next match')" @click="step(1)">
          <Icon name="arrow-down" /></button
      ></template>
      <button class="link" @click="clearAll">{{ t('Clear all') }}</button>
    </div>
    <div v-if="error || !meta" class="empty">
      <template v-if="!busy">
        <Icon :name="error ? 'warning' : 'repo'" />
        <strong>{{ error ? t('Unable to read history') : t('No Git repository') }}</strong>
        <span>{{ error || t('Open a folder containing a Git repository.') }}</span>
        <button class="primary" @click="refresh">{{ t('Retry') }}</button>
      </template>
    </div>
    <div v-else class="workspace">
      <template v-if="nav">
        <aside :style="{ width: prefs.navWidth + 'px' }">
          <input v-model="refFilter" :placeholder="t('Find references')" />
          <template v-for="g in groups" :key="g.label">
            <template v-if="g.items.length">
              <div class="caption">{{ g.label }}</div>
              <div
                v-for="r in g.items"
                :key="r.kind + r.name"
                class="branch-row bar"
                @contextmenu.stop.prevent="referenceMenu($event, r)"
              >
                <button class="fill" :class="{ on: isCurrent(r) }" :title="r.name" @click="goToRef(r)">
                  <Icon :name="r.kind === 'tags' ? 'tag' : 'git-branch'" /><span class="ellipsis">{{
                    r.name
                  }}</span>
                </button>
                <button
                  class="icon ref-actions"
                  aria-haspopup="menu"
                  :title="t('Reference actions')"
                  @click="referenceMenu($event, r)"
                >
                  <Icon name="ellipsis" />
                </button>
                <button
                  class="icon"
                  :title="t('Prioritize lane')"
                  :class="{ on: prefs.pins.includes(r.name) }"
                  @click="
                    () => {
                      toggleOption(prefs.pins, r.name)
                      refresh()
                    }
                  "
                >
                  <Icon name="pin" />
                </button>
                <button class="icon" :title="t('Favorite')" @click="toggleOption(prefs.favorites, r.name)">
                  <Icon :name="prefs.favorites.includes(r.name) ? 'star-full' : 'star-empty'" />
                </button>
              </div>
            </template>
          </template>
        </aside>
        <Split v-model="prefs.navWidth" :min="150" :max="340" :reset="190" :label="t('Navigator width')" />
      </template>
      <div class="upper">
        <History
          ref="table"
          :rows="rows"
          :version="version"
          :prefs="prefs"
          :meta="meta"
          :flat="flat"
          :selected="selected"
          :expanded="inspecting"
          :matches="matches"
          :folded="folded"
          :more="more"
          :busy="busy"
          :compact="compact"
          :small="small"
          @select="select"
          @more="page()"
          @copy="copy"
          @locate="locate"
          @fold="fold"
          @menu="(e, c) => show('context', e, c)"
          @reference="referenceMenu"
          @references="referenceList"
          @compare="compare"
        >
          <div v-if="!rows.length && !busy && !searching" class="empty">
            <Icon :name="query ? 'search' : 'git-commit'" />
            <strong>{{ query ? t('No matching commits') : t('No commits here yet') }}</strong>
            <span>{{
              query
                ? t('Try a shorter message or remove a filter.')
                : t('Create your first commit, then refresh.')
            }}</span>
            <button v-if="query" class="link" @click="clearAll">
              {{ t('Clear filters') }}
            </button>
          </div>
          <template #details
            ><Inspector
              :data="data"
              :file="file"
              :commit="current"
              :patch="patch"
              :prefs="prefs"
              :parent="parent"
              :error="reviewError"
              :line="line"
              @pick="preview"
              @close="close"
              @parent="setParent"
              @full="openInfo"
              @editor="(f) => call({ op: 'editor', file: f })"
              @copy="copy"
              @large="file && preview(file, true)"
              @file-menu="showFile"
          /></template>
        </History>
        <div v-if="ids.length > 1" class="multi bar">
          <span
            >{{ t('{0} selected', ids.length)
            }}<span v-if="data"> · {{ t(count === 1 ? '{0} file' : '{0} files', count) }}</span></span
          >
          <button class="icon" :title="t('Copy SHAs')" @click="copy(ids.join('\n'))">
            <Icon name="copy" />
          </button>
          <button
            class="icon"
            :title="t('Compare selected commits')"
            :aria-pressed="inspecting"
            :class="{ on: inspecting }"
            @click="compare"
          >
            <Icon name="git-compare" />
          </button>
          <button
            v-if="ids.length === 2"
            class="icon"
            :title="t('Compare selected snapshots')"
            @click="snapshots(ids[0], ids[1])"
          >
            <Icon name="diff" />
          </button>
          <button class="icon" :title="t('Copy messages')" @click="copyMessages">
            <Icon name="comment" />
          </button>
          <button class="icon" :title="t('Export patch')" @click="call({ op: 'patch', ids })">
            <Icon name="export" />
          </button>
          <button
            v-for="a in actions"
            :key="a"
            :disabled="!!unavailable(a)"
            :title="unavailable(a)"
            @click="planFor(a)"
          >
            {{ actionName(a) }}
          </button>
          <button
            v-if="width <= 470"
            class="icon"
            aria-haspopup="menu"
            :title="t('More actions')"
            @click="show('more', $event)"
          >
            <Icon name="ellipsis" />
          </button>
        </div>
      </div>
    </div>
    <div
      v-if="menu"
      ref="popup"
      :role="isField(menu) || menu === 'filter' || menu === 'scope' ? 'dialog' : undefined"
      :aria-label="
        isField(menu)
          ? fields.find((item) => item.id === menu)?.label
          : menu === 'reference'
            ? t('Reference actions')
            : t('Filters')
      "
      class="popup"
      :class="menu"
      :style="{ top: y + 'px', left: x + 'px' }"
    >
      <template v-if="menu === 'repo'"
        ><button
          v-for="r in repos"
          :key="r.key"
          @click="
            () => {
              choose(r.key)
              hide()
            }
          "
        >
          <Icon :name="root === r.key ? 'check' : 'repo'" />{{ r.name }}
        </button></template
      >
      <template v-if="menu === 'scope'">
        <button @click="scopeTo('all')"><Icon name="git-graph" />{{ t('All branches and tags') }}</button>
        <button @click="scopeTo('current')">
          <Icon name="git-branch" />{{ t('Current branch') }} · {{ meta?.branch || 'HEAD' }}
        </button>
        <input v-model="refFilter" :placeholder="t('Find references')" />
        <template v-for="g in groups.slice(1)" :key="g.label">
          <div v-if="g.items.length" class="caption">{{ g.label }}</div>
          <div
            v-for="r in g.items"
            :key="refKey(r)"
            class="scope-option bar"
            @contextmenu.stop.prevent="referenceMenu($event, r)"
          >
            <button
              class="fill"
              :title="r.name"
              :class="{ on: refKey(r) === scope }"
              @click="scopeTo(refKey(r))"
            >
              <Icon :name="refIcon(r)" /><span class="ellipsis">{{ r.name }}</span
              ><Icon v-if="isCurrent(r)" name="check" />
            </button>
            <button
              class="icon ref-actions"
              aria-haspopup="menu"
              :title="t('Reference actions')"
              @click="referenceMenu($event, r)"
            >
              <Icon name="ellipsis" />
            </button>
          </div>
        </template>
      </template>
      <template v-if="menu === 'ref-list'">
        <button
          v-for="r in refChoices"
          :key="refKey(r)"
          @click="referenceMenu($event, r)"
          @contextmenu.stop.prevent="referenceMenu($event, r)"
        >
          <Icon :name="refIcon(r)" />{{ r.name }}<Icon name="chevron-right" />
        </button>
      </template>
      <template v-if="menu === 'reference' && reference">
        <div class="ref-heading bar">
          <Icon :name="refIcon(reference)" /><strong class="ellipsis" :title="reference.name">{{
            reference.name
          }}</strong
          ><span class="mono muted">{{ short(reference.id) }}</span>
        </div>
        <button
          v-if="reference.kind !== 'tags'"
          class="checkout"
          :disabled="checkedOut(reference) || writesBlocked"
          @click="checkout(reference)"
        >
          <Icon name="git-branch" />{{
            checkedOut(reference) ? t('Already on this branch.') : t('Check out {0}…', reference.name)
          }}
        </button>
        <button
          v-if="reference.kind === 'heads' && reference.name !== 'HEAD'"
          :disabled="writesBlocked"
          class="push-ref"
          @click="startPush(reference)"
        >
          <Icon name="cloud-upload" />{{ t('Push {0}…', reference.name) }}
        </button>
        <button @click="goToRef(reference)"><Icon name="target" />{{ t('Go to commit') }}</button>
        <button @click="scopeTo(reference.name === 'HEAD' ? 'current' : refKey(reference))">
          <Icon name="filter" />{{ t('Filter history') }}
        </button>
        <button
          @click="
            () => {
              copy(reference!.name)
              hide()
            }
          "
        >
          <Icon name="copy" />{{ t('Copy name') }}
        </button>
      </template>
      <form v-if="isField(menu)" class="field-form" @submit.prevent="applyField()">
        <template v-if="menu === 'authorFilter'">
          <label
            >{{ t('Author or email')
            }}<input
              v-model="author"
              name="author"
              autocomplete="off"
              spellcheck="false"
              placeholder="Alex Li"
          /></label>
          <div class="suggestions">
            <button
              type="button"
              @click="
                () => {
                  author = '@me'
                  applyField()
                }
              "
            >
              <Icon name="account" />@me<span class="muted ellipsis">{{ meta?.me }}</span>
            </button>
            <button
              v-for="name in authors"
              :key="name"
              type="button"
              :title="name"
              @click="
                () => {
                  author = name
                  applyField()
                }
              "
            >
              <Icon name="person" /><span class="ellipsis">{{ name }}</span>
            </button>
          </div>
        </template>
        <template v-else-if="menu === 'dateFilter'">
          <div class="bar presets">
            <button type="button" @click="recent(1)">{{ t('Today') }}</button>
            <button v-for="days in [7, 30]" :key="days" type="button" @click="recent(days)">
              {{ t('Last {0} days', days) }}
            </button>
          </div>
          <label>{{ t('From (inclusive)') }}<input v-model="startDay" name="from" type="date" /></label>
          <label>{{ t('Until (exclusive)') }}<input v-model="endDay" name="until" type="date" /></label>
          <small v-if="startDay && endDay && startDay >= endDay" role="alert" class="error">{{
            t('End date must be after start date.')
          }}</small>
          <small v-else>{{ t('Local calendar days') }}</small>
        </template>
        <template v-else>
          <label
            >{{ t('File or directory')
            }}<input v-model="path" name="path" placeholder="src/" autocomplete="off" spellcheck="false"
          /></label>
          <div v-if="paths.length" class="suggestions">
            <button
              v-for="name in paths"
              :key="name"
              type="button"
              :title="name"
              @click="
                () => {
                  path = name
                  applyField()
                }
              "
            >
              <Icon name="file" /><span class="ellipsis filename">{{ name }}</span>
            </button>
          </div>
        </template>
        <small v-if="fieldError" role="alert" class="error">{{ fieldError }}</small>
        <div class="bar field-actions">
          <button type="button" @click="applyField(true)">{{ t('Reset') }}</button>
          <button
            class="primary"
            type="submit"
            :disabled="menu === 'dateFilter' && !!startDay && !!endDay && startDay >= endDay"
          >
            {{ t('Apply') }}
          </button>
        </div>
      </form>
      <form v-if="menu === 'filter'" @submit.prevent="apply">
        <label
          >{{ t('Author or email') }}
          <div class="bar">
            <input v-model="author" class="fill" list="people" placeholder="Alex Li" /><button
              type="button"
              class="link"
              @click="author = '@me'"
            >
              @me
            </button>
          </div></label
        >
        <datalist id="people"><option v-for="s in authors" :key="s" :value="s" /></datalist>
        <label>{{ t('File or directory') }}<input v-model="path" placeholder="src/" /></label>
        <label>{{ t('Branch or tag') }}<input v-model="branch" list="branches" placeholder="main" /></label>
        <datalist id="branches">
          <option v-for="r in meta?.refs" :key="r.kind + r.name">{{ r.name }}</option>
        </datalist>
        <div class="bar">
          <label class="fill">{{ t('From (inclusive)') }}<input v-model="startDay" type="date" /></label
          ><label class="fill">{{ t('Until (exclusive)') }}<input v-model="endDay" type="date" /></label>
        </div>
        <small>{{ t('Local calendar days') }}</small>
        <label class="check"><input v-model="noMerge" type="checkbox" />{{ t('Exclude merges') }}</label>
        <button class="primary" type="submit">{{ t('Apply filters') }}</button>
      </form>
      <template v-if="menu === 'layout'">
        <label class="check"><input v-model="prefs.nav" type="checkbox" />{{ t('Branch navigator') }}</label>
        <label class="check"
          ><input type="checkbox" :checked="inspecting" @change="inspecting ? close() : open()" />{{
            t('Inspector')
          }}</label
        >
        <label class="check"
          ><input v-model="prefs.first" type="checkbox" @change="refresh" />{{
            t('First parent only')
          }}</label
        >
        <div class="caption">{{ t('Row height') }}</div>
        <div class="bar">
          <button
            v-for="n in density"
            :key="n"
            class="fill"
            :class="{ on: prefs.row === n }"
            @click="prefs.row = n"
          >
            {{ n }} px
          </button>
        </div>
        <div class="caption">{{ t('Columns') }}</div>
        <label v-for="(col, i) in visibleViews" :key="col" class="check"
          ><input v-model="prefs[col]" type="checkbox" />{{ [t('Author'), t('Date'), 'SHA'][i] }}</label
        >
      </template>
      <template v-if="menu === 'fileMenu' && fileMenu">
        <div class="ref-heading bar">
          <Icon name="file" /><strong class="ellipsis" :title="fileMenu.path">{{ fileMenu.path }}</strong>
        </div>
        <button @click="openHistory(fileMenu.path)">
          <Icon name="history" />{{ t('Show file history') }}
        </button>
        <button
          :disabled="fileMenu.submodule || fileMenu.add < 0"
          @click="
            () => {
              call({ op: 'revision', file: fileMenu! })
              hide()
            }
          "
        >
          <Icon name="go-to-file" />{{ t('Open file at revision') }}
        </button>
        <button @click="snapshots(fileMenu.tip, null, fileMenu.path)">
          <Icon name="diff" />{{ t('Compare with working tree') }}
        </button>
        <button
          @click="
            () => {
              copy(fileMenu!.path)
              hide()
            }
          "
        >
          <Icon name="copy" />{{ t('Copy path') }}
        </button>
      </template>
      <template v-if="menu === 'more'">
        <button :disabled="!meta?.head" @click="navigate(meta!.head)">
          <Icon name="target" />{{ t('Go to HEAD') }}
        </button>
        <button :disabled="!meta || invalidDraft" @click="quick('jump')">
          <Icon name="search" />{{ t('Go to commit or ref…') }}<kbd>{{ mac ? '⌘ G' : 'Ctrl G' }}</kbd>
        </button>
        <button :disabled="!meta" @click="snapshots(meta!.head || null, null)">
          <Icon name="diff" />{{ t('Working changes') }}
        </button>
        <button :disabled="!meta" @click="quick('stash')">
          <Icon name="archive" />{{ t('Browse stashes…') }}
        </button>
        <button :disabled="!currentBranch || writesBlocked" @click="startPush(currentBranch)">
          <Icon name="cloud-upload" />{{ t('Push…') }}
        </button>
        <button :disabled="!meta?.remotes?.length || writesBlocked" @click="quick('fetch')">
          <Icon name="cloud-download" />{{ t('Fetch from remote…') }}
        </button>
        <button :disabled="!meta" @click="quick('scm')">
          <Icon name="source-control" />{{ t('Open Source Control') }}
        </button>
      </template>
      <template
        v-if="
          (menu === 'reference' || menu === 'context' || menu === 'more') &&
          targetId &&
          (menu !== 'context' || ids.length === 1)
        "
      >
        <hr v-if="menu !== 'context'" />
        <template v-if="menu !== 'more'">
          <button v-if="pinned && pinned !== targetId" @click="snapshots(pinned, targetId)">
            <Icon name="git-compare" />{{ t('Compare with {0}', short(pinned)) }}
          </button>
          <button v-if="meta?.head && targetId !== meta.head" @click="snapshots(targetId, meta!.head)">
            <Icon name="git-compare" />{{ t('Compare with HEAD') }}
          </button>
          <button @click="snapshots(targetId, null)">
            <Icon name="diff" />{{ t('Compare with working tree') }}
          </button>
          <button @click="pin(targetId)"><Icon name="pin" />{{ t('Select for comparison') }}</button>
          <button v-if="menu === 'context'" @click="showContaining(targetId)">
            <Icon name="list-tree" />{{ t('Branches and tags containing commit') }}
          </button>
          <hr />
        </template>
        <button :disabled="writesBlocked" @click="newReference('branch', targetId)">
          <Icon name="git-branch-create" />{{ t('Create branch…') }}
        </button>
        <button :disabled="writesBlocked" @click="newReference('tag', targetId)">
          <Icon name="tag" />{{ t('Create tag…') }}
        </button>
        <button
          v-if="menu === 'reference' && reference?.kind === 'heads' && reference.name !== 'HEAD'"
          :disabled="writesBlocked"
          @click="newReference('rename', targetId, reference.name)"
        >
          <Icon name="edit" />{{ t('Rename branch…') }}
        </button>
      </template>
      <template v-if="menu === 'context' && context">
        <button
          @click="
            () => {
              if (context) locate(context.id)
              hide()
            }
          "
        >
          <Icon name="target" />{{ t('Show in full graph') }}
        </button>
        <button
          @click="
            () => {
              if (context) copy(context.id)
              hide()
            }
          "
        >
          <Icon name="copy" />{{ t('Copy SHA') }}
        </button>
        <button
          @click="
            () => {
              copy(short(context!.id))
              hide()
            }
          "
        >
          <Icon name="copy" />{{ t('Copy short SHA') }}
        </button>
        <button
          @click="
            () => {
              call({ op: 'message', id: context!.id })
              hide()
            }
          "
        >
          <Icon name="comment" />{{ t('Copy message') }}
        </button>
        <button
          @click="
            () => {
              if (context) submit('author:' + quote(context.email))
              hide()
            }
          "
        >
          <Icon name="person" />{{ t('Filter by author') }}
        </button>
      </template>
      <template v-if="menu === 'more' || menu === 'context'">
        <hr />
        <button v-if="ids.length === 2" @click="snapshots(ids[0], ids[1])">
          <Icon name="diff" />{{ t('Compare selected snapshots') }}
        </button>
        <button
          :disabled="!ids.length"
          @click="
            () => {
              call({ op: 'patch', ids })
              hide()
            }
          "
        >
          <Icon name="export" />{{ t('Export selected patch') }}
        </button>
        <button
          v-for="a in actions"
          :key="a"
          :disabled="!!unavailable(a)"
          :title="unavailable(a)"
          @click="planFor(a)"
        >
          <Icon :name="a === 'squash' ? 'git-merge' : a === 'revert' ? 'discard' : 'git-pull-request'" />{{
            actionName(a)
          }}
          · {{ ids.length }}
        </button>
        <button @click="manage"><Icon name="history" />{{ t('Recovery & backups') }}</button>
      </template>
    </div>
    <dialog
      :class="{ 'compare-modal': dialog === 'compare' }"
      ref="modal"
      aria-labelledby="dialog-title"
      @cancel.prevent="dismiss"
    >
      <div class="bar modal-head" :class="{ error: dialog === 'switch' }">
        <strong id="dialog-title" class="fill">{{ title }}</strong><button
          class="icon"
          :disabled="writing"
          :title="t('Close (Esc)')"
          @click="dismiss"
        >
          <Icon name="close" />
        </button>
      </div>
      <PushDialog
        v-if="dialog === 'push' && meta && pushSource"
        :source="pushSource"
        :meta="meta"
        :repo="repos.find((r) => r.key === root)?.name ?? ''"
        :call="call"
        :cancel="cancel"
        @close="dismiss"
        @busy="writing = $event"
        @done="pushed"
      />
      <ComparisonView
        v-else-if="dialog === 'compare' && comparing"
        :value="comparing"
        :prefs="prefs"
        :call="call"
        :cancel="cancel"
      />
      <form
        v-else-if="dialog === 'ref-edit'"
        class="modal-content ref-form"
        @submit.prevent="createReference"
      >
        <div class="bar target-label">
          <Icon name="repo" /><span class="ellipsis">{{ repos.find((r) => r.key === root)?.name }}</span
          ><span class="mono" :title="startId">{{ short(startId) }}</span>
        </div>
        <label
          >{{ mutationAction === 'tag' ? t('Tag name') : t('Branch name') }}
          <input
            v-model="refName"
            name="refName"
            required
            autocomplete="off"
            spellcheck="false"
            maxlength="512"
            :disabled="writing"
            :placeholder="mutationAction === 'tag' ? 'v1.0.0' : 'feature/…'"
          />
        </label>
        <label v-if="mutationAction === 'tag'"
          >{{ t('Annotation (optional)')
          }}<textarea
            v-model="refNote"
            rows="3"
            maxlength="8000"
            :placeholder="t('Leave blank for a lightweight tag')"
            :disabled="writing"
          />
        </label>
        <small v-if="mutationAction === 'branch'">{{
          t('Creating a branch does not switch the working tree.')
        }}</small>
        <p v-if="problem" role="alert" class="error">{{ problem }}</p>
        <div class="actions bar">
          <button type="button" :disabled="writing" @click="dismiss">{{ t('Cancel') }}</button><button
            type="submit"
            class="primary"
            :disabled="writesBlocked || !refName.trim() || refName === originalName"
          >
            {{ mutationLabel }}
          </button>
        </div>
      </form>
      <div v-else-if="dialog === 'references'" class="modal-content">
        <p v-if="problem" class="error">{{ problem }}</p>
        <div v-else-if="!contained" class="empty">{{ t('Loading…') }}</div>
        <div v-else-if="!contained.length" class="empty">{{ t('No matching references') }}</div>
        <button class="contain-row" v-for="r in contained" :key="refKey(r)" @click="navigate(r.id)">
          <Icon :name="refIcon(r)" /><span class="ellipsis">{{ r.name }}</span
          ><span class="mono muted">{{ short(r.id) }}</span>
        </button>
      </div>
      <div v-else class="modal-content">
        <template v-if="dialog === 'info'">
          <p v-if="current">{{ current.author }} &lt;{{ current.email }}&gt; · {{ current.date }}</p>
          <div v-if="current?.parents.length" class="bar parents">
            <span class="muted">{{ t('Parents') }}</span>
            <button
              v-for="id in current.parents"
              :key="id"
              class="mini mono"
              :title="id"
              @click="navigate(id)"
            >
              {{ short(id) }}<Icon name="arrow-right" />
            </button>
          </div>
          <div v-for="(msg, i) in data?.messages" :key="i">
            <span class="mono muted">{{ data?.order[i] }}</span>
            <pre>{{ msg }}</pre>
          </div>
        </template>
        <pre v-else-if="dialog === 'switch' || dialog === 'failure'" class="switch-error">{{ problem }}</pre>
        <template v-else-if="problem"
          ><p class="error">{{ problem }}</p>
          <button class="link" @click="manage">{{ t('Recovery & backups') }}</button></template
        >
        <template v-else-if="plan && summary">
          <div class="target-label muted">
            {{ t('Target branch') }} · {{ repos.find((r) => r.key === root)?.name }}
          </div>
          <div class="bar plan-target">
            <Icon name="git-branch" /><strong>{{ plan.branch }}</strong>
            <span class="mono muted" :title="plan.head">HEAD {{ short(plan.head) }}</span>
          </div>
          <details class="plan-files">
            <summary>
              <span
                >{{ t('Source changes') }} ·
                {{ t(summary.paths.length === 1 ? '{0} file' : '{0} files', summary.paths.length) }}</span
              >
              <span class="green">+{{ summary.add }}</span
              ><span class="red">−{{ summary.del }}</span>
            </summary>
            <div class="plan-list mono" tabindex="0">
              <div v-for="path in summary.paths" :key="path">{{ path }}</div>
            </div>
          </details>
          <div class="caption">{{ t('Execution order') }} · {{ plan.order.length }}</div>
          <div class="plan-list" tabindex="0" :aria-label="t('Execution order')">
            <div v-for="(id, i) in plan.order" :key="id" class="plan-row bar">
              <span class="mono" :title="id">{{ short(id) }}</span>
              <span class="ellipsis" :title="summary.titles[i]">{{
                summary.titles[i] || t('(empty message)')
              }}</span>
            </div>
          </div>
          <template v-if="action === 'squash'">
            <details v-if="plan.replay.length" class="replay">
              <summary>{{ t('Replay descendants') }} · {{ plan.replay.length }}</summary>
              <div class="plan-list mono" tabindex="0">{{ plan.replay.map(short).join(' → ') }}</div>
            </details>
            <label
              >{{ t('New commit message') }}<textarea v-model="message" rows="3" :disabled="writing" />
            </label>
          </template>
          <p v-if="action === 'squash' && message.length > 100000" class="error">
            {{ t('Shorten the message to 100,000 characters.') }}
          </p>
          <div class="muted">
            {{ t('Restore from More → Recovery & backups') }}<br /><span class="mono">{{ plan.backup }}</span>
          </div>
        </template>
        <p v-else role="status">{{ t('Checking repository and selection…') }}</p>
      </div>
      <div v-if="dialog === 'plan' && plan && !problem" class="confirmation">
        <p class="risk" role="note">
          <Icon name="warning" />{{
            action === 'squash'
              ? t('Rewrites local history. Commit IDs will change.')
              : t('Conflicts may pause the operation. Resolve or abort from Recovery.')
          }}
        </p>
        <div class="actions bar">
          <button :disabled="writing" @click="dismiss">{{ t('Cancel') }}</button><button
            class="primary"
            :disabled="writing || (action === 'squash' && (!message.trim() || message.length > 100000))"
            @click="run"
          >
            {{ writing ? t('Working…') : t('Confirm {0}', actionName(action)) }}
          </button>
        </div>
      </div>
    </dialog>
    <div v-if="switching" role="status" class="toast bar">{{ t('Switching branch…') }}</div>
    <div v-else-if="toast" class="toast bar" role="status">
      {{ toast }}<button class="icon" @click="toast = ''"><Icon name="close" /></button>
    </div>
  </main>
</template>
