import { expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { setup } from '../src/frontend'
import { emptyStep, portraitInput, portraitReferencePrompt } from '../src/model'

async function harness(canReadImages = false, portraits = ['a'.repeat(64) + ' (1).png']) {
  const dom = new JSDOM('<main></main>')
  Object.assign(globalThis, { document: dom.window.document, HTMLElement: dom.window.HTMLElement, HTMLVideoElement: dom.window.HTMLVideoElement })
  const drawer = document.querySelector('main')!
  const events = new Map<string, Set<(payload: any) => void>>()
  const results: any[] = [], calls: any[] = [], cancelled: string[] = []
  const requests: any[] = [], cancellations: any[] = []
  const emit = (name: string, payload: any) => {
    if (name === 'image_browser:picker:request') requests.push(payload)
    if (name === 'image_browser:picker:cancel') cancellations.push(payload)
    if (name === 'quick_gen:portrait:result') results.push(payload)
    for (const callback of events.get(name) ?? []) callback(payload)
  }
  let send!: (request: any, userId: string) => Promise<void>
  let receive!: (message: any) => void
  const progress = (data: object) => emit('IMAGE_GEN_PROGRESS', { assetId: calls.at(-1).clientJobId, chatId: 'chat', ...data })
  const bar = () => document.querySelector<HTMLProgressElement>('article progress')
  let finish!: () => void
  let fail!: () => void
  const config = {
    workflow_api_json: { '1': { class_type: 'CLIPTextEncode', inputs: { text: '' } }, '2': { class_type: 'Sampler', inputs: { steps: 20 } } },
    field_mappings: [{ nodeId: '1', fieldName: 'text', mappedAs: 'positive_prompt' }, { nodeId: '2', fieldName: 'steps', mappedAs: 'custom' }],
  }
  const workflows = [
    { id: 'default', name: 'Default', config },
    { id: 'ref', name: 'Reference', config: {
      workflow_api_json: { ...config.workflow_api_json, '4': { class_type: 'LoadImage', inputs: { image: 'original.png' } } },
      field_mappings: [...config.field_mappings, ...['custom', 'init_image'].map(mappedAs => ({ nodeId: '4', fieldName: 'image', mappedAs }))],
    } },
    { id: 'files', name: 'Comfy files', config: {
      workflow_api_json: { ...config.workflow_api_json, '7': { class_type: 'LoadImage', inputs: { image: 'old.png' } } },
      field_mappings: [...config.field_mappings, { nodeId: '7', fieldName: 'image', mappedAs: 'custom' }],
      field_options: { '7:image': Array.from({ length: 14 }, (_, i) => 'sample-' + i + '.png') },
    } },
    { id: 'multi', name: 'Pose and face', config: {
      workflow_api_json: { ...config.workflow_api_json,
        '5': { class_type: 'LoadImage', _meta: { title: 'Pose' }, inputs: { image: 'pose.png' } },
        '6': { class_type: 'LoadImage', _meta: { title: 'Face' }, inputs: { image: 'face.png' } },
      },
      field_mappings: [...config.field_mappings,
        { nodeId: '5', fieldName: 'image', mappedAs: 'custom' },
        { nodeId: '5', fieldName: 'image', mappedAs: 'init_image' },
        { nodeId: '6', fieldName: 'image', mappedAs: 'custom' },
      ],
      field_options: { '5:image': ['pose.png', 'other.png'] },
    } },
    { id: 'browser-only', name: 'Initial image only', config: {
      workflow_api_json: { ...config.workflow_api_json, '8': { class_type: 'LoadImage', inputs: { image: 'initial.png' } } },
      field_mappings: [config.field_mappings[0], { nodeId: '8', fieldName: 'image', mappedAs: 'init_image' }],
    } },
    { id: 'portrait', name: 'Portrait', config: {
      workflow_api_json: { ...config.workflow_api_json, '3': { class_type: 'CLIPTextEncode', inputs: { text: 'default' } } },
      field_mappings: [...config.field_mappings, { nodeId: '3', fieldName: 'text', mappedAs: 'negative_prompt' }],
    } },
  ]
  const selection = { kind: 'image', outputTarget: 'chat_attachment', step: { ...emptyStep('image'), prompt: 'Drawer', connectionId: 'conn', workflowId: 'default' } }
  const inserted: any[] = []
  const storage = new Map<string, any>([['selection.json', selection]])
  const connection = { id: 'conn', name: 'ComfyUI', provider: 'comfyui', metadata: { comfyui_workflows: workflows } }
  const connections = [connection, { ...connection, id: 'studio', name: 'Studio' }]
  ;(globalThis as any).spindle = {
    chat: { appendMessage: async (chatId: string, message: unknown) => { inserted.push({ chatId, message }); return { id: 'inserted' } } },
    permissions: { has: (permission: string) => permission === 'chat_mutation' || permission === 'image_gen' || permission === 'cors_proxy' || (canReadImages && permission === 'images') },
    cors: async (url: string) => url.endsWith('/api/livingcast/portraits')
      ? { status: 200, body: JSON.stringify({ portraits }) }
      : ({ status: 200, encoding: 'base64', body: '/9j/AA==', headers: { 'content-type': 'image/jpeg' } }),
    images: {
      list: async () => ({ data: [] }),
      get: async (id: string, options: { userId: string }) => id === 'missing' || options.userId !== 'alice' ? null
        : { id, original_filename: id + '.png', mime_type: 'image/png' },
    },
    userStorage: {
      getJson: async (path: string, options: any) => structuredClone(storage.get(path) ?? options.fallback),
      setJson: async (path: string, value: any) => storage.set(path, structuredClone(value)),
    },
    imageGen: {
      getPromptPresets: async () => ({ activeId: 'main', activeConnectionId: 'conn', presets: [{ id: 'main', name: 'Main', mode: 'parsed_custom', prompt: 'Use cinematic style', negativePrompt: 'text' }, { id: 'sketch', name: 'Sketch', mode: 'parsed_custom', prompt: 'Draw a sketch', negativePrompt: 'blur' }] }),
      listConnections: async () => connections,
      getConnection: async () => connection,
      cancelNative: async (job: string) => { cancelled.push(job); return true },
      generateNative: async (input: any) => {
        calls.push(input)
        await new Promise<void>((resolve, reject) => {
          finish = resolve
          fail = () => reject(new Error('Generation failed'))
        })
        return { generated: true, imageId: 'output', mediaType: 'image' }
      },
    },
    onFrontendMessage(callback: typeof send) { send = callback },
    sendToFrontend(message: any) { receive(structuredClone(message)) },
    on(name: string) { if (name === 'IMAGE_GEN_PROGRESS') throw new Error('Backend event unavailable') },
    log: { info() {} },
  }
  await import(`../src/backend.ts?portrait=${crypto.randomUUID()}`)
  let chatId = 'chat'
  let cardId: string | null = 'card-ada'
  const teardown = setup({
    ui: {
      registerDrawerTab: () => ({ root: drawer, setBadge() {}, destroy() {} }),
      registerInputBarAction: () => ({ onClick: () => () => {}, destroy() {} }),
      showModal({ persistent }: { persistent: boolean }) {
        const root = document.createElement('article')
        document.body.append(root)
        let close: () => void
        const dismiss = () => { if (root.isConnected) { root.remove(); close() } }
        if (!persistent) root.onclick = event => { if (event.target === root) dismiss() }
        return { root, onDismiss(callback: () => void) { close = callback }, dismiss }
      },
    },
    dom: { addStyle: () => () => {} },
    events: {
      on(name: string, callback: (payload: any) => void) {
        if (!events.has(name)) events.set(name, new Set())
        events.get(name)!.add(callback)
        return () => events.get(name)!.delete(callback)
      }, emit,
    },
    permissions: { getGranted: async () => ['chat_mutation'] },
    getActiveChat: () => ({ chatId, characterId: cardId }),
    onBackendMessage(callback: typeof receive) { receive = callback; return () => {} },
    sendToBackend(payload: any) { void send(structuredClone(payload), 'alice') },
  } as unknown as SpindleFrontendContext)
  const open = async (name: string, prompt: string, retry = {}) => {
    emit('quick_gen:portrait:request', { version: 1, requester: 'story_continuity_engine', chatId, requestId: name, name, prompt, ...retry })
    await Bun.sleep(1)
    expect(results.at(-1).status).toBe('opened')
  }
  const button = (label: string) => [...document.querySelectorAll('article button')].find(node => node.textContent === label) as HTMLButtonElement
  const edit = (node: HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement, value: string) => {
    node.value = value
    node.dispatchEvent(new dom.window.Event(node.tagName === 'TEXTAREA' ? 'input' : 'change'))
  }
  const positive = () => document.querySelector('article textarea') as HTMLTextAreaElement
  const workflow = () => document.querySelectorAll<HTMLSelectElement>('article select')[1]!
  const switchChat = (id = 'other', card: string | null = cardId) => { chatId = id; cardId = card; emit('CHAT_SWITCHED', {}) }
  const cleanup = () => { teardown(); dom.window.close() }
  const announce = () => emit('image_browser:picker:availability', { version: 1, provider: 'image_browser', available: true })
  const pick = async (imageId?: string) => {
    button('Image Browser').click()
    const request = requests.at(-1)
    const result = { ...request, provider: 'image_browser' }
    emit('image_browser:picker:result', { ...result, status: 'opened' })
    expect((button('Generate image') ?? button('Generate Image')).disabled).toBe(true)
    emit('image_browser:picker:result', { ...result, status: imageId ? 'selected' : 'cancelled', imageId })
    await Bun.sleep(1)
    return request
  }
  await Bun.sleep(1)
  return { inserted, open, positive, workflow, button, edit, switchChat, cleanup, results, calls, cancelled, bar, events, progress,
    finish: () => finish(), fail: () => fail(), storage, selection, drawer, announce, pick, requests, cancellations, emit }
}

test('portrait review uses the selected workflow, isolates drawer state and cancels late images', async () => {
  const { open, positive, workflow, button, edit, switchChat, cleanup, results, calls, cancelled, bar, events, progress,
    finish, fail, storage, selection, drawer } = await harness()
  try {
    await open('Ada', 'Brown eyes')
    document.querySelector('article')!.click()
    expect(positive().value).toBe('Brown eyes')
    edit(positive(), '')
    expect(button('Generate image').disabled).toBe(true)
    button('Reset from SCE').click()
    expect(positive().value).toBe('Brown eyes')
    expect(document.querySelectorAll<HTMLTextAreaElement>('article textarea')[2]!.disabled).toBe(true)
    edit(positive(), 'Hazel eyes')
    edit(workflow(), 'portrait')
    const areas = document.querySelectorAll<HTMLTextAreaElement>('article textarea')
    expect(areas[2]!.disabled).toBe(false)
    edit(areas[1]!, 'Upper body')
    edit(areas[2]!, 'watermark')
    const steps = () => document.querySelector('article input[type=number]') as HTMLInputElement
    edit(steps(), '12')
    button('Generate image').click()
    await Bun.sleep(1)
    expect(calls[0]).toMatchObject({
      userId: 'alice', chat_id: 'chat', prompt: 'Upper body\nHazel eyes', negativePrompt: 'watermark',
      promptMode: 'custom', skipParse: true, output_media_type: 'image', bypassActiveLoraPreset: true,
      parameters: { workflow_id: 'portrait', comfyui_field_values: { custom: { '2:steps': 12 } } },
    })
    expect(calls[0].promptPresetId).toBeUndefined()
    expect(calls[0].source_image_id).toBeUndefined()
    expect(bar()?.hasAttribute('value')).toBe(false)
    progress({ step: 1, totalSteps: 12, chatId: 'other' })
    progress({ step: 2, totalSteps: 12, assetId: 'other' })
    expect(bar()?.hasAttribute('value')).toBe(false)
    progress({ nodeId: '2' })
    progress({ step: 4, totalSteps: 12 })
    expect(bar()?.value).toBe(4)
    expect(document.querySelector('article')?.textContent).toContain('Node 2 · Step 4/12')
    expect(drawer.querySelector('progress')).toBeNull()
    expect(document.querySelectorAll('article')).toHaveLength(1)
    document.querySelector('article')!.click()
    button('×').click()
    expect(document.activeElement).toBe(button('Continue generating'))
    progress({ step: 5, totalSteps: 12 })
    expect(bar()?.value).toBe(5)
    button('Continue generating').click()
    expect(button('×')).toBeDefined()
    expect(calls).toHaveLength(1)
    button('Cancel generation').click()
    expect(document.querySelector('article')?.textContent).toContain('Cancel portrait generation?')
    expect(cancelled).toHaveLength(0)
    // A completed image takes precedence over an unanswered confirmation.
    finish()
    await Bun.sleep(1)
    expect(results.at(-1)).toMatchObject({ requestId: 'Ada', status: 'selected', imageId: 'output', editedPrompt: 'Hazel eyes' })
    expect(document.querySelector('article')).toBeNull()
    expect(events.get('IMAGE_GEN_PROGRESS')?.size).toBe(0)
    expect(storage.get('selection.json')).toEqual(selection)
    expect(storage.has('last-job.json')).toBe(false)
    expect(JSON.stringify(storage.get('portrait-workflows.json'))).not.toContain('Hazel eyes')
    await open('Mira', 'Braids')
    expect(positive().value).toBe('Braids')
    expect(workflow().value).toBe('portrait')
    expect(steps().value).toBe('12')
    edit(document.querySelectorAll<HTMLTextAreaElement>('article textarea')[2]!, '')
    button('Generate image').click()
    await Bun.sleep(1)
    expect(events.get('IMAGE_GEN_PROGRESS')?.size).toBe(1)
    progress({ assetId: calls[0].clientJobId, step: 8, totalSteps: 12 })
    expect(bar()?.hasAttribute('value')).toBe(false)
    expect(calls[1].parameters.comfyui_field_values.negative_prompt).toBe('')
    button('Cancel generation').click()
    expect(cancelled).toHaveLength(0)
    button('Cancel generation').click()
    expect(document.querySelector('article')).toBeNull()
    expect(events.get('IMAGE_GEN_PROGRESS')?.size).toBe(0)
    expect(cancelled).toEqual([calls[1].clientJobId])
    finish()
    await Bun.sleep(1)
    expect(results.map(r => r.status)).toEqual(['opened', 'selected', 'opened', 'cancelled'])
    await open('Sam', 'Freckles')
    button('Generate image').click()
    await Bun.sleep(1)
    button('×').click()
    switchChat()
    expect(cancelled).toEqual([calls[1].clientJobId, calls[2].clientJobId])
    expect(document.querySelector('article')).toBeNull()
    expect(events.get('IMAGE_GEN_PROGRESS')?.size).toBe(0)
    finish()
    await Bun.sleep(1)
    expect(results.at(-1)).toMatchObject({ requestId: 'Sam', status: 'cancelled' })

    await open('Lee', 'Red hair')
    button('Generate image').click()
    await Bun.sleep(1)
    button('×').click()
    fail()
    await Bun.sleep(1)
    expect(events.get('IMAGE_GEN_PROGRESS')?.size).toBe(0)
    expect(bar()).toBeNull()
    expect(positive().value).toBe('Red hair')
    expect(button('Generate image').disabled).toBe(false)
    expect(document.querySelector('article')?.textContent).toContain('Generation failed')
    document.querySelector('article')!.click()
    expect(positive().value).toBe('Red hair')
    expect(results.at(-1)).toMatchObject({ requestId: 'Lee', status: 'opened' })
    button('×').click()
    expect(document.querySelector('article')).toBeNull()
    expect(results.at(-1)).toMatchObject({ requestId: 'Lee', status: 'cancelled' })
  } finally { cleanup() }
})

test('portrait prompts cannot pull chat macros into a reviewed description', () => {
  expect(() => portraitInput({ prompt: '{{lastMessage}}', composition: '' }, { connections: [], presets: [], activeId: null, activeConnectionId: null }, 'chat', 'job')).toThrow('plain text')
})

test('reference confirmation swaps drafts, overrides the workflow file and restores only on Regenerate', async () => {
  const { open, edit, workflow, button, positive, announce, pick, calls, finish, results, storage, selection, cleanup } = await harness(true)
  const file = () => document.querySelector<HTMLInputElement>('article details input[type=text]')!
  try {
    await open('Ada', 'Tracked details')
    expect(button('Image Browser')).toBeUndefined()
    edit(positive(), 'Edited details')
    edit(workflow(), 'ref')
    const section = document.querySelector('article .qg-reference')!
    expect(section.previousElementSibling?.textContent).toContain('Negative prompt')
    expect(section.nextElementSibling?.textContent).toContain('Workflow fields')
    expect(button('Image Browser').disabled).toBe(true)
    announce()
    expect(button('Image Browser').disabled).toBe(false)
    expect(positive().value).toBe(portraitReferencePrompt)
    edit(file(), '')
    await pick()
    expect(positive().value).toBe('Edited details')
    edit(file(), 'original.png')
    edit(document.querySelectorAll<HTMLTextAreaElement>('article textarea')[1]!, 'Upper body')
    await pick('first')
    expect(positive().value).toBe(portraitReferencePrompt)
    expect(file().disabled).toBe(true)
    expect(document.querySelector('article img')?.getAttribute('src')).toBe('/api/v1/images/first?size=sm')
    edit(positive(), 'Custom')
    button('Reset to default').click()
    expect(positive().value).toBe(portraitReferencePrompt)
    edit(positive(), 'Keep the same face')
    expect((await pick('second')).selectedImageId).toBe('first')
    await pick('missing')
    expect(document.querySelector('article')?.textContent).toContain('second.png')
    expect(positive().value).toBe('Keep the same face')
    edit(workflow(), 'default')
    expect(positive().value).toBe('Edited details')
    expect(button('Image Browser')).toBeUndefined()
    edit(workflow(), 'ref')
    expect(positive().value).toBe('Keep the same face')
    button('Generate image').click()
    await Bun.sleep(1)
    expect(calls[0]).toMatchObject({ prompt: 'Upper body\nKeep the same face', source_image_id: 'second', userId: 'alice' })
    expect(calls[0].parameters.comfyui_field_values.init_image).toBeUndefined()
    expect(JSON.stringify(calls[0])).not.toContain('details')
    finish()
    await Bun.sleep(1)
    const { editedPrompt, reference } = results.at(-1)
    expect(editedPrompt).toBe('Edited details')
    expect(reference).toEqual({ imageId: 'second', prompt: 'Keep the same face', connectionId: 'conn', workflowId: 'ref' })
    expect(storage.get('selection.json')).toEqual(selection)
    expect(JSON.stringify(storage.get('portrait-workflows.json'))).not.toMatch(/second|Keep the same face|Edited details/)
    await open('Retry', 'Tracked details', { editedPrompt, reference })
    expect(positive().value).toBe(reference.prompt)
    expect(document.querySelector('article')?.textContent).toContain('second.png')
    button('Clear').click()
    expect(file().disabled).toBe(false)
    expect(positive().value).toBe(reference.prompt)
    button('Generate image').click()
    await Bun.sleep(1)
    expect(calls[1].source_image_id).toBeUndefined()
    expect(calls[1].parameters.comfyui_field_values.init_image).toBe('original.png')
    finish()
    await Bun.sleep(1)
    expect(results.at(-1).reference.prompt).toBe(reference.prompt)
    expect(results.at(-1).reference.imageId).toBeUndefined()
    await open('Mira', '')
    expect(positive().value).toBe(portraitReferencePrompt)
    edit(file(), '')
    expect(positive().value).toBe('')
    expect(button('Generate image').disabled).toBe(true)
    announce()
    await pick('third')
    expect(positive().value).toBe(portraitReferencePrompt)
    expect(button('Generate image').disabled).toBe(false)
  } finally { cleanup() }
})

test('deleted references block regeneration and chat changes cancel the picker', async () => {
  const h = await harness(true)
  try {
    await h.open('Retry', 'Profile', { reference: { imageId: 'missing', prompt: 'Use face', connectionId: 'conn', workflowId: 'ref' } })
    expect(h.positive().value).toBe('Use face')
    expect(h.button('Generate image').disabled).toBe(true)
    h.announce()
    h.button('Image Browser').click()
    const request = h.requests.at(-1)
    h.switchChat()
    expect(h.cancellations.at(-1).requestId).toBe(request.requestId)
    h.emit('image_browser:picker:result', { ...request, provider: 'image_browser', status: 'selected', imageId: 'late' })
    expect(h.results.at(-1).status).toBe('cancelled')
    expect(h.calls).toHaveLength(0)
  } finally { h.cleanup() }
})

test('missing QuickGen Images permission leaves text generation available', async () => {
  const h = await harness()
  try {
    await h.open('Ada', 'Freckles')
    h.edit(h.workflow(), 'ref')
    h.announce()
    expect(h.button('Image Browser').disabled).toBe(true)
    expect(h.button('Generate image').disabled).toBe(false)
  } finally { h.cleanup() }
})

test('drawer and portrait galleries select the intended LoadImage and keep separate choices', async () => {
  const h = await harness()
  const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click()
  const menu = (root: string) => document.querySelector<HTMLSelectElement>(root + ' .qg-load-image select')!
  try {
    h.edit(h.drawer.querySelectorAll('select')[1]!, 'files')
    click('main .qg-preview-button')
    await Bun.sleep(5)
    expect(document.querySelectorAll('.qg-gallery-grid img')).toHaveLength(12)
    click('.qg-gallery-pages button:last-child')
    expect(document.querySelectorAll('.qg-gallery-grid button')).toHaveLength(2)
    click('.qg-gallery-grid button:last-child')
    click('.qg-gallery-actions button:last-child')
    await Bun.sleep(1)
    expect(menu('main').value).toBe('sample-13.png')
    expect(h.storage.get('selection.json').step.fields['7:image']).toBe('sample-13.png')
    click('main .qg-preview-button')
    expect(document.querySelector<HTMLButtonElement>('.qg-gallery-grid [aria-pressed=true]')!.value).toBe('sample-13.png')
    click('.qg-gallery-grid button:first-child')
    click('.qg-gallery-actions button:first-of-type')
    expect(menu('main').value).toBe('sample-13.png')

    await h.open('Ada', 'Profile')
    h.edit(h.workflow(), 'files')
    expect(h.positive().value).toBe('Profile')
    expect(h.button('Image Browser')).toBeUndefined()
    click('.qg-portrait .qg-preview-button')
    const search = document.querySelector<HTMLInputElement>('.qg-gallery input')!
    search.value = 'SAMPLE-6'
    search.dispatchEvent(new document.defaultView!.Event('input'))
    expect(document.querySelectorAll('.qg-gallery-grid button')).toHaveLength(1)
    click('.qg-gallery-grid button')
    click('.qg-gallery-actions button:last-child')
    expect(menu('.qg-portrait').value).toBe('sample-6.png')
    expect(h.positive().value).toBe(portraitReferencePrompt)
    h.edit(h.positive(), 'Keep freckles')
    h.edit(menu('.qg-portrait'), 'sample-7.png')
    expect(h.positive().value).toBe('Keep freckles')
    h.edit(h.workflow(), 'default')
    expect(h.positive().value).toBe('Profile')
    h.edit(h.workflow(), 'files')
    h.button('Generate image').click()
    await Bun.sleep(1)
    expect(h.calls[0].prompt).toEndWith('Keep freckles')
    expect(h.calls[0].source_image_id).toBeUndefined()
    expect(h.calls[0].parameters.comfyui_field_values.custom).toMatchObject({ '7:image': 'sample-7.png' })
    h.finish()
    await Bun.sleep(1)
    const { editedPrompt, reference } = h.results.at(-1)
    await h.open('Retry', 'Profile', { editedPrompt, reference })
    expect(h.positive().value).toBe('Keep freckles')
    expect(menu('.qg-portrait').value).toBe('sample-7.png')
    expect(menu('main').value).toBe('sample-13.png')
    click('.qg-portrait .qg-preview-button')
    h.switchChat()
    expect(document.querySelector('article')).toBeNull()
  } finally { h.cleanup() }
})

test('Scene uses the selected Main Preset once, reviews a literal prompt and inserts only on demand', async () => {
  const h = await harness(true)
  const prefix = 'quick_gen:scene:'
  const envelope = { version: 1, requester: 'story_continuity_engine', chatId: 'chat', requestId: 'scene' }
  const actions: any[] = []
  const filename = 'a'.repeat(64) + ' (1).png'
  h.events.set(prefix + 'action', new Set([m => {
    actions.push(m)
    const data = m.action === 'assignment' ? { image: filename, name: 'Ada', origin: m.origin }
      : { prompt: 'Draft', negativePrompt: 'text' }
    h.emit(prefix + 'response', { ...envelope, actionId: m.actionId, data })
  }]))
  try {
    const text = 'Ada waved.\n\n  ' + 'The lights dimmed. '.repeat(10)
    h.emit(prefix + 'request', { ...envelope, source: { label: 'Turn 7', swipeId: 1, swipeCount: 4, text, tracked: true, visual: 'Blue coat', characters: [{ id: 'a', name: 'Ada' }] } })
    await Bun.sleep(5)
    document.querySelector('article')!.click()
    const summary = document.querySelector('article .qg-reply-snippet')!.closest('summary')!
    expect(summary.firstChild!.textContent).toBe('Selected reply')
    expect(summary.querySelector('.qg-reply-swipe')!.textContent).toBe('Swipe 2 of 4')
    expect(summary.querySelector('.qg-reply-snippet')!.textContent).toMatch(/^Ada waved\. The lights dimmed\..*…$/)
    expect(summary.closest('details')!.open).toBe(false)
    expect(document.querySelector('article')!.textContent).not.toContain('Turn 7')
    expect(document.querySelector('.qg-context-hint')!.textContent).toBe('Includes this reply and up to 2 preceding messages.')
    summary.click()
    expect(summary.closest('details')!.open).toBe(true)
    expect(summary.nextElementSibling!.textContent).toBe(text)
    h.edit(h.workflow(), 'ref')
    await Bun.sleep(5)
    const group = h.button('Saved Portraits').closest('.qg-image-field')!
    expect(group.querySelector('input')!.value).toBe('LivingCast/portraits/' + filename)
    expect(group.querySelector('img')!.alt).toBe('Ada · Living Cast portrait')
    expect(h.button('Restore Living Cast portrait')).toBeUndefined()
    expect(h.button('Clear portrait').closest('details')?.open).toBe(true)
    const editor = document.querySelector<HTMLTextAreaElement>('article textarea[aria-label="Positive prompt"]')!
    editor.closest('details')!.open = false
    h.button('Generate Prompt').click()
    await Bun.sleep(5)
    expect(editor.closest('details')!.open).toBe(true)
    expect(actions.find(a => a.action === 'prompt').input).toMatchObject({ mode: 'parsed_custom', instructions: 'Use cinematic style', hasReference: true, characterIds: ['a'], limit: 3 })
    const prompt = document.querySelectorAll<HTMLTextAreaElement>('article textarea')[1]!
    expect(prompt.value).toBe('Draft')
    h.edit(prompt, 'Reviewed')
    h.button('Generate Image').click()
    await Bun.sleep(5)
    expect(actions.at(-1).action).toBe('check')
    expect(h.calls[0]).toMatchObject({ prompt: 'Reviewed', skipParse: true, promptMode: 'custom', parameters: { comfyui_field_values: { init_image: 'LivingCast/portraits/' + filename } } })
    expect(h.calls[0].source_image_id).toBeUndefined()
    expect(h.calls[0].promptPresetId).toBeUndefined()
    h.finish()
    await Bun.sleep(5)
    expect(h.inserted).toHaveLength(0)
    document.querySelector('article')!.click()
    expect(document.querySelector('article .qg-scene-preview img')!.getAttribute('src')).toBe('/api/v1/images/output')
    h.button('Insert into chat').click()
    await Bun.sleep(5)
    expect(h.inserted).toHaveLength(1)
    expect(h.storage.get('selection.json')).toEqual(h.selection)
    expect(h.storage.has('portrait-workflows.json')).toBe(false)
    h.button('Regenerate').click()
    await Bun.sleep(5)
    expect(h.calls[1].prompt).toBe('Reviewed')
    h.switchChat()
    await Bun.sleep(2)
    expect(h.cancelled).toEqual([h.calls[1].clientJobId])
    h.finish()
  } finally { h.cleanup() }
})

test('Saved Portraits gallery handles a path missing from the dropdown without changing future subjects', async () => {
  const h = await harness()
  const path = 'LivingCast/portraits/' + 'a'.repeat(64) + ' (1).png'
  try {
    await h.open('Ada', 'Blue coat')
    h.edit(h.workflow(), 'files')
    expect(h.button('Saved Portraits').closest('.qg-image-field')!.querySelector('.qg-preview-button')).not.toBeNull()
    expect(h.button('Saved Portraits').closest('details')!.querySelector('summary')!.textContent).toContain('Workflow fields')
    h.button('Saved Portraits').click()
    await Bun.sleep(5)
    document.querySelector<HTMLButtonElement>('.qg-gallery-grid button')!.click()
    h.button('Use image').click()
    expect(h.positive().value).toBe(portraitReferencePrompt)
    h.button('Generate image').click()
    await Bun.sleep(5)
    expect(h.calls[0].parameters.comfyui_field_values.custom['7:image']).toBe(path)
    h.finish()
    await Bun.sleep(5)
    expect(h.results.at(-1).reference.files['7:image']).toBe(path)
    expect(JSON.stringify(h.storage.get('portrait-workflows.json'))).not.toContain(path)
    await h.open('Fenn', 'Different subject')
    expect(h.positive().value).toBe('Different subject')
  } finally { h.cleanup() }
})

test('each Load Image field owns its portrait picker, thumbnail and clear action', async () => {
  const h = await harness(true)
  const groups = () => [...document.querySelectorAll<HTMLElement>('article details .qg-image-field')]
  const saved = (index: number) => groups()[index].querySelector<HTMLButtonElement>('.qg-files button[aria-haspopup="dialog"]')!
  const choose = async (index: number, confirm = true) => {
    saved(index).click()
    await Bun.sleep(5)
    document.querySelector<HTMLButtonElement>('.qg-gallery-grid button')!.click()
    document.querySelectorAll<HTMLButtonElement>('.qg-gallery-actions button')[confirm ? 1 : 0].click()
    await Bun.sleep(1)
  }
  const path = 'LivingCast/portraits/' + 'a'.repeat(64) + ' (1).png'
  try {
    await h.open('Ada', 'Blue coat')
    h.edit(h.workflow(), 'multi')
    expect(groups()).toHaveLength(2)
    expect(document.querySelector('article')!.textContent).not.toContain('Target field')
    expect(saved(0).getAttribute('aria-label')).toContain('Pose (5)')
    expect(saved(1).getAttribute('aria-label')).toContain('Face (6)')
    expect(h.button('Image Browser').closest('details')).toBeNull()
    h.announce()
    await h.pick('pose-override')
    await choose(1)
    expect(groups()[0].querySelector('select')!.disabled).toBe(true)
    expect(groups()[0].querySelector('img')).toBeNull()
    expect(groups()[1].querySelector('input')!.value).toBe(path)
    expect(groups()[1].querySelector('img')!.alt).toBe('Selected portrait')
    await choose(0, false)
    expect(groups()[0].querySelector('select')!.disabled).toBe(true)
    await choose(0)
    expect(groups()[0].querySelector('select')!.disabled).toBe(false)
    expect(groups()[0].querySelector('select')!.value).toBe(path)
    expect(groups()[1].querySelector('input')!.value).toBe(path)
    h.button('Clear portrait').click()
    expect(groups()[0].querySelector('select')!.value).toBe('pose.png')
    expect(groups()[1].querySelector('input')!.value).toBe(path)
    h.button('Generate image').click()
    await Bun.sleep(5)
    expect(h.calls[0].source_image_id).toBeUndefined()
    expect(h.calls[0].parameters.comfyui_field_values).toMatchObject({ init_image: 'pose.png', custom: { '6:image': path } })
    h.finish()
  } finally { h.cleanup() }
})

test('Scene keeps collapsible sections and edits in the dialog, sharing selections and context count between chats with the same card', async () => {
  const h = await harness()
  const open = async (chatId: string, cardId: string | null, tracked = true) => {
    h.switchChat(chatId, cardId)
    h.emit('quick_gen:scene:request', {
      version: 1, requester: 'story_continuity_engine', chatId, requestId: 'scene-' + chatId,
      source: { label: 'Turn 4', swipeId: 0, swipeCount: 1, availableContext: 4, text: 'A quiet evening.', tracked, visual: 'Night', characters: [] },
    })
    await Bun.sleep(5)
  }
  const select = (n: number) => document.querySelectorAll<HTMLSelectElement>('article select')[n]
  const choices = () => [select(0).value, select(1).value, select(2).value]
  const section = (title: string) => [...document.querySelectorAll<HTMLDetailsElement>('article details')]
    .find(group => group.querySelector('summary')?.firstChild?.textContent === title)
  const toggle = (title: string) => section(title)!.querySelector('summary')!.click()
  const input = (title: string) => section(title)!.querySelector('textarea')!
  const turn = 'Selected reply'
  const hint = () => document.querySelector('.qg-context-hint')!.textContent
  const extra = 'Additional instructions'
  const positive = 'Positive prompt'
  const negative = 'Negative prompt'
  try {
    await open('one', 'ada')
    expect(select(3).closest('label')?.className).toBe('qg-scene-context')
    expect(select(3).value).toBe('3')
    expect(document.querySelector('.qg-reply-swipe')).toBeNull()
    expect(document.querySelector('.qg-reply-snippet')!.textContent).toBe('A quiet evening.')
    expect(select(3).closest('label')!.firstElementChild!.textContent).toBe('Context messages')
    expect(hint()).toBe('Includes this reply and the 2 preceding messages.')
    h.edit(select(3), '1')
    expect(hint()).toBe('Includes only this reply.')
    h.edit(select(3), '2')
    expect(hint()).toBe('Includes this reply and the preceding message.')
    h.edit(select(3), '10')
    expect(hint()).toBe('Only 4 messages are available, including this reply.')
    expect(choices()).toEqual(['conn', 'default', 'main'])
    expect(section(negative)).toBeUndefined()
    expect(section(turn)!.open).toBe(false)
    expect(section(extra)!.open).toBe(false)
    expect(section(positive)!.open).toBe(true)
    toggle(turn)
    toggle(extra)
    h.edit(input(extra), 'Low camera')
    h.edit(input(positive), 'Only this scene')
    toggle(positive)
    h.edit(select(0), 'studio')
    h.edit(select(1), 'portrait')
    h.edit(select(2), 'sketch')
    expect(section(negative)!.open).toBe(false)
    toggle(negative)
    h.edit(input(negative), 'No motion')
    h.edit(select(1), 'default')
    expect(section(negative)).toBeUndefined()
    h.edit(select(1), 'portrait')
    expect(section(turn)!.open).toBe(true)
    expect(section(turn)!.textContent).toContain('A quiet evening.')
    expect(section(extra)!.open).toBe(true)
    expect(input(extra).value).toBe('Low camera')
    expect(section(positive)!.open).toBe(false)
    expect(input(positive).value).toBe('Only this scene')
    expect(section(negative)!.open).toBe(true)
    expect(input(negative).value).toBe('No motion')
    h.button('Cancel').click()
    await open('two', 'ada')
    expect(choices()).toEqual(['studio', 'portrait', 'sketch'])
    expect(input(positive).value).toBe('')
    expect(input(extra).value).toBe('')
    expect(input(negative).value).toBe('blur')
    expect(select(3).value).toBe('10')
    expect(hint()).toBe('Only 4 messages are available, including this reply.')
    expect(h.storage.get('scene-card-ada.json')).toEqual({ connectionId: 'studio', workflowId: 'portrait', presetId: 'sketch', contextMessages: 10 })
    await open('untracked', 'ada', false)
    expect(document.querySelector('.qg-scene-context')).toBeNull()
    expect(document.querySelector('.qg-context-hint')).toBeNull()
    h.edit(select(2), 'main')
    h.edit(select(2), 'sketch')
    await open('three', 'bob')
    expect(select(3).value).toBe('3')
    expect(choices()).toEqual(['conn', 'default', 'main'])
    h.edit(select(2), '')
    expect(section(extra)).toBeUndefined()
    await open('four', 'bob')
    expect(choices()).toEqual(['conn', 'default', ''])
    await open('five', null)
    h.edit(select(1), 'portrait')
    await open('six', null)
    expect(choices()).toEqual(['conn', 'default', 'main'])
    await open('seven', 'ada')
    expect(select(3).value).toBe('10')
    h.edit(select(3), '6')
    h.button('Cancel').click()
    await open('eight', 'ada')
    expect(select(3).value).toBe('6')
    expect(choices()).toEqual(['studio', 'portrait', 'sketch'])
    expect(h.storage.get('selection.json')).toEqual(h.selection)
    expect(h.storage.size).toBe(3)
  } finally { h.cleanup() }
})

test('Scene groups independent references, preserving image choices when character assignments change', async () => {
  const h = await harness(true)
  const envelope = { version: 1, requester: 'story_continuity_engine', chatId: 'chat', requestId: 'multi' }
  const prompts: any[] = []
  h.events.set('quick_gen:scene:action', new Set([m => {
    if (m.action === 'prompt') prompts.push(m.input)
    const data = m.action === 'prompt' ? { prompt: 'Two people', negativePrompt: '' } : null
    h.emit('quick_gen:scene:response', { ...envelope, actionId: m.actionId, data })
  }]))
  const slots = () => [...document.querySelectorAll<HTMLElement>('article .qg-scene-slot')]
  const subject = (i: number) => slots()[i].querySelector<HTMLSelectElement>('.qg-slot-heading select')!
  const fields = () => [...document.querySelectorAll('article details')].find(d => d.querySelector('summary')?.textContent?.startsWith('Workflow fields'))
  try {
    h.emit('quick_gen:scene:request', { ...envelope, source: {
      label: 'Turn 2', swipeId: 0, text: 'Ada and Bea', tracked: true, visual: 'Two people', characters: [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bea' }],
    } })
    await Bun.sleep(5)
    expect(slots()).toHaveLength(0)
    h.edit(h.workflow(), 'browser-only')
    expect(slots()).toHaveLength(1)
    expect(slots()[0].textContent).toContain('Image Browser')
    expect(slots()[0].textContent).not.toContain('Saved Portraits')
    expect(fields()).toBeUndefined()
    h.edit(h.workflow(), 'files')
    expect(slots()).toHaveLength(1)
    expect(slots()[0].textContent).toContain('Saved Portraits')
    expect(slots()[0].textContent).not.toContain('Image Browser')
    h.edit(h.workflow(), 'multi')
    h.announce()
    expect(slots()).toHaveLength(2)
    expect(fields()!.querySelector('summary')!.textContent).toBe('Workflow fields · 1')
    expect(fields()!.querySelector('.qg-image-field')).toBeNull()
    expect(slots()[0].textContent).toContain('Pose (5)')
    expect(slots()[0].textContent).toContain('Image Browser')
    expect(slots()[1].textContent).toContain('Face (6)')
    expect(slots()[1].textContent).not.toContain('Image Browser')
    expect(h.button('Refresh ComfyUI images').closest('.qg-scene-references')).toBeTruthy()
    expect(subject(0).value).toBe('a')
    expect(subject(1).value).toBe('')
    await h.pick('photo')
    h.edit(subject(0), 'b')
    h.edit(subject(1), 'a')
    expect(slots()[0].querySelector('img')?.getAttribute('src')).toContain('/photo')
    expect(slots()[0].querySelector<HTMLElement>('.qg-load-image')?.hidden).toBe(true)
    slots()[1].querySelector<HTMLButtonElement>('.qg-files button[aria-haspopup]')!.click()
    await Bun.sleep(5)
    document.querySelector<HTMLButtonElement>('.qg-gallery-grid button')!.click()
    h.button('Use image').click()
    await Bun.sleep(5)
    expect(slots()[1].querySelector('img')?.alt).toBe('Selected portrait')
    expect(subject(0).value).toBe('b')
    expect(subject(1).value).toBe('a')
    h.edit(document.querySelector<HTMLSelectElement>('.qg-scene-context select')!, '8')
    h.edit(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Additional instructions"]')!, 'At dusk')
    h.button('Generate Prompt').click()
    await Bun.sleep(5)
    expect(prompts[0]).toMatchObject({ limit: 8, hasReference: true, guideReference: false })
    expect(prompts[0].extra).toContain('Reference 1 is for Bea')
    expect(prompts[0].extra).toContain('Reference 2 is for Ada')
    expect(prompts[0].extra).toContain('At dusk')
    document.querySelector<HTMLInputElement>('.qg-scene-references > .qg-check input')!.click()
    h.button('Generate Prompt').click()
    await Bun.sleep(5)
    expect(prompts[1].extra).toBe('At dusk')
    h.button('Generate Image').click()
    await Bun.sleep(5)
    expect(h.calls[0].source_image_id).toBe('photo')
    const patch = h.calls[0].parameters.comfyui_field_values
    expect(patch.init_image).toBeUndefined()
    expect(patch.custom['6:image']).toBe('LivingCast/portraits/' + 'a'.repeat(64) + ' (1).png')
    h.finish()
    await Bun.sleep(5)
    h.button('Clear').click()
    expect(slots()[0].querySelector<HTMLElement>('.qg-load-image')?.hidden).toBe(false)
    expect(slots()[1].querySelector('img')?.alt).toBe('Selected portrait')
  } finally { h.cleanup() }
})

test('Scene applies Living Cast per input, preserves overrides and restores the selected character on demand', async () => {
  const ada = 'a'.repeat(64) + '.png', bea = 'b'.repeat(64) + '.jpg'
  const folder = 'LivingCast/portraits/'
  const h = await harness(true, [ada, bea])
  const prefix = 'quick_gen:scene:'
  const envelope = { version: 1, requester: 'story_continuity_engine', chatId: 'chat', requestId: 'assigned' }
  const characters = [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bea' }, { id: 'c', name: 'Cam' }]
  const slots = () => [...document.querySelectorAll<HTMLElement>('article .qg-scene-slot')]
  const field = (i: number) => slots()[i].querySelector<HTMLInputElement | HTMLSelectElement>('.qg-load-image input, .qg-load-image select')!
  const subject = (i: number) => slots()[i].querySelector<HTMLSelectElement>('.qg-slot-heading select')!
  const button = (i: number, label: string) => [...slots()[i].querySelectorAll('button')].find(b => b.textContent === label)
  const settle = () => Bun.sleep(5)
  const choose = async (i: number, id: string) => { h.edit(subject(i), id); await settle() }
  const restore = async (i: number) => { button(i, 'Restore Living Cast portrait')!.click(); await settle() }
  h.events.set(prefix + 'action', new Set([m => {
    const person = characters.find(c => c.id === m.characterId)
    const data = person && person.id !== 'c' ? { name: person.name, origin: m.origin, image: person.id === 'a' ? ada : bea } : null
    h.emit(prefix + 'response', { ...envelope, actionId: m.actionId, data })
  }]))
  try {
    h.storage.set('scene-card-card-ada.json', { connectionId: 'conn', workflowId: 'multi', presetId: 'main' })
    h.emit(prefix + 'request', { ...envelope, source: { label: 'Turn 3', swipeId: 0, text: 'At dusk', tracked: true, visual: '', characters } })
    await settle()
    expect(field(0).value).toBe(folder + ada)
    expect(field(1).value).toBe('face.png')
    await choose(1, 'b')
    expect(field(1).value).toBe(folder + bea)
    await choose(0, 'b')
    expect(field(0).value).toBe(folder + bea)
    await choose(0, 'c')
    expect(field(0).value).toBe('pose.png')
    expect(button(0, 'Restore Living Cast portrait')).toBeUndefined()
    await choose(0, 'a')
    await choose(0, '')
    expect(field(0).value).toBe('pose.png')
    await choose(0, 'a')
    button(0, 'Clear portrait')!.click()
    await settle()
    expect(field(0).value).toBe('pose.png')
    await choose(1, 'a')
    expect(field(0).value).toBe('pose.png')
    await restore(0)
    expect(field(0).value).toBe(folder + ada)
    h.edit(field(0), 'other.png')
    await choose(0, 'b')
    expect(field(0).value).toBe('other.png')
    await restore(0)
    expect(field(0).value).toBe(folder + bea)
    button(1, 'Saved Portraits')!.click()
    await settle()
    document.querySelectorAll<HTMLButtonElement>('.qg-gallery-grid button')[1].click()
    h.button('Use image').click()
    await settle()
    expect(field(1).value).toBe(folder + bea)
    await choose(1, 'c')
    await choose(1, 'a')
    expect(field(1).value).toBe(folder + bea)
    h.announce()
    await h.pick('manual-photo')
    await choose(0, 'a')
    expect(slots()[0].querySelector('img')?.getAttribute('src')).toContain('manual-photo')
    await restore(1)
    expect(field(1).value).toBe(folder + ada)
    expect(slots()[0].querySelector('img')?.getAttribute('src')).toContain('manual-photo')
    await restore(0)
    expect(slots()[0].querySelector('img')?.alt).toBe('Ada · Living Cast portrait')
    await choose(1, 'b')
    h.edit(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Positive prompt"]')!, 'At dusk')
    h.button('Generate Image').click()
    await settle()
    expect(h.calls[0].source_image_id).toBeUndefined()
    expect(h.calls[0].parameters.comfyui_field_values).toMatchObject({ init_image: folder + ada, custom: { '6:image': folder + bea } })
    expect(JSON.stringify([...h.storage.values()])).not.toContain(folder)
    h.finish()
    await settle()
  } finally { h.cleanup() }
})

test('Scene ignores late, wrong-server and unavailable Living Cast portraits', async () => {
  const ada = 'a'.repeat(64) + '.png', bea = 'b'.repeat(64) + '.png'
  const h = await harness(true, [ada, bea])
  const prefix = 'quick_gen:scene:'
  const envelope = { version: 1, requester: 'story_continuity_engine', chatId: 'chat', requestId: 'delayed' }
  const characters = ['Ada', 'Bea', 'Other server', 'Deleted'].map(name => ({ name, id: name }))
  const field = () => document.querySelector<HTMLInputElement>('article .qg-load-image input')!
  const subject = () => document.querySelector<HTMLSelectElement>('article .qg-slot-heading select')!
  const waiting: (() => void)[] = []
  h.events.set(prefix + 'action', new Set([m => {
    const data = { name: m.characterId, origin: m.characterId === 'Other server' ? 'http://localhost:8189' : m.origin,
      image: m.characterId === 'Deleted' ? 'c'.repeat(64) + '.png' : m.characterId === 'Ada' ? ada : bea }
    const reply = () => h.emit(prefix + 'response', { ...envelope, actionId: m.actionId, data })
    if (m.characterId === 'Ada') waiting.push(reply)
    else reply()
  }]))
  try {
    h.emit(prefix + 'request', { ...envelope, source: { label: 'Turn 3', swipeId: 0, text: 'At dusk', tracked: true, visual: '', characters } })
    await Bun.sleep(5)
    h.edit(h.workflow(), 'ref')
    h.edit(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Positive prompt"]')!, 'At dusk')
    expect(h.button('Generate Image').disabled).toBe(true)
    expect(h.button('Generate Prompt').disabled).toBe(true)
    h.edit(subject(), 'Bea')
    await Bun.sleep(5)
    expect(h.button('Generate Image').disabled).toBe(false)
    expect(field().value).toBe('LivingCast/portraits/' + bea)
    waiting.shift()!()
    await Bun.sleep(5)
    expect(field().value).toBe('LivingCast/portraits/' + bea)
    h.edit(subject(), 'Other server')
    await Bun.sleep(5)
    expect(field().value).toBe('original.png')
    expect(h.button('Restore Living Cast portrait')).toBeUndefined()
    h.edit(subject(), 'Deleted')
    await Bun.sleep(5)
    expect(field().value).toBe('original.png')
    expect(document.querySelector('.qg-scene-slot')!.textContent).toContain('Living Cast portrait unavailable')
    expect(h.button('Saved Portraits').disabled).toBe(false)
    expect(h.button('Generate Prompt').disabled).toBe(false)
    h.edit(h.workflow(), 'default')
    h.edit(h.workflow(), 'ref')
    expect(h.button('Generate Prompt').disabled).toBe(true)
    h.edit(field(), 'my-choice.png')
    waiting.shift()!()
    await Bun.sleep(5)
    expect(field().value).toBe('my-choice.png')
    expect(h.button('Generate Prompt').disabled).toBe(false)
    expect(h.button('Restore Living Cast portrait')).toBeTruthy()
    h.edit(h.workflow(), 'default')
    h.edit(h.workflow(), 'ref')
    h.button('Cancel').click()
    waiting.shift()!()
    await Bun.sleep(5)
    expect(document.querySelector('.qg-scene-slot')).toBeNull()
    expect(h.calls).toHaveLength(0)
  } finally { h.cleanup() }
})

test('Scene resolves loopback aliases and remembers custom Living Cast URLs across cards and connections', async () => {
  const auto = 'a'.repeat(64) + '.png', custom = 'b'.repeat(64) + '.png'
  const folder = 'LivingCast/portraits/'
  const h = await harness(true, [auto, custom])
  const prefix = 'quick_gen:scene:'
  const local = 'http://localhost:8188', ip = 'http://127.0.0.1:8188', remote = 'http://192.168.1.12:8189'
  const assignments = new Map([[ip, auto], [remote, custom]])
  const origins: string[] = []
  const settle = () => Bun.sleep(6)
  const control = () => document.querySelector<HTMLElement>('article .qg-living-cast')
  const toggle = () => control()!.querySelector<HTMLInputElement>('input[type=checkbox]')!
  const address = () => control()!.querySelector<HTMLInputElement>('input[type=url]')!
  const file = () => document.querySelector<HTMLInputElement>('article .qg-load-image input')!
  const connection = () => document.querySelector<HTMLSelectElement>('article select')!
  const open = async (chatId: string) => {
    h.switchChat(chatId, 'card-' + chatId)
    h.emit(prefix + 'request', { version: 1, requester: 'story_continuity_engine', chatId, requestId: chatId,
      source: { label: 'Turn 2', swipeId: 0, text: 'Ada', tracked: true, visual: '', characters: [{ id: 'a', name: 'Ada' }] } })
    await settle()
  }
  h.events.set(prefix + 'action', new Set([m => {
    origins.push(m.origin)
    const image = assignments.get(m.origin)
    const data = image ? { image, name: 'Ada', origin: m.origin } : null
    h.emit(prefix + 'response', { ...m, requester: 'story_continuity_engine', data })
  }]))
  try {
    await open('first')
    expect(control()).toBeNull()
    h.edit(h.workflow(), 'browser-only')
    expect(control()).toBeNull()
    h.edit(h.workflow(), 'ref')
    await settle()
    expect(toggle().checked).toBe(false)
    expect(address().parentElement!.hidden).toBe(true)
    expect(origins).toEqual([local, ip])
    expect(file().value).toBe(folder + auto)
    toggle().click()
    await settle()
    expect(address().parentElement!.hidden).toBe(false)
    expect(address().value).toBe(local)
    expect(file().value).toBe('original.png')
    h.edit(address(), 'http://localhost:8188/bad')
    expect(address().getAttribute('aria-invalid')).toBe('true')
    origins.length = 0
    h.edit(address(), remote + '/')
    await settle()
    expect(origins).toEqual([remote])
    expect(file().value).toBe(folder + custom)
    expect(address().value).toBe(remote)
    assignments.set(remote, auto)
    h.button('Refresh portraits').click()
    await settle()
    expect(file().value).toBe(folder + auto)
    h.edit(file(), 'manual.png')
    assignments.set(remote, custom)
    h.button('Refresh portraits').click()
    await settle()
    expect(file().value).toBe('manual.png')
    h.announce()
    await h.pick('photo')
    h.button('Refresh portraits').click()
    await settle()
    expect(document.querySelector('article .qg-reference-row img')?.getAttribute('src')).toContain('/photo')
    h.button('Restore Living Cast portrait').click()
    await settle()
    expect(file().value).toBe(folder + custom)
    h.edit(connection(), 'studio')
    h.edit(h.workflow(), 'ref')
    await settle()
    expect(toggle().checked).toBe(false)
    expect(file().value).toBe(folder + auto)
    h.button('Cancel').click()
    await open('second')
    h.edit(h.workflow(), 'ref')
    await settle()
    expect(toggle().checked).toBe(true)
    expect(address().value).toBe(remote)
    expect(file().value).toBe(folder + custom)
    toggle().click()
    await settle()
    expect(file().value).toBe(folder + auto)
    h.button('Cancel').click()
    assignments.set(local, custom)
    origins.length = 0
    await open('third')
    h.edit(h.workflow(), 'ref')
    await settle()
    expect(origins).toEqual([local])
    expect(toggle().checked).toBe(false)
    expect(file().value).toBe(folder + custom)
    toggle().click()
    expect(address().value).toBe(remote)
    expect(h.drawer.querySelector('.qg-living-cast')).toBeNull()
  } finally { h.cleanup() }
})

async function sceneGeneration() {
  const h = await harness()
  const prefix = 'quick_gen:scene:'
  const envelope = { version: 1, requester: 'story_continuity_engine', chatId: 'chat', requestId: 'scene' }
  const statuses: string[] = []
  const prompts: string[] = []
  const respond = (actionId: string, data: object) => h.emit(prefix + 'response', { ...envelope, actionId, data })
  h.events.set(prefix + 'result', new Set([m => statuses.push(m.status)]))
  h.events.set(prefix + 'action', new Set([m => {
    if (m.action === 'check') respond(m.actionId, {})
    if (m.action === 'prompt') prompts.push(m.actionId)
  }]))
  h.emit(prefix + 'request', { ...envelope, source: { swipeId: 0, text: 'Ada waved.', tracked: true, visual: '', characters: [] } })
  await Bun.sleep(5)
  const editor = document.querySelector<HTMLTextAreaElement>('article textarea[aria-label="Positive prompt"]')!
  h.edit(editor, 'Reviewed')
  return { ...h, editor, statuses, prompts, respond }
}

test('Scene updates the warning and lets the user generate with live macros in both prompts', async () => {
  const h = await sceneGeneration()
  try {
    const warning = document.querySelector<HTMLElement>('.qg-scene-macro-warning')!
    expect(warning.hidden).toBe(true)
    h.edit(h.workflow(), 'portrait')
    h.button('Generate Prompt').click()
    h.respond(h.prompts[0]!, { prompt: '{{user}} watches Ada.', negativePrompt: '<bot>, blur' })
    await Bun.sleep(5)

    const negative = document.querySelector<HTMLTextAreaElement>('article textarea[aria-label="Negative prompt"]')!
    expect(h.editor.value).toBe('{{user}} watches Ada.')
    expect(negative.value).toBe('<bot>, blur')
    expect(warning.hidden).toBe(false)
    expect(warning.textContent).toContain('Positive prompt and Negative prompt')
    expect(h.button('Generate Image').disabled).toBe(false)

    h.edit(h.editor, 'A traveler watches Ada.')
    expect(warning.textContent).toContain('Negative prompt')
    expect(warning.textContent).not.toContain('Positive prompt')
    h.edit(negative, 'blur')
    expect(warning.hidden).toBe(true)

    h.edit(h.editor, '{{user}} watches Ada.')
    h.edit(negative, '<bot>, blur')
    h.button('Generate Image').click()
    await Bun.sleep(5)
    expect(h.calls[0]).toMatchObject({ prompt: '{{user}} watches Ada.', negativePrompt: '<bot>, blur' })
    h.finish()
    await Bun.sleep(5)
    expect(document.querySelector('article .qg-scene-preview img')).not.toBeNull()
    expect(warning.hidden).toBe(false)
  } finally { h.cleanup() }
})

test('Scene keeps one image job running through close and Continue, then cancels only on confirmation', async () => {
  const h = await sceneGeneration()
  try {
    h.button('Generate Image').click()
    await Bun.sleep(5)
    expect(document.querySelectorAll('article')).toHaveLength(1)
    document.querySelector('article')!.click()
    h.button('×').click()
    expect(document.activeElement).toBe(h.button('Continue generating'))
    expect(document.querySelector('.qg-cancel-question')?.textContent).toContain('Cancel scene generation?')
    h.progress({ step: 5, totalSteps: 20 })
    expect(h.bar()?.value).toBe(5)
    h.button('Continue generating').click()
    expect(h.bar()?.value).toBe(5)
    h.button('Cancel').click()
    expect(h.calls).toHaveLength(1)
    expect(h.statuses).toEqual(['opened'])
    expect(h.cancelled).toEqual([])
    h.button('Cancel generation').click()
    expect(h.cancelled).toEqual([h.calls[0].clientJobId])
    expect(h.events.get('IMAGE_GEN_PROGRESS')?.size).toBe(0)
    h.finish()
    await Bun.sleep(5)
    expect(h.statuses).toEqual(['opened', 'closed'])
    expect(document.querySelector('article')).toBeNull()
    expect(h.inserted).toHaveLength(0)
  } finally { h.cleanup() }
})

test('Scene returns to the draft and preview when a job finishes or fails during confirmation', async () => {
  const h = await sceneGeneration()
  try {
    h.button('Generate Image').click()
    await Bun.sleep(5)
    const escape = () => document.activeElement!.dispatchEvent(new document.defaultView!.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    escape()
    expect(document.activeElement).toBe(h.button('Continue generating'))
    escape()
    expect(document.activeElement).toBe(h.button('Cancel'))
    h.button('Cancel').click()
    const stale = h.button('Cancel generation')
    h.finish()
    await Bun.sleep(5)
    stale.click()
    expect(h.cancelled).toEqual([])
    const image = document.querySelector('.qg-scene-preview img')
    expect(image).not.toBeNull()
    expect(document.querySelector('.qg-cancel-question')).toBeNull()
    h.button('Regenerate').click()
    await Bun.sleep(5)
    h.button('×').click()
    h.fail()
    await Bun.sleep(5)
    expect(document.querySelector('article')?.textContent).toContain('Generation failed')
    expect(document.querySelector('.qg-scene-preview img')).toBe(image)
    expect(h.editor.value).toBe('Reviewed')
    expect(h.button('Regenerate').disabled).toBe(false)
    h.button('×').click()
    expect(document.querySelector('article')).toBeNull()
    expect(h.statuses).toEqual(['opened', 'closed'])
  } finally { h.cleanup() }
})

test('Scene confirms closing a pending SCE prompt and ignores late responses', async () => {
  const h = await sceneGeneration()
  try {
    h.button('Generate Prompt').click()
    h.button('×').click()
    expect(document.querySelector('.qg-cancel-question')?.textContent).toContain('Cancel prompt generation?')
    h.button('Continue generating').click()
    expect(h.prompts).toHaveLength(1)
    h.respond(h.prompts[0]!, { prompt: 'A new draft', negativePrompt: '' })
    await Bun.sleep(5)
    expect(h.editor.value).toBe('A new draft')
    h.button('Generate Prompt').click()
    h.button('Cancel').click()
    expect(h.statuses).toEqual(['opened'])
    h.button('Cancel generation').click()
    h.respond(h.prompts[1]!, { prompt: 'Too late', negativePrompt: '' })
    await Bun.sleep(5)
    expect(h.editor.value).toBe('A new draft')
    expect(h.statuses).toEqual(['opened', 'closed'])
    expect(document.querySelector('article')).toBeNull()
    expect(h.cancelled).toEqual([])
  } finally { h.cleanup() }
})
