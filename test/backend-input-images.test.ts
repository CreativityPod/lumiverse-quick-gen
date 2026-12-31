import { expect, test } from 'bun:test'
import { emptyStep } from '../src/model'

test('refreshes ComfyUI input images per user and uses the refreshed choices for generation', async () => {
  const config = {
    workflow_api_json: { '1': { class_type: 'CLIPTextEncode', inputs: { text: '' } }, '2': { class_type: 'LoadImage', inputs: { image: 'deleted.png' } } },
    field_mappings: [{ nodeId: '1', fieldName: 'text', mappedAs: 'positive_prompt' }, { nodeId: '2', fieldName: 'image', mappedAs: 'custom' }],
    field_options: { '2:image': ['deleted.png'] },
  }
  const connection = { id: 'conn', name: 'ComfyUI', provider: 'comfyui', api_url: 'http://localhost:8188/comfy/', metadata: { comfyui_workflows: [{ id: 'wf', name: 'Workflow', config }] } }
  const original = structuredClone(connection)
  const storage = new Map<string, unknown>()
  const responses = new Map<string, any>()
  const urls: string[] = []
  const calls: any[] = []
  let handle!: (message: unknown, userId: string) => Promise<void>
  let allowProxy = false
  let previewType = 'image/jpeg'
  let portraits: string[] = []
  let schema: unknown = [['new.png'], { image_upload: true }]
  ;(globalThis as any).spindle = {
    permissions: { has: (permission: string) => permission !== 'cors_proxy' || allowProxy },
    userStorage: {
      getJson: async (path: string, { userId, fallback }: any) => structuredClone(storage.get(`${userId}:${path}`) ?? fallback),
      setJson: async (path: string, value: unknown, { userId }: any) => { storage.set(`${userId}:${path}`, structuredClone(value)) },
    },
    imageGen: {
      getPromptPresets: async () => ({ activeId: null, activeConnectionId: 'conn', presets: [] }),
      listConnections: async () => [connection],
      getConnection: async (id: string, userId: string) => id === 'conn' && userId === 'alice' ? connection : null,
      cancelNative: async () => true,
      generateNative: async (input: unknown) => { calls.push(input); return { generated: true, imageId: 'asset' } },
    },
    cors: async (url: string, options: any) => {
      urls.push(url)
      if (url.endsWith('/api/livingcast/portraits')) return { status: 200, body: JSON.stringify({ portraits }) }
      if (options.responseType === 'arraybuffer') {
        return { status: 200, encoding: 'base64', body: '/9j/AA==', headers: { 'content-type': previewType } }
      }
      return { status: 200, body: JSON.stringify({ LoadImage: { input: { required: { image: schema } } } }) }
    },
    images: { list: async () => ({ data: [] }) },
    onFrontendMessage: (callback: typeof handle) => { handle = callback },
    sendToFrontend: (message: any) => { if (message.requestId) responses.set(message.requestId, message) },
    on: () => {}, log: { info: () => {}, error: () => {} },
  }
  await import(`../src/backend.ts?input-images=${crypto.randomUUID()}`)
  async function send(type: string, payload = {}, userId = 'alice') {
    const requestId = crypto.randomUUID()
    await handle({ type, requestId, ...payload }, userId)
    return responses.get(requestId)
  }
  const ids = { connectionId: 'conn', workflowId: 'wf' }
  const preview = (filename: string, userId?: string, fieldKey = '2:image') => send('qg_preview_input_image', { ...ids, fieldKey, filename }, userId)
  expect((await preview('deleted.png')).error).toContain('CORS Proxy permission')
  const refresh = (userId?: string) => send('qg_refresh_input_images', ids, userId)
  expect((await refresh()).error).toContain('CORS Proxy permission')
  allowProxy = true
  expect((await refresh('bob')).ok).toBe(false)
  expect(urls).toEqual([])
  expect((await refresh()).result).toEqual(['new.png'])
  expect(urls).toEqual(['http://localhost:8188/comfy/object_info/LoadImage'])

  expect((await preview('new.png', 'bob')).ok).toBe(false)
  expect((await preview('deleted.png')).ok).toBe(false)
  expect((await preview('new.png', 'alice', '1:text')).ok).toBe(false)
  expect(urls).toHaveLength(1)
  schema = [['folder A/a & b.png', '../escape.png', 'file [output]', 'C:\\temp\\file.png']]
  await refresh()
  const before = urls.length
  for (const path of ['../escape.png', 'file [output]', 'C:\\temp\\file.png']) expect((await preview(path)).ok).toBe(false)
  expect(urls).toHaveLength(before)
  expect((await preview('folder A/a & b.png')).result).toBe('data:image/jpeg;base64,/9j/AA==')
  expect(urls.at(-1)).toBe('http://localhost:8188/comfy/view?type=input&filename=a%20%26%20b.png&subfolder=folder%20A&preview=jpeg%3B55')
  previewType = 'text/html'
  expect((await preview('folder A/a & b.png')).ok).toBe(false)
  schema = [['new.png']]
  await refresh()
  const bootstrap = await send('qg_bootstrap')
  expect(bootstrap.result.catalog.connections[0].inputImages).toEqual(['new.png'])
  expect((await send('qg_bootstrap', {}, 'bob')).result.catalog.connections[0].inputImages).toBeUndefined()
  const start = (image: string) => send('qg_start', { chatId: 'chat', selection: { kind: 'image', step: { ...emptyStep('image'), ...ids, prompt: 'Override', fields: { '2:image': image } } } })
  expect((await start('deleted.png')).error).toContain('Choose an available value')
  schema = ['COMBO', { options: [] }]
  expect((await refresh()).result).toEqual([])
  expect((await start('new.png')).error).toContain('no input images')
  schema = ['COMBO', { options: ['new.png'] }]
  await refresh()
  schema = ['STRING', {}]
  expect((await refresh()).ok).toBe(false)
  expect((await start('new.png')).ok).toBe(true)
  expect(calls[0].parameters.comfyui_field_values.custom).toEqual({ '2:image': 'new.png' })
  expect(connection).toEqual(original)

  // An input omitted by /object_info/LoadImage must still exist on this server.
  const file = 'a'.repeat(64) + ' (2).png'
  const path = 'LivingCast/portraits/' + file
  portraits = ['../' + file]
  expect((await send('qg_saved_portraits', ids)).ok).toBe(false)
  portraits = [file]
  expect((await send('qg_saved_portraits', ids)).result).toEqual([path])
  previewType = 'image/jpeg'
  expect((await preview(path)).ok).toBe(true)
  expect(urls.at(-1)).toContain('subfolder=LivingCast%2Fportraits')
  expect((await preview('LivingCast/portraits/../' + file)).ok).toBe(false)
  portraits = []
  expect((await start(path)).error).toContain('Portrait unavailable')
  expect(calls).toHaveLength(1)
  portraits = [file]
  expect((await start(path)).ok).toBe(true)
  expect(calls[1].parameters.comfyui_field_values.custom).toEqual({ '2:image': path })
  const selection = { kind: 'image', step: { ...ids, fields: { '2:image': path } } }
  await send('qg_save', { selection })
  expect(JSON.stringify(storage.get('alice:selection.json'))).not.toContain(file)
})
