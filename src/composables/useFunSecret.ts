import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import type { CliDetectResult, FunSecretConfig, SecretEntry, StoreInfo, SyncOptions } from '../env'
import { buildCategoryGroups, entryKey, filterEntries, formatPath } from '../lib/tree'

export const PANEL_HEIGHT = 580
const SETTINGS_KEY = 'funsecret_settings_v1'

export const DEFAULT_CONFIG: FunSecretConfig = {
  binaryPath: '',
  secretPath: '',
  secretUrl: '',
  clipboardClearSeconds: 30,
  revealSeconds: 15,
  theme: 'system',
}

function loadSettings() {
  try {
    const db = window.utools?.dbStorage
    const synced = db?.getItem(SETTINGS_KEY)
    const local = synced == null ? window.localStorage.getItem(SETTINGS_KEY) : null
    const raw = synced ?? JSON.parse(local || 'null')
    if (raw != null && (typeof raw !== 'object' || Array.isArray(raw))) throw new Error()
    const config: FunSecretConfig = { ...DEFAULT_CONFIG, ...raw }
    if (![config.binaryPath, config.secretPath, config.secretUrl].every(value => typeof value === 'string')) throw new Error()
    return { config, failed: false, localOnly: !!local }
  } catch {
    return { config: { ...DEFAULT_CONFIG }, failed: true, localOnly: false }
  }
}

function saveSettings(config: FunSecretConfig, localOnly: boolean) {
  const payload = {
    binaryPath: config.binaryPath.trim(),
    secretPath: config.secretPath.trim(),
    clipboardClearSeconds: Number(config.clipboardClearSeconds) || 0,
    revealSeconds: Math.max(3, Number(config.revealSeconds) || 15),
    theme: config.theme === 'dark' || config.theme === 'light' ? config.theme : 'system',
  }
  const db = localOnly ? undefined : window.utools?.dbStorage
  if (db) {
    if (db.setItem(SETTINGS_KEY, payload) === false) throw new Error()
  } else {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload))
  }
  return { ...payload, secretUrl: config.secretUrl.trim() }
}

export function applyTheme(theme: FunSecretConfig['theme']): void {
  const root = document.documentElement
  if (theme === 'dark' || theme === 'light') {
    root.dataset.theme = theme
  } else if (window.utools?.isDarkColors) {
    root.dataset.theme = window.utools.isDarkColors() ? 'dark' : 'light'
  } else {
    delete root.dataset.theme
  }
}

