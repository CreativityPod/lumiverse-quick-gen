import { expect, test } from 'bun:test'
import { livingCastOrigin, portraitOrigins } from '../src/living-cast'
import { sceneDefaults, type Catalog, type Workflow } from '../src/model'

test('Scene resolves saved, active and compatible workflows within the selected connection', () => {
  const workflow = (id: string, usable = true): Workflow => ({
    id, name: id, config: {
      workflow_api_json: { '1': { class_type: 'CLIPTextEncode', inputs: { text: '' } } },
      field_mappings: usable ? [{ nodeId: '1', fieldName: 'text', mappedAs: 'positive_prompt' }] : [],
    },
  })
  const connection = (id: string, active: string) => ({
    id, name: id, provider: 'comfyui', metadata: {
      comfyui_workflows: [workflow('broken', false), workflow('shared'), workflow('preferred')],
      comfyui_active_workflow_id: active,
    },
  })
  const catalog: Catalog = {
    connections: [connection('other', 'broken'), connection('active', 'preferred')],
    activeConnectionId: 'active', activeId: 'main',
    presets: ['first', 'main'].map(id => ({ id, name: id, mode: 'custom' })),
  }
  const defaults = { connectionId: 'active', workflowId: 'preferred', presetId: 'main' }
  expect(sceneDefaults(catalog)).toEqual(defaults)
  // An ID reused on another server must not override that server's active workflow.
  expect(sceneDefaults(catalog, { connectionId: 'gone', workflowId: 'shared', presetId: 'deleted' })).toEqual(defaults)
  expect(sceneDefaults(catalog, { ...defaults, workflowId: 'gone', presetId: '' })).toEqual({ ...defaults, presetId: '' })
  expect(sceneDefaults(catalog, { ...defaults, connectionId: 'other', workflowId: 'gone' }))
    .toEqual({ connectionId: 'other', workflowId: 'shared', presetId: 'main' })
  expect(sceneDefaults({ ...catalog, activeConnectionId: null, activeId: null }))
    .toEqual({ connectionId: 'other', workflowId: 'shared', presetId: 'first' })
  expect(sceneDefaults({ ...catalog, connections: [], presets: [] }, defaults))
    .toEqual({ connectionId: '', workflowId: '', presetId: '' })
})

