import { expect, test } from 'bun:test'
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
      listConnections: async () => [], cancelNative: async () => true,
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
})
