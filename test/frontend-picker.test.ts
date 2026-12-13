import { afterEach, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { setup } from '../src/frontend'
import { emptyStep, normalizeSettings, type Asset, type Settings } from '../src/model'

let cleanup: (() => void) | undefined
afterEach(() => { cleanup?.(); cleanup = undefined })
async function harness({ available = false, source = 'none', selectedSource = null, saved }: { available?: boolean; source?: string; selectedSource?: Pick<Asset, 'id' | 'original_filename'> | null; saved?: Settings } = {}) {
  const dom = new JSDOM('<div id="root"></div>')
  Object.assign(globalThis, { document: dom.window.document, HTMLElement: dom.window.HTMLElement, HTMLVideoElement: dom.window.HTMLVideoElement })
  const root = document.getElementById('root')!
  const events = new Map<string, Set<(payload: any) => void>>()
  const emitted: any[] = [], requests: any[] = []
  const emit = (name: string, payload: any) => {
    emitted.push({ name, payload })
    for (const callback of [...(events.get(name) ?? [])]) callback(payload)
  }
  const availability = (value: boolean) => emit('image_browser:picker:availability', { version: 1, provider: 'image_browser', available: value })
  let receive: (message: any) => void = () => {}
  let chatId: string | null = 'chat'
  let rejectSource = false
  let deferNextSource = false
  let pendingSource: (() => void) | undefined
  let settings: Settings = saved ?? { kind: 'image', outputTarget: 'preview', step: { ...emptyStep('image'), source } }
  const inputImages = ['workflow.png', 'lumiverse-init-first.png', 'second.png']
  const workflow = { id: 'wf', name: 'Source workflow', config: {
    workflow_api_json: { '1': { class_type: 'LoadImage', inputs: { image: 'workflow.png' } } },
    field_mappings: [{ nodeId: '1', fieldName: 'image', mappedAs: 'init_image' }, { nodeId: '1', fieldName: 'image', mappedAs: 'custom' }],
    field_options: { '1:image': ['workflow.png'] },
  } }
  const metadata = { comfyui_workflows: [workflow, { id: 'second', name: 'Second workflow', config: {
    ...workflow.config,
    workflow_api_json: { '1': { class_type: 'LoadImageMask', inputs: { image: 'workflow.png' } } },
    field_options: { '1:image': ['workflow.png', 'second.png'] },
  } }] }
  const ctx = {
    ui: { registerDrawerTab: () => ({ root, setBadge() {}, destroy() {} }), registerInputBarAction: () => ({ onClick: () => () => {}, destroy() {} }) },
    dom: { addStyle: () => () => {} },
    events: {
      on(name: string, callback: (payload: any) => void) {
        if (!events.has(name)) events.set(name, new Set())
        events.get(name)!.add(callback)
        return () => { events.get(name)!.delete(callback) }
      },
      emit(name: string, payload: any) {
        emit(name, payload)
        if (name === 'image_browser:picker:probe' && available) availability(true)
        if (name === 'image_browser:picker:request') emit('image_browser:picker:result', { ...payload, provider: 'image_browser', status: 'opened' })
      },
    },
    getActiveChat: () => ({ chatId }),
    onBackendMessage(callback: typeof receive) { receive = callback; return () => {} },
    sendToBackend(request: any) {
      requests.push(request)
      const reply = () => {
        const result = request.type === 'qg_bootstrap' ? { supported: true, settings, selectedSource, assets: [{ id: 'generated', original_filename: 'image-gen-example.png' }], job: null,
          catalog: { connections: [{ id: 'comfy', name: 'ComfyUI', provider: 'comfyui', metadata, inputImages }, { id: 'other', name: 'Other ComfyUI', provider: 'comfyui', metadata, inputImages }], presets: [] } }
          : request.type === 'qg_save' ? (settings = normalizeSettings(request.selection))
          : { id: request.imageId, original_filename: 'upload.png', mime_type: 'image/png' }
        receive({ requestId: request.requestId, ok: !(request.type === 'qg_source_image' && rejectSource), result, error: 'Image unavailable' })
      }
      if (request.type === 'qg_source_image' && deferNextSource) {
        deferNextSource = false
        pendingSource = reply
      } else queueMicrotask(reply)
    },
  } as unknown as SpindleFrontendContext
  const teardown = setup(ctx)
  cleanup = () => { teardown(); dom.window.close() }
  await Bun.sleep(1)
  const button = () => [...root.querySelectorAll('button')].find((node) => node.textContent === 'Image Browser')!
  const sourceSelect = () => [...root.querySelectorAll('label')].find((node) => node.textContent?.startsWith('Source image override'))!.querySelector('select')!
  return { root, emitted, requests, emit, availability, button, sourceSelect,
    rejectSource() { rejectSource = true },
    deferSource() { deferNextSource = true },
    releaseSource() { pendingSource?.(); pendingSource = undefined },
    switchChat() { chatId = 'other'; emit('CHAT_SWITCHED', {}) },
    result(status: string, extra: any = {}) {
      const request = emitted.filter((event) => event.name === 'image_browser:picker:request').at(-1)!.payload
      emit('image_browser:picker:result', { ...request, provider: 'image_browser', status, ...extra })
    },
  }
}

test('Image Browser button explains missing dependency and follows availability changes', async () => {
  const h = await harness()
  expect(h.button().disabled).toBe(true)
  expect(h.root.textContent).toContain('Image Browser extension v0.1.9')
  h.availability(true); expect(h.button().disabled).toBe(false)
  h.availability(false); expect(h.button().disabled).toBe(true)
  h.availability(true)
  h.emit('SPINDLE_EXTENSION_UNLOADED', { identifier: 'image_browser' })
  expect(h.button().disabled).toBe(true)
})

test('picker accepts one authenticated image, shows its filename, and ignores duplicate results', async () => {
  const h = await harness({ available: true })
  h.button().click(); await Bun.sleep(1)
  expect(h.button().disabled).toBe(true)
  h.result('selected', { imageId: 'upload' }); await Bun.sleep(1)
  expect(h.sourceSelect().value).toBe('upload')
  expect(h.sourceSelect().selectedOptions[0]!.textContent).toBe('Selected image: upload.png')
  expect(h.requests.filter((request) => request.type === 'qg_source_image')).toHaveLength(1)
  h.result('selected', { imageId: 'duplicate' }); await Bun.sleep(1)
  expect(h.sourceSelect().value).toBe('upload')
  expect(h.button().disabled).toBe(false)
})

test('reopening the picker sends the current source ID, including a newly selected upload', async () => {
  const h = await harness({ available: true, source: 'generated' })
  const lastRequest = () => h.emitted.filter((event) => event.name === 'image_browser:picker:request').at(-1)!.payload
  h.button().click(); await Bun.sleep(1)
  expect(lastRequest().selectedImageId).toBe('generated')
  h.result('selected', { imageId: 'upload' }); await Bun.sleep(1)
  h.button().click(); await Bun.sleep(1)
  expect(lastRequest().selectedImageId).toBe('upload')
  h.result('cancelled'); await Bun.sleep(1)
  const source = h.sourceSelect()
  source.value = 'generated'
  source.dispatchEvent(new document.defaultView!.Event('change'))
  h.button().click(); await Bun.sleep(1)
  expect(lastRequest().selectedImageId).toBe('generated')
})

test.each(['none', 'last'])('source option %s opens a fresh picker without an image anchor', async (source) => {
  const h = await harness({ available: true, source })
  h.button().click(); await Bun.sleep(1)
  const request = h.emitted.filter((event) => event.name === 'image_browser:picker:request').at(-1)!.payload
  expect(request.selectedImageId).toBeUndefined()
})

test.each(['cancelled', 'wrong-request', 'chat-changed', 'unavailable'] as const)('picker preserves source after %s', async (scenario) => {
  const h = await harness({ available: true, source: 'generated' })
  h.button().click(); await Bun.sleep(1)
  if (scenario === 'cancelled') h.result('cancelled')
  else {
    if (scenario === 'chat-changed') h.switchChat()
    if (scenario === 'unavailable') h.rejectSource()
    h.result('selected', { imageId: 'upload', ...(scenario === 'wrong-request' ? { requestId: 'unrelated' } : {}) })
  }
  await Bun.sleep(1)
  expect(h.sourceSelect().value).toBe('generated')
  if (scenario === 'chat-changed') expect(h.emitted.some((event) => event.name === 'image_browser:picker:cancel')).toBe(true)
})

test('restored source from outside the generated list keeps its filename', async () => {
  const h = await harness({ source: 'upload', selectedSource: { id: 'upload', original_filename: 'portrait.png' } })
  expect(h.sourceSelect().value).toBe('upload')
  expect(h.sourceSelect().selectedOptions[0]!.textContent).toBe('Selected image: portrait.png')
})

test.each([['Workflow', 'second'], ['ComfyUI connection', 'other']])('changing %s clears the source override', async (label, target) => {
  const h = await harness({ available: true })
  const select = (label: string) => [...h.root.querySelectorAll('label')].find((node) => node.textContent?.startsWith(label))!.querySelector('select')!
  h.button().click(); await Bun.sleep(1)
  h.result('selected', { imageId: 'upload' }); await Bun.sleep(1)
  expect(h.sourceSelect().value).toBe('upload')
  expect(select('image ·').disabled).toBe(true)

  h.button().click(); await Bun.sleep(1)
  const workflowControl = select(label)
  workflowControl.value = target
  workflowControl.dispatchEvent(new document.defaultView!.Event('change'))
  expect(h.sourceSelect().value).toBe('none')
  expect(select('image ·').disabled).toBe(false)
  expect(select('image ·').value).toBe('workflow.png')
  expect(h.emitted.some((event) => event.name === 'image_browser:picker:cancel')).toBe(true)
  h.result('selected', { imageId: 'late-upload' }); await Bun.sleep(1)
  expect(h.requests.filter((request) => request.type === 'qg_source_image')).toHaveLength(1)
})

test('remembers each workflow’s image choices across switches and panel refresh', async () => {
  const h = await harness({ available: true })
  const select = (label: string) => [...h.root.querySelectorAll('label')].find((node) => node.textContent?.startsWith(label))!.querySelector('select')!
  const choose = (label: string, value: string) => {
    const menu = select(label)
    menu.value = value
    menu.dispatchEvent(new document.defaultView!.Event('change'))
  }
  const expectImages = (file: string, source: string) => {
    expect(select('image ·').value).toBe(file)
    expect(h.sourceSelect().value).toBe(source)
  }
  choose('image ·', 'lumiverse-init-first.png')
  expect(h.requests.at(-1)).toMatchObject({ type: 'qg_save', selection: { step: { workflowId: 'wf', fields: { '1:image': 'lumiverse-init-first.png' } } } })
  h.button().click(); await Bun.sleep(1)
  h.result('selected', { imageId: 'upload' }); await Bun.sleep(1)
  expectImages('lumiverse-init-first.png', 'upload')

  choose('Workflow', 'second')
  expectImages('workflow.png', 'none')
  choose('image ·', 'second.png')
  choose('Source image override', 'generated')
  expect(h.requests.at(-1)).toMatchObject({ type: 'qg_save', selection: { step: { workflowId: 'second', source: 'generated', fields: { '1:image': 'second.png' } } } })
  const refresh = [...h.root.querySelectorAll('button')].find((button) => button.textContent === 'Refresh')!
  refresh.click(); await Bun.sleep(1)
  expect(h.requests.filter((request) => request.type === 'qg_bootstrap').map((request) => request.pruneMissingWorkflows)).toEqual([false, true])
  expectImages('second.png', 'generated')

  choose('Workflow', 'wf'); await Bun.sleep(1)
  expectImages('lumiverse-init-first.png', 'upload')
  expect(h.sourceSelect().selectedOptions[0]!.textContent).toBe('Selected image: upload.png')
  expect(select('image ·').disabled).toBe(true)
  choose('Source image override', 'none')
  expect(select('image ·').disabled).toBe(false)

  choose('ComfyUI connection', 'other')
  expectImages('workflow.png', 'none')
  choose('ComfyUI connection', 'comfy')
  expectImages('lumiverse-init-first.png', 'none')
  choose('Workflow', 'second')
  expectImages('second.png', 'generated')
  expect(h.requests.some((request) => request.type === 'qg_start')).toBe(false)
})

test('a confirmed Image Browser selection is saved for its original workflow even after switching', async () => {
  const h = await harness({ available: true })
  const chooseWorkflow = (id: string) => {
    const menu = [...h.root.querySelectorAll('label')].find((label) => label.textContent?.startsWith('Workflow'))!.querySelector('select')!
    menu.value = id
    menu.dispatchEvent(new document.defaultView!.Event('change'))
  }
  h.deferSource()
  h.button().click(); await Bun.sleep(1)
  h.result('selected', { imageId: 'upload' })
  chooseWorkflow('second')
  h.releaseSource(); await Bun.sleep(1)
  expect(h.sourceSelect().value).toBe('none')
  expect(h.requests.at(-1)).toMatchObject({ type: 'qg_save', selection: {
    step: { workflowId: 'second', source: 'none' },
    workflowImages: [{ connectionId: 'comfy', workflowId: 'wf', source: 'upload' }],
  } })
  chooseWorkflow('wf'); await Bun.sleep(1)
  expect(h.sourceSelect().value).toBe('upload')
  expect(h.sourceSelect().selectedOptions[0]?.textContent).toBe('Selected image: upload.png')
})

test('restores the default workflow’s images after a missing active workflow is cleared', async () => {
  const h = await harness({ saved: {
    kind: 'image', outputTarget: 'preview', step: { ...emptyStep('image'), connectionId: 'comfy' },
    workflowImages: [{ connectionId: 'comfy', workflowId: 'wf', fields: { '1:image': 'lumiverse-init-first.png' }, source: 'upload' }],
  } })
  const filename = [...h.root.querySelectorAll('label')].find((label) => label.textContent?.startsWith('image ·'))!.querySelector('select')!
  expect(filename.value).toBe('lumiverse-init-first.png')
  expect(h.sourceSelect().value).toBe('upload')
  expect(h.sourceSelect().selectedOptions[0]?.textContent).toBe('Selected image: upload.png')
})