test('Scene stores only selector IDs and context count per authenticated account and card, in selection order', async () => {
  const storage = new Map<string, unknown>()
  const replies = new Map<string, any>()
  let handle!: (payload: unknown, userId: string) => Promise<void>
  ;(globalThis as any).spindle = {
    permissions: { has: () => true },
    userStorage: {
      getJson: async (path: string, { userId, fallback }: any) => storage.get(userId + ':' + path) ?? fallback,
      setJson: async (path: string, value: unknown, { userId }: any) => {
        await Bun.sleep(2)
        storage.set(userId + ':' + path, value)
      },
    },
    imageGen: {
      getPromptPresets: async () => ({ activeId: null, activeConnectionId: null, presets: [] }),
      listConnections: async () => ['home', 'studio'].map(id => ({ id, provider: 'comfyui', metadata: {} })),
      getConnection: async (id: string) => ['home', 'studio'].includes(id) ? { id, provider: 'comfyui' } : null,
      cancelNative: async () => true,
    },
    onFrontendMessage(fn: typeof handle) { handle = fn },
    sendToFrontend(msg: any) { replies.set(msg.requestId, msg) },
    log: { info() {} },
  }
  await import('../src/backend.ts?scenePrefs=' + crypto.randomUUID())
  async function send(type: string, selection?: unknown, userId = 'alice', cardId = 'ada', contextMessages?: unknown) {
    const requestId = crypto.randomUUID()
    await handle({ type, requestId, cardId, selection, contextMessages, userId: 'bob' }, userId)
    return replies.get(requestId)
  }
  const selected = { connectionId: 'server', workflowId: 'scene', presetId: 'main' }
  expect((await send('qg_scene_save', { ...selected, prompt: 'private', fields: { image: 'file' }, source: 'portrait' })).ok).toBe(true)
  expect([...storage.values()]).toEqual([selected])
  expect((await send('qg_scene_catalog', undefined, 'bob')).result.selection).toBeNull()
  expect((await send('qg_scene_catalog', undefined, 'alice', 'bea')).result.selection).toBeNull()
  expect((await send('qg_scene_save', selected, 'alice', '')).ok).toBe(false)
  expect((await send('qg_scene_save', { ...selected, workflowId: '' })).ok).toBe(false)
  const manual = { ...selected, presetId: '' }
  const [, , catalog] = await Promise.all([
    send('qg_scene_save', { ...selected, presetId: 'intermediate' }),
    send('qg_scene_save', manual),
    send('qg_scene_catalog'),
  ])
  expect(catalog.result.selection).toEqual(manual)
  expect([...storage.values()]).toEqual([manual])
  const saveCount = (count: unknown) => send('qg_scene_save', undefined, 'alice', 'ada', count)
  for (const bad of [0, 11, 1.5, '4']) expect((await saveCount(bad)).ok).toBe(false)
  const [, , latest] = await Promise.all([saveCount(4), send('qg_scene_save', selected), send('qg_scene_catalog')])
  expect(latest.result).toMatchObject({ selection: selected, contextMessages: 4 })
  expect((await send('qg_scene_catalog', undefined, 'bob')).result.contextMessages).toBeUndefined()
  expect((await send('qg_scene_save', undefined, 'alice', 'bea', 1)).ok).toBe(true)
  expect((await send('qg_scene_catalog', undefined, 'alice', 'bea')).result)
    .toMatchObject({ selection: null, contextMessages: 1 })
  expect([...storage.values()]).toEqual([{ ...selected, contextMessages: 4 }, { contextMessages: 1 }])
  const custom = { connectionId: 'home', useCustomLivingCastUrl: true, customLivingCastUrl: 'http://127.0.0.1:8999' }
  const studio = { ...custom, connectionId: 'studio', useCustomLivingCastUrl: false }
  const save = (selection: unknown) => send('qg_scene_living_cast_save', selection)
  const [first, second, next] = await Promise.all([save({ ...custom, extra: 'ignored' }), save(studio),
    send('qg_scene_catalog', undefined, 'alice', 'other-card')])
  expect(first.ok && second.ok).toBe(true)
  expect(next.result.livingCast).toEqual([studio, custom])
  expect((await send('qg_scene_catalog', undefined, 'bob')).result.livingCast).toEqual([])
  expect((await save({ ...custom, connectionId: 'missing' })).ok).toBe(false)
  expect((await save({ ...custom, customLivingCastUrl: 'https://localhost:8188/path' })).ok).toBe(false)
  expect((await send('qg_scene_catalog')).result.livingCast).toEqual([studio, custom])
})

test('Living Cast lookup prefers the exact origin and keeps scheme, port and LAN host isolated', () => {
  expect(portraitOrigins('https://127.0.0.1:9123')).toEqual([
    'https://127.0.0.1:9123', 'https://localhost:9123', 'https://[::1]:9123',
  ])
  expect(portraitOrigins('http://[::1]')).toEqual(['http://[::1]', 'http://localhost', 'http://127.0.0.1'])
  expect(portraitOrigins('http://192.168.1.1:8188')).toEqual(['http://192.168.1.1:8188'])
  expect(portraitOrigins('http://localhost:8188', {
    connectionId: 'home', useCustomLivingCastUrl: true, customLivingCastUrl: 'http://127.0.0.1:8000',
  })).toEqual(['http://127.0.0.1:8000'])
  expect(livingCastOrigin(' HTTP://LOCALHOST:8188/ ')).toBe('http://localhost:8188')
  expect(livingCastOrigin('http://[::1]:8199')).toBe('http://[::1]:8199')
  expect(livingCastOrigin('https://172.16.1.2')).toBe('https://172.16.1.2')
  for (const url of ['https://localhost:8188/path', 'http://localhost:8188/?token=test', 'https://localhost/#test',
    'http://user@localhost:8188', 'ftp://127.0.0.1', 'http://10.1.2.3.example.com', 'http://172.32.1.2', 'bad URL']) {
    expect(livingCastOrigin(url)).toBeUndefined()
  }
})
