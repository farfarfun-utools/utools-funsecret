// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { connectionLabel } from '../src/lib/connection'
import { DEFAULT_CONFIG, useFunSecret } from '../src/composables/useFunSecret'
import type { FunSecretBridge, SecretEntry, UToolsApi } from '../src/env'

const url = 'postgresql+psycopg://demo:example@db.invalid:5432/private?token=example'
const entry = { path: ['demo', 'test'] } as SecretEntry

function setup(legacy = false) {
  vi.stubGlobal('localStorage', { getItem: () => null })
  const setItem = vi.fn()
  const info = vi.fn().mockResolvedValue({ database_url: url })
  const copySecret = vi.fn().mockReturnValue(false)
  const read = vi.fn().mockResolvedValue('demo')
  window.utools = { dbStorage: { getItem: () => legacy ? { secretUrl: url } : null, setItem } } as unknown as UToolsApi
  window.funsecret = {
    info, read, copySecret, detect: async () => ({ found: true }), list: async () => [entry],
  } as unknown as FunSecretBridge
  let app!: ReturnType<typeof useFunSecret>
  const wrapper = mount(defineComponent({ setup() { app = useFunSecret(); return () => null } }))
  return { app, wrapper, setItem, read, info }
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete window.funsecret
  delete window.utools
})

it('omits credentials, paths and query parameters from previews', () => {
  expect(connectionLabel(url, 'CLI')).toBe('postgresql+psycopg://db.invalid:5432')
  expect(connectionLabel('sqlite:////home/demo/private.db', 'CLI')).toBe('SQLite 本地文件')
  expect(connectionLabel('example@bad:format', 'CLI')).toBe('地址已隐藏')
  expect(connectionLabel('', 'CLI')).toBe('CLI')
})

it('does not replace a legacy address before confirmation and verification', async () => {
  const { app, setItem, info, wrapper } = setup(true)
  const next = { ...app.settings, secretUrl: '' }
  expect(await app.updateSettings(next)).toContain('确认')
  info.mockRejectedValueOnce(new Error(url))
  expect(await app.updateSettings(next, true)).toContain('验证失败')
  expect(setItem).not.toHaveBeenCalled()
  expect(app.settings.secretUrl).toBe(url)
  expect(await app.updateSettings(next, true)).toBe('')
  expect(app.legacyUrl.value).toBe(false)
  expect(setItem.mock.calls[0][1]).not.toHaveProperty('secretUrl')
  wrapper.unmount()
})

it('keeps failed preferences unchanged and never syncs the session address', async () => {
  const { app, wrapper, setItem } = setup()
  const next = { ...app.settings, secretUrl: url }
  setItem.mockImplementationOnce(() => { throw new Error(url) }).mockReturnValueOnce(false)
  expect(await app.updateSettings(next)).toContain('未保存')
  expect(await app.updateSettings(next)).toContain('未保存')
  expect(app.settings.secretUrl).toBe('')
  expect(await app.updateSettings(next)).toBe('')
  expect(app.settings.secretUrl).toBe(url)
  expect(JSON.stringify(setItem.mock.calls)).not.toContain('example')
  expect(JSON.stringify(setItem.mock.calls)).not.toContain('secretUrl')
  wrapper.unmount()
})

it('reports copy failure and discards reads that finish after hiding', async () => {
  const { app, wrapper, read } = setup()
  await app.copyEntry(entry)
  expect(app.toast.message).toContain('复制失败')
  const pending = app.toggleReveal(entry)
  app.clearRevealed()
  await pending
  expect(app.revealed).toEqual({})
  read.mockRejectedValueOnce(new Error(url))
  await app.copyEntry(entry)
  expect(app.toast.message).not.toContain('example')
  wrapper.unmount()
})

it('does not schedule clearing or show success after a rejected host copy in either entry point', async () => {
  const onMainPush = vi.fn()
  const showNotification = vi.fn()
  const copyText = vi.fn().mockReturnValue(false)
  const setTimeout = vi.fn()
  const readSecret = vi.fn().mockResolvedValue('demo')
  const win = {} as { funsecret: FunSecretBridge }
  vm.runInNewContext(fs.readFileSync(path.resolve('utools/preload.js'), 'utf8'), {
    window: win, utools: { copyText, onMainPush, showNotification, onPluginEnter: vi.fn() },
    require: () => ({ readSecret, listEntries: async () => [entry] }), setTimeout,
  })
  const [search, select] = onMainPush.mock.calls[0]
  expect(win.funsecret.copySecret('demo', 15)).toBe(false)
  await win.funsecret.list()
  const old = search({})[0]
  win.funsecret.setSessionConfig!({ ...DEFAULT_CONFIG, secretUrl: url })
  select({ option: old })
  expect(readSecret).not.toHaveBeenCalled()
  await win.funsecret.list()
  select({ option: search({})[0] })
  await flushPromises()
  expect(readSecret.mock.calls[0][0].secretUrl).toBe(url)
  expect(showNotification).toHaveBeenCalledWith('复制失败，请重试')
  expect(setTimeout).not.toHaveBeenCalled()
})
