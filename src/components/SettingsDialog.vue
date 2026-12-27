<script setup lang="ts">
import ModalShell from './ModalShell.vue'
import { reactive, ref } from 'vue'
import { connectionLabel } from '../lib/connection'
import type { CliDetectResult, FunSecretConfig, StoreInfo } from '../env'

const props = defineProps<{
  settings: FunSecretConfig
  legacyUrl: boolean
  cliStatus: CliDetectResult | null
  storeInfo: StoreInfo | null
}>()

const emit = defineEmits<{
  save: [next: FunSecretConfig, migrate: boolean]
  clearAll: []
}>()

const visible = ref(false)
const saving = ref(false)
const migrate = ref(false)
const error = ref('')
const clearConfirmText = ref('')
const draft = reactive<FunSecretConfig>({
  binaryPath: '',
  secretPath: '',
  secretUrl: '',
  clipboardClearSeconds: 30,
  revealSeconds: 15,
  theme: 'system',
})

function open() {
  Object.assign(draft, props.settings)
  migrate.value = false
  error.value = ''
  clearConfirmText.value = ''
  visible.value = true
}

function close() {
  if (saving.value) return
  draft.secretUrl = ''
  visible.value = false
  clearConfirmText.value = ''
}

function pickBinary() {
  const picked = window.funsecret?.chooseBinary()
  if (picked) draft.binaryPath = picked
}

function pickDirectory() {
  const picked = window.funsecret?.chooseDirectory()
  if (picked) draft.secretPath = picked
}

function submit() {
  if (saving.value) return
  saving.value = true
  emit('save', { ...draft }, migrate.value)
}

function setResult(message: string) {
  saving.value = false
  error.value = message
  if (!message) close()
}

function triggerClearAll() {
  if (clearConfirmText.value.trim().toUpperCase() !== 'CLEAR') return
  emit('clearAll')
  close()
}

defineExpose({ open, close, setResult })
</script>

<template>
  <ModalShell v-if="visible" title="插件设置与存储状态" @cancel="close">
    <div class="dialog-panel">
      <div class="dialog-header">
        <span>插件设置与存储状态</span>
        <button class="btn btn-ghost btn-xs" type="button" aria-label="关闭" @click="close">✕</button>
      </div>

      <div class="dialog-body" :inert="saving">
        <div v-if="storeInfo || cliStatus" class="info-grid">
          <span class="info-key">CLI 路径</span>
          <span class="info-val">{{ cliStatus?.path || '未检测到' }}</span>
          <span class="info-key">CLI 版本</span>
          <span class="info-val">
            {{ cliStatus?.version || '-' }}
            <span v-if="cliStatus?.found">
              ({{ cliStatus.supportsJson ? 'JSON' : '文本' }} / {{ cliStatus.supportsDelete ? '支持删除' : '旧版无删除' }})
            </span>
          </span>
          <template v-if="storeInfo">
            <span class="info-key">存储后端</span>
            <span class="info-val">{{ storeInfo.backend }} · {{ storeInfo.secret_count }} 条密钥</span>
            <span class="info-key">数据库位置</span>
            <span class="info-val">{{ connectionLabel(storeInfo.database_url, storeInfo.database_file ? '本机文件' : 'CLI 默认配置') }}</span>
          </template>
        </div>

        <div class="field">
          <label class="field-label">
            <span>funsecret 可执行文件路径</span>
            <span class="field-hint">留空则自动探测 PATH 与常见目录</span>
          </label>
          <div class="row-inline">
            <input v-model="draft.binaryPath" class="input" type="text" placeholder="例如：~/.cargo/bin/funsecret 或 /usr/bin/funsecret" />
            <button class="btn" type="button" @click="pickBinary">选择</button>
          </div>
        </div>

        <div class="field">
          <label class="field-label">
            <span>FUN_SECRET_PATH（可选）</span>
            <span class="field-hint">覆盖默认主目录（实际存放在 &lt;目录&gt;/.secret）</span>
          </label>
          <div class="row-inline">
            <input v-model="draft.secretPath" class="input" type="text" placeholder="留空使用系统默认主目录" />
            <button class="btn" type="button" @click="pickDirectory">选择</button>
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="session-url">FUN_SECRET_URL（仅本次连接）</label>
          <input id="session-url" v-model="draft.secretUrl" class="input" type="password" autocomplete="new-password" placeholder="留空使用本机 CLI 配置或 ~/.secret/.funsecret.db" />
          <span class="field-hint">地址不写入同步设置，插件进程结束后失效。长期使用请在本机配置 CLI。</span>
          <label v-if="legacyUrl" class="alert alert-warn">
            <input v-model="migrate" type="checkbox" />
            我已另存原地址或配置本机 CLI，同意连接验证成功后清除旧设置中的地址。历史同步副本可能仍存在。
          </label>
        </div>

        <div class="row-inline preferences">
          <div class="field" style="flex: 1;">
            <label class="field-label">剪贴板自动清空（秒）</label>
            <select v-model.number="draft.clipboardClearSeconds" class="select">
              <option :value="0">不自动清空</option>
              <option :value="15">15 秒</option>
              <option :value="30">30 秒</option>
              <option :value="60">60 秒</option>
            </select>
          </div>
          <div class="field" style="flex: 1;">
            <label class="field-label">明文查看自动隐藏（秒）</label>
            <select v-model.number="draft.revealSeconds" class="select">
              <option :value="10">10 秒</option>
              <option :value="15">15 秒</option>
              <option :value="30">30 秒</option>
            </select>
          </div>
          <div class="field" style="flex: 1;">
            <label class="field-label">主题</label>
            <select v-model="draft.theme" class="select">
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </div>
        </div>

        <div class="alert alert-danger" style="display: flex; flex-direction: column; gap: 8px;">
          <div><strong>危险操作：清空当前连接的全部密钥</strong>（执行 <code>funsecret clear --yes</code>，不可恢复）</div>
          <div class="row-inline">
            <input
              v-model="clearConfirmText"
              class="input"
              type="text"
              placeholder="输入 CLEAR 后点击清空"
            />
            <button
              class="btn btn-danger"
              type="button"
              :disabled="saving || clearConfirmText.trim().toUpperCase() !== 'CLEAR'"
              @click="triggerClearAll"
            >
              清空全部
            </button>
          </div>
        </div>
      </div>

      <div v-if="error" class="alert alert-danger" role="alert">{{ error }}</div>
      <div class="dialog-footer">
        <button class="btn" type="button" :disabled="saving" @click="close">取消</button>
        <button class="btn btn-primary" type="button" :disabled="saving || (legacyUrl && !migrate)" @click="submit">{{ saving ? '正在验证…' : '保存设置' }}</button>
      </div>
    </div>
  </ModalShell>
</template>
