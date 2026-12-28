<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { type client, t, short } from './client'
import type { Meta, Ref as GitRef, PushPlan, Response } from '../src/protocol'

const p = defineProps<{
  meta: Meta
  source: GitRef
  repo: string
  call: ReturnType<typeof client>['call']
  cancel: (key: string) => void
}>()
const emit = defineEmits<{ close: []; busy: [value: boolean]; done: [r: Response] }>()
const remotes = computed(() => p.meta.remotes ?? [])
const upstream = p.source.upstream ?? ''
const tracked = remotes.value
  .filter((n) => upstream.startsWith('refs/remotes/' + n + '/'))
  .sort((a, b) => b.length - a.length)[0]
const preferred = p.source.pushRemote
const remote = ref(
  preferred && remotes.value.includes(preferred)
    ? preferred
    : (tracked ?? (remotes.value.length === 1 ? remotes.value[0] : ''))
)
const branchFor = (name: string) =>
  name === tracked ? upstream.slice(('refs/remotes/' + name + '/').length) : p.source.name
const destination = ref(branchFor(remote.value))
const track = ref(!upstream)
const checking = ref(false),
  sending = ref(false),
  problem = ref('')
const plan = shallowRef<PushPlan>()
const result = ref<HTMLElement>()
watch(result, (el) => el?.scrollIntoView({ block: 'start' }), { flush: 'post' })
const stale = computed(
  () => !p.meta.refs.some((r) => r.kind === 'heads' && r.name === p.source.name && r.id === p.source.id)
)
const valid = computed(
  () => !!remote.value && !!destination.value.trim() && !stale.value && !checking.value && !sending.value
)
const allowed = computed(
  () =>
    !!plan.value &&
    (['create', 'update'].includes(plan.value.state) || (plan.value.state === 'same' && plan.value.track))
)
const stateText = computed(
  () =>
    ({
      create: t('Create remote branch'),
      update: t('Fast-forward update'),
      same: t('Already up to date'),
      behind: t('The remote is ahead. Fetch and integrate its commits first.'),
      diverged: t('Branches have diverged. Fetch and reconcile the histories first.'),
      unknown: t('Remote tip is unavailable locally. Fetch and check again.'),
    })[plan.value?.state ?? 'same']
)
watch(remote, (r) => {
  destination.value = branchFor(r)
})
watch(
  [remote, destination, track, stale],
  () => {
    p.cancel('pushCheck')
    checking.value = false
    plan.value = undefined
    problem.value = ''
  },
  { flush: 'sync' }
)
function check() {
  if (!valid.value) return
  checking.value = true
  plan.value = undefined
  problem.value = ''
  p.call(
    {
      op: 'pushCheck',
      input: {
        branch: p.source.name,
        head: p.source.id,
        remote: remote.value,
        destination: destination.value,
        track: track.value,
      },
    },
    (r) => {
      checking.value = false
      if (r.type === 'error') problem.value = r.message
      if (r.type === 'pushPlan') plan.value = r.plan
    }
  )
}
function push() {
  if (!valid.value || !allowed.value || !plan.value) return
  sending.value = true
  emit('busy', true)
  p.call({ op: 'push', token: plan.value.token }, (r) => {
    sending.value = false
    emit('busy', false)
    if (r.type === 'error') {
      problem.value = r.message
      plan.value = undefined
      return
    }
    if (r.type === 'notice' && !r.refresh) return
    emit('done', r)
  })
}
onUnmounted(() => p.cancel('pushCheck'))
</script>
<template>
  <form class="push-form" @submit.prevent="check">
    <div class="modal-content">
      <div class="push-source bar">
        <Icon name="repo" /><span class="ellipsis" :title="repo">{{ repo }}</span
        ><Icon name="chevron-right" /><Icon name="git-branch" /><strong
          class="ellipsis"
          :title="source.name"
          >{{ source.name }}</strong
        ><span class="mono muted">{{ short(source.id) }}</span>
      </div>
      <p v-if="!remotes.length">{{ t('Configure a remote in Source Control before pushing.') }}</p>
      <template v-else>
        <div class="push-route">
          <label
            >{{ t('Remote')
            }}<select v-model="remote" name="remote" :disabled="sending" required>
              <option v-if="!remote" disabled value="">—</option>
              <option v-for="name in remotes" :key="name" :value="name">{{ name }}</option>
            </select></label
          >
          <label
            >{{ t('Remote branch')
            }}<input
              name="destination"
              v-model="destination"
              required
              autocomplete="off"
              maxlength="4096"
              :disabled="sending"
              spellcheck="false"
          /></label>
        </div>
        <label v-if="!upstream" class="check"
          ><input v-model="track" type="checkbox" :disabled="sending" />{{
            t('Set as upstream after pushing')
          }}</label
        >
        <p v-if="problem || stale" ref="result" class="error" role="alert">
          {{ stale ? t('Push destination or branch changed. Check the remote again.') : problem }}
        </p>
        <template v-else-if="plan">
          <div
            ref="result"
            class="push-state"
            :class="{ warning: !allowed && plan.state !== 'same' }"
            role="status"
          >
            <div class="bar">
              <Icon
                :name="plan.state === 'same' ? 'check' : allowed ? 'cloud-upload' : 'warning'"
              /><strong>{{ stateText }}</strong>
            </div>
            <div class="muted">{{ plan.endpoint }} · {{ plan.remote }}/{{ plan.destination }}</div>
            <div v-if="plan.previous" class="mono muted">
              {{ short(plan.previous) }} → {{ short(plan.head) }}
            </div>
          </div>
          <template v-if="plan.commits.length">
            <div class="push-count bar">
              <span class="fill">{{
                plan.state === 'create' ? t('New branch history') : t('Outgoing commits')
              }}</span>
              <span>{{ t(plan.count === 1 ? '{0} commit' : '{0} commits', plan.count) }}</span>
            </div>
            <div v-for="c in plan.commits" :key="c.id" class="bar outgoing">
              <span class="mono">{{ short(c.id) }}</span><span class="ellipsis" :title="c.title">{{
                c.title
              }}</span>
            </div>
            <small v-if="plan.count > plan.commits.length">{{
              t('Showing the latest {0}', plan.commits.length)
            }}</small>
          </template>
        </template>
        <p v-else class="muted" role="status">
          {{ checking ? t('Checking remote…') : t('Checking contacts the selected remote without pushing.') }}
        </p>
        <p class="muted">{{ t('Only committed changes will be pushed. Local edits and tags stay here.') }}</p>
      </template>
    </div>
    <div class="confirmation actions bar">
      <button type="button" :disabled="sending" @click="emit('close')">{{ t('Cancel') }}</button>
      <button
        v-if="!remotes.length"
        type="button"
        class="primary"
        @click="
          () => {
            call({ op: 'scm' })
            emit('close')
          }
        "
      >
        {{ t('Open Source Control') }}
      </button>
      <template v-else>
        <button type="submit" :class="{ primary: !allowed }" :disabled="!valid">
          {{ t('Check remote') }}
        </button>
        <button v-if="allowed" type="button" class="primary" :disabled="!valid" @click="push">
          {{ sending ? t('Pushing…') : plan?.state === 'same' ? t('Set upstream') : t('Push') }}
        </button>
      </template>
    </div>
  </form>
</template>
