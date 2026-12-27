<script setup lang="ts">
import { computed, ref, shallowRef, onUnmounted, watch } from 'vue'
import { type client, type Prefs, t, short } from './client'
import type { Review, Change, Response, Area } from '../src/protocol'
import Inspector from './Inspector.vue'

export type Comparison = { base: string | null; tip: string | null; title?: string; path?: string }
const p = defineProps<{
  value: Comparison
  prefs: Prefs
  call: ReturnType<typeof client>['call']
  cancel: (key: string) => void
}>()
const from = ref(p.value.base),
  to = ref(p.value.tip)
const work = !p.value.tip
const area = ref<Area>('working')
const common = ref(false)
const actualBase = ref(p.value.base)
const data = shallowRef<Review>()
const file = shallowRef<Change>()
const patch = shallowRef<Extract<Response, { type: 'diff' }>>()
const error = ref('')
const tabs = computed(
  () =>
    [
      { key: 'working', label: t('Working tree') },
      { key: 'staged', label: t('Staged') },
      { key: 'unstaged', label: t('Unstaged') },
    ] as const
)
function pick(f: Change, large = false) {
  p.cancel('compareDiff')
  file.value = f
  patch.value = undefined
  error.value = ''
  if (f.status === '?') return
  p.call(
    { op: 'diff', file: f, large, ignore: p.prefs.ignore },
    (res) => {
      if (res.type === 'diff') patch.value = res
      if (res.type === 'error') error.value = res.message
    },
    'compareDiff'
  )
}
function load() {
  const path = file.value?.path ?? p.value.path
  p.cancel('compareDiff')
  file.value = undefined
  data.value = undefined
  patch.value = undefined
  error.value = ''
  p.call(
    {
      op: 'compare',
      base: from.value,
      tip: to.value,
      area: work ? area.value : undefined,
      common: common.value,
    },
    (r) => {
      if (r.type === 'error') error.value = r.message
      if (r.type !== 'comparison') return
      data.value = r.data
      actualBase.value = r.base
      const first = r.data.files.find((f) => f.path === path || f.old === path) ?? r.data.files[0]
      if (first) pick(first)
    }
  )
}
function swap() {
  const prev = from.value
  from.value = to.value
  to.value = prev
}
function editor(f: Change) {
  if (work) p.call({ op: 'scm' })
  else p.call({ op: 'editor', file: f })
}
watch([area, common, from, to], load, { immediate: true })
watch(
  () => p.prefs.ignore,
  () => {
    if (file.value) pick(file.value)
  }
)
onUnmounted(() => {
  p.cancel('compare')
  p.cancel('compareDiff')
})
</script>
<template>
  <section class="comparison">
    <div class="compare-tools bar" :class="{ working: work }">
      <template v-if="work">
        <span class="mono revision" v-if="from && area !== 'unstaged'">{{ short(from) }}</span>
        <span v-else-if="area === 'unstaged'">{{ t('Index') }}</span>
        <Icon name="arrow-right" />
        <button
          v-for="item in tabs"
          :key="item.key"
          :aria-pressed="area === item.key"
          :class="{ on: area === item.key }"
          @click="area = item.key"
        >
          {{ item.label }}
        </button>
        <button class="icon" :title="t('Open Source Control')" @click="call({ op: 'scm' })">
          <Icon name="source-control" />
        </button>
      </template>
      <template v-else>
        <span class="mono revision" v-if="from" :title="from">{{ short(from) }}</span>
        <button class="icon" v-if="from && !value.title" :title="t('Swap sides')" @click="swap">
          <Icon name="arrow-swap" />
        </button>
        <Icon v-else name="arrow-right" />
        <span class="mono revision" v-if="to" :title="to">{{ short(to) }}</span>
        <span class="ellipsis" v-if="value.title">{{ value.title }}</span>
        <label v-else class="check"
          ><input type="checkbox" v-model="common" />{{ t('Show changes since common ancestor')
          }}<span v-if="common && actualBase" class="mono muted">{{ short(actualBase) }}</span></label
        >
      </template>
      <button class="icon" :title="t('Refresh')" @click="load"><Icon name="refresh" /></button>
    </div>
    <small v-if="work" class="disk-note">{{
      t('Working changes are read from disk. Save open files to include edits.')
    }}</small>
    <div v-if="!data" class="empty" :class="{ error }" role="status">{{ error || t('Loading…') }}</div>
    <div v-else-if="!data.files.length" class="empty">{{ t('No changes between these versions') }}</div>
    <Inspector
      v-else
      comparison
      :data="data"
      :file="file"
      :patch="patch"
      :prefs="prefs"
      :parent="0"
      :error="error"
      @pick="pick"
      @large="file && pick(file, true)"
      @editor="editor"
      @copy="(text) => call({ op: 'copy', text })"
    />
  </section>
</template>
