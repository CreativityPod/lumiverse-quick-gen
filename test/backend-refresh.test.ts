import { expect, test } from 'bun:test'
import { emptyStep, type Settings } from '../src/model'

test('manual refresh prunes only preferences for missing workflows and connections', async () => {
  const entry = (connectionId: string, workflowId: string) => ({ connectionId, workflowId, source: 'upload', fields: { '1:image': 'image.png' } })
  const active = { ...emptyStep('image'), ...entry('local', 'deleted-active'), outputNodeId: '5', prompt: 'Keep my prompt' }
  const kept = [entry('local', 'current'), entry('older', 'older-workflow')]
  const initial: Settings = {
    kind: 'image', outputTarget: 'preview', step: active,
    workflowImages: [...kept, entry('local', 'deleted-workflow'), entry('removed', 'old-workflow')],
  }
  let stored = structuredClone(initial)
  let writes = 0
  let canReadConnections = true
  let lookupFailed = false
  let handle!: (payload: unknown, userId: string) => Promise<void>
  let response: any
  const connection = (id: string, workflowId: string) => ({ id, name: id, provider: 'comfyui', metadata: {
    comfyui_workflows: [{ id: workflowId, name: workflowId, config: { workflow_api_json: {}, field_mappings: [] } }],
  } })
  const local = connection('local', 'current')
  const older = connection('older', 'older-workflow')
  ;(globalThis as any).spindle = {
    permissions: { has: (permission: string) => permission === 'image_gen' && canReadConnections },
    userStorage: {
      getJson: async (path: string, { fallback }: { fallback: unknown }) => path === 'selection.json' ? structuredClone(stored) : fallback,
      setJson: async (path: string, value: Settings, { userId }: { userId: string }) => {
        expect(path).toBe('selection.json')
        expect(userId).toBe('alice')
        stored = structuredClone(value); writes++
      },
    },
    imageGen: {
      getPromptPresets: async () => ({ presets: [] }), cancelNative: async () => true, listConnections: async () => [local],
      getConnection: async (id: string, userId: string) => {
        expect(userId).toBe('alice')
        if (lookupFailed) throw new Error('Connection lookup unavailable')
        return [local, older].find((profile) => profile.id === id) ?? null
      },
    },
    onFrontendMessage: (handler: typeof handle) => { handle = handler },
    sendToFrontend: (message: unknown) => { response = message },
    on: () => {}, log: { info: () => {}, error: () => {} },
  }
  await import(`../src/backend.ts?refresh=${crypto.randomUUID()}`)
  const bootstrap = async (pruneMissingWorkflows = false) => {
    await handle({ type: 'qg_bootstrap', requestId: 'refresh', pruneMissingWorkflows }, 'alice')
    return response
  }

  expect((await bootstrap()).result.settings).toEqual(initial)
  canReadConnections = false
  expect((await bootstrap(true)).result.settings).toEqual(initial)
  canReadConnections = true
  lookupFailed = true
  expect((await bootstrap(true)).error).toBe('Connection lookup unavailable')
  expect(writes).toBe(0)
  lookupFailed = false
  expect((await bootstrap(true)).result.settings).toEqual(stored)
  expect(stored.workflowImages).toEqual(kept)
  expect(stored.step).toEqual({ ...active, workflowId: '', fields: {}, source: 'none', outputNodeId: '' })
  await bootstrap(true)
  expect(writes).toBe(1)
})
