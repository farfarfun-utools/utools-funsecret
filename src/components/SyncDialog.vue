<script setup lang="ts">
import ModalShell from './ModalShell.vue'
import { computed, reactive, ref, watch } from 'vue'
import { connectionLabel } from '../lib/connection'
import type { StoreInfo, SyncOptions } from '../env'

const props = defineProps<{ storeInfo: StoreInfo | null }>()

const emit = defineEmits<{
  sync: [payload: { direction: 'save' | 'load'; options: SyncOptions }]
}>()

const visible = ref(false)
const running = ref(false)
const error = ref('')

const form = reactive({
  direction: 'save' as 'save' | 'load',
  dbUrl: '',
  cipherKey: '',
})

const confirmed = ref(false)
const local = computed(() => connectionLabel(props.storeInfo?.database_url, '当前 CLI 库'))
const external = computed(() => connectionLabel(form.dbUrl, 'CLI 配置的外部库'))
const plainWrite = computed(() => form.direction === 'save' && !form.cipherKey.trim())
watch([form, () => props.storeInfo], () => { confirmed.value = false }, { deep: true })

function open() {
  confirmed.value = false
  error.value = ''
  running.value = false
  form.cipherKey = ''
  visible.value = true
}

function close() {
  if (running.value) return
  form.dbUrl = ''
  visible.value = false
  form.cipherKey = ''
  error.value = ''
}

function submit() {
  if (running.value || (plainWrite.value && !confirmed.value)) return
  error.value = ''
  running.value = true
  emit('sync', {
    direction: form.direction,
    options: {
      dbUrl: form.dbUrl.trim(),
      cipherKey: form.cipherKey.trim(),
    },
  })
}

function setResult(err?: string) {
  running.value = false
  if (err) {
    confirmed.value = false
    error.value = err
  } else {
    close()
  }
}

defineExpose({ open, close, setResult })
</script>

<template>
  <ModalShell v-if="visible" title="外部数据库同步" @cancel="close">
    <div class="dialog-panel">
      <div class="dialog-header">
        <span>外部数据库同步</span>
        <button class="btn btn-ghost btn-xs" type="button" aria-label="关闭" @click="close">✕</button>
      </div>

      <form class="dialog-body" :inert="running" @submit.prevent="submit">
        <div v-if="error" class="alert alert-danger">{{ error }}</div>

        <div class="field">
          <label class="field-label">同步方向</label>
          <div class="row-inline">
            <button
              type="button"
              class="btn"
              :class="{ 'btn-primary': form.direction === 'save' }"
              style="flex: 1;"
              @click="form.direction = 'save'"
            >
              保存到外部库（save）
            </button>
            <button
              type="button"
              class="btn"
              :class="{ 'btn-primary': form.direction === 'load' }"
              style="flex: 1;"
              @click="form.direction = 'load'"
            >
              从外部库加载（load）
            </button>
          </div>
        </div>

        <div class="field">
          <label class="field-label">
            <span>数据库 URL（可选）</span>
            <span class="field-hint">留空则自动使用 funsecret db url</span>
          </label>
          <input
            v-model="form.dbUrl"
            class="input"
            type="password"
            autocomplete="new-password"
            placeholder="postgresql://... / mysql+pymysql://... / sqlite:///backup.db"
          />
        </div>

        <div class="field">
          <label class="field-label">
            <span>外部库加密密钥 --cipher-key（可选）</span>
          </label>
          <input
            v-model="form.cipherKey"
            class="input"
            type="password"
            placeholder="32 字节 URL-safe Base64 Fernet 密钥"
            autocomplete="new-password"
          />
        </div>

        <div class="info-grid" aria-live="polite">
          <span>来源</span><span class="info-val">{{ form.direction === 'save' ? local : external }}</span>
          <span>目标</span><span class="info-val">{{ form.direction === 'save' ? external : local }}</span>
          <span>来源记录数</span><span>{{ form.direction === 'save' ? storeInfo?.secret_count ?? '未知' : '未知' }}，实际写入与覆盖数未知</span>
          <span>外部库</span><span>{{ form.cipherKey.trim() ? '使用所填密钥加密' : '明文' }} · {{ form.direction === 'save' ? '写入外部库' : '读取并写入当前库' }}</span>
        </div>
        <label v-if="plainWrite" class="alert alert-warn">
          <input v-model="confirmed" type="checkbox" />
          我确认向外部库写入未加密的密钥，目标库中的现有条目可能被覆盖。
        </label>

        <div class="dialog-footer" style="margin: 4px -16px -14px;">
          <button class="btn" type="button" @click="close">取消</button>
          <button class="btn btn-primary" type="submit" :disabled="running || (plainWrite && !confirmed)">
            {{ running ? '同步中...' : form.direction === 'save' ? '开始保存' : '开始加载' }}
          </button>
        </div>
      </form>
    </div>
  </ModalShell>
</template>