export function useFunSecret() {
  const loaded = loadSettings()
  const settings = reactive<FunSecretConfig>(loaded.config)
  const legacyUrl = ref(Boolean(settings.secretUrl.trim()))
  if (loaded.localOnly) window.funsecret?.setSessionConfig?.({ ...settings })
  let refreshId = 0
  const cliStatus = ref<CliDetectResult | null>(null)
  const storeInfo = ref<StoreInfo | null>(null)
  const entries = ref<SecretEntry[]>([])
  const loading = ref(false)
  const busyKey = ref('')
  const errorMessage = ref('')

  const search = ref('')
  const selectedCategory = ref('')
  const selectedSubCategory = ref('')
  const activeIndex = ref(0)

  const revealed = reactive<Record<string, string>>({})
  const remaining = reactive<Record<string, number>>({})
  let revealEpoch = 0
  const revealTimers = new Map<string, ReturnType<typeof setInterval>>()

  const toast = reactive({
    visible: false,
    message: '',
    error: false,
  })
  let toastTimer: ReturnType<typeof setTimeout> | null = null

  function showToast(message: string, isError = false) {
    toast.message = message
    toast.error = isError
    toast.visible = true
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toast.visible = false
    }, isError ? 3600 : 2200)
  }

  function clearRevealed(key?: string) {
    if (key) {
      delete revealed[key]
      delete remaining[key]
      const timer = revealTimers.get(key)
      if (timer) {
        clearInterval(timer)
        revealTimers.delete(key)
      }
      return
    }
    revealEpoch++
    for (const timer of revealTimers.values()) clearInterval(timer)
    revealTimers.clear()
    for (const k of Object.keys(revealed)) {
      delete revealed[k]
      delete remaining[k]
    }
  }

  const categoryGroups = computed(() => buildCategoryGroups(entries.value))
  const filteredEntries = computed(() =>
    filterEntries(entries.value, {
      category: selectedCategory.value,
      subCategory: selectedSubCategory.value,
      keyword: search.value,
    }),
  )

  watch([search, selectedCategory, selectedSubCategory], () => {
    clearRevealed()
    activeIndex.value = 0
  })

  watch(
    () => settings.theme,
    value => applyTheme(value),
    { immediate: true },
  )

  async function refresh() {
    const id = ++refreshId
    clearRevealed()
    if (loaded.failed) {
      errorMessage.value = '无法读取原配置，已暂停读写。请检查存储后重新打开插件。'
      return
    }
    const bridge = window.funsecret
    if (!bridge) {
      cliStatus.value = {
        found: false,
        path: null,
        version: null,
        supportsJson: false,
        supportsDelete: false,
        supportsStdin: false,
        error: '当前运行在浏览器预览模式，未接入 uTools Preload 宿主环境',
      }
      return
    }

    loading.value = true
    errorMessage.value = ''
    try {
      const detected = await bridge.detect({ ...settings })
      if (id !== refreshId) return
      cliStatus.value = detected
      if (!detected.found) {
        storeInfo.value = null
        entries.value = []
        return
      }
      const [infoRes, listRes] = await Promise.all([
        bridge.info({ ...settings }),
        bridge.list({ ...settings }),
      ])
      if (id !== refreshId) return
      storeInfo.value = infoRes
      entries.value = listRes
      if (selectedCategory.value && !listRes.some(item => item.path[0] === selectedCategory.value)) {
        selectedCategory.value = ''
        selectedSubCategory.value = ''
      }
    } catch {
      if (id !== refreshId) return
      storeInfo.value = null
      entries.value = []
      errorMessage.value = '读取 funsecret 数据失败，请检查连接和权限'
      showToast(errorMessage.value, true)
    } finally {
      if (id === refreshId) loading.value = false
    }
  }

  async function copyEntry(entry: SecretEntry) {
    const epoch = revealEpoch
    const bridge = window.funsecret
    if (!bridge) return
    const key = entryKey(entry.path)
    busyKey.value = key
    try {
      const value = await bridge.read({ ...settings }, entry.path)
      if (epoch !== revealEpoch || document.hidden) return
      if (bridge.copySecret(value, settings.clipboardClearSeconds) === false) {
        showToast('复制失败，请重试', true)
        return
      }
      const clearTip = settings.clipboardClearSeconds > 0
        ? `（${settings.clipboardClearSeconds}s 后自动清空）`
        : ''
      showToast(`已复制 ${formatPath(entry.path)}${clearTip}`)
    } catch {
      showToast('读取密钥失败，请检查连接和权限', true)
    } finally {
      busyKey.value = ''
    }
  }

  async function toggleReveal(entry: SecretEntry) {
    const epoch = revealEpoch
    const key = entryKey(entry.path)
    if (key in revealed) {
      clearRevealed(key)
      return
    }
    const bridge = window.funsecret
    if (!bridge) return
    busyKey.value = key
    try {
      const value = await bridge.read({ ...settings }, entry.path)
      if (epoch !== revealEpoch || document.hidden) return
      revealed[key] = value
      remaining[key] = settings.revealSeconds
      const until = Date.now() + settings.revealSeconds * 1000
      const timer = setInterval(() => {
        remaining[key] = Math.ceil((until - Date.now()) / 1000)
        if (remaining[key] <= 0) clearRevealed(key)
      }, 1000)
      revealTimers.set(key, timer)
    } catch {
      showToast('读取密钥失败，请检查连接和权限', true)
    } finally {
      busyKey.value = ''
    }
  }

  async function readForEdit(entry: SecretEntry): Promise<string> {
    const bridge = window.funsecret
    if (!bridge) throw new Error('未连接到 funsecret Preload')
    return bridge.read({ ...settings }, entry.path)
  }

  async function saveEntry(
    path: string[],
    value: string,
    expire: number | null = null,
    originalPath: string[] | null = null,
  ) {
    const bridge = window.funsecret
    if (!bridge) throw new Error('未连接到 funsecret Preload')
    await bridge.write({ ...settings }, path, value, expire)

    // 如果用户修改了路径且 CLI 支持 delete，删除旧路径完成重命名
    if (
      originalPath &&
      entryKey(originalPath) !== entryKey(path) &&
      cliStatus.value?.supportsDelete
    ) {
      try {
        await bridge.remove({ ...settings }, originalPath)
      } catch { /* 旧路径可能已不存在 */ }
    }
    clearRevealed()
    await refresh()
    showToast(`已保存 ${formatPath(path)}`)
  }

  async function deleteEntry(entry: SecretEntry) {
    const bridge = window.funsecret
    if (!bridge) return
    const key = entryKey(entry.path)
    busyKey.value = key
    try {
      await bridge.remove({ ...settings }, entry.path)
      clearRevealed(key)
      await refresh()
      showToast(`已删除 ${formatPath(entry.path)}`)
    } catch {
      showToast('删除密钥失败，请检查连接和权限', true)
    } finally {
      busyKey.value = ''
    }
  }

  async function syncDb(direction: 'save' | 'load', options: SyncOptions) {
    const bridge = window.funsecret
    if (!bridge) throw new Error('未连接到 funsecret Preload')
    const result = await bridge.sync({ ...settings }, direction, options)
    await refresh()
    const actionLabel = direction === 'save' ? '保存到远端数据库' : '从远端数据库加载'
    const countText = typeof result?.synced === 'number' ? `（${result.synced} 条）` : ''
    showToast(`${actionLabel}完成${countText}`)
    return result
  }

  async function clearAll() {
    if (loaded.failed) throw new Error('未读取到原配置')
    const bridge = window.funsecret
    if (!bridge) throw new Error('未连接到 funsecret Preload')
    const count = await bridge.clear({ ...settings })
    clearRevealed()
    await refresh()
    showToast(count > 0 ? `已清空 ${count} 条密钥` : '已清空当前密钥库')
  }

  async function updateSettings(next: FunSecretConfig, migrate = false): Promise<string> {
    if (loaded.failed) return '原配置读取失败，未保存。请先重新打开插件。'
    if (legacyUrl.value && !migrate) return '请先确认已保存原连接地址，再迁移旧设置。'
    if ([next.binaryPath, next.secretPath].some(path => path.includes('://'))) return '路径字段只接受本机路径，请将连接地址填在 FUN_SECRET_URL。'
    if (legacyUrl.value) {
      try {
        const bridge = window.funsecret
        if (!bridge || !(await bridge.detect(next)).found) throw new Error()
        await bridge.info(next)
      } catch {
        return '新连接验证失败，原配置已保留。请检查 CLI 和连接地址。'
      }
    }
    try {
      Object.assign(settings, saveSettings(next, loaded.localOnly))
    } catch {
      return '设置未保存，请检查存储后重试。原配置已保留。'
    }
    legacyUrl.value = false
    window.funsecret?.setSessionConfig?.({ ...settings })
    entries.value = []
    storeInfo.value = null
    await refresh()
    if (!errorMessage.value) showToast(settings.secretUrl ? '偏好已保存，连接地址仅本次生效' : '设置已保存')
    return ''
  }

  function selectCategory(cat: string, sub = '') {
    selectedCategory.value = cat
    selectedSubCategory.value = sub
  }

  onBeforeUnmount(() => {
    clearRevealed()
    if (toastTimer) clearTimeout(toastTimer)
  })

  return {
    settings,
    remaining,
    legacyUrl,
    cliStatus,
    storeInfo,
    entries,
    categoryGroups,
    filteredEntries,
    loading,
    busyKey,
    errorMessage,
    search,
    selectedCategory,
    selectedSubCategory,
    activeIndex,
    revealed,
    toast,
    showToast,
    clearRevealed,
    refresh,
    copyEntry,
    toggleReveal,
    readForEdit,
    saveEntry,
    deleteEntry,
    syncDb,
    clearAll,
    updateSettings,
    selectCategory,
  }
}
