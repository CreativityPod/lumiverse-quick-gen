import { expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { setup } from '../src/frontend'
import { emptyStep, portraitInput } from '../src/model'

test('portrait review uses the selected workflow, isolates drawer state and cancels late images', async () => {
  const dom = new JSDOM('<main></main>')
  Object.assign(globalThis, { document: dom.window.document, HTMLElement: dom.window.HTMLElement, HTMLVideoElement: dom.window.HTMLVideoElement })
  const drawer = document.querySelector('main')!
  const events = new Map<string, Set<(payload: any) => void>>()
  const results: any[] = [], calls: any[] = [], cancelled: string[] = []
  const emit = (name: string, payload: any) => {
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
    { id: 'portrait', name: 'Portrait', config: {
      workflow_api_json: { ...config.workflow_api_json, '3': { class_type: 'CLIPTextEncode', inputs: { text: 'default' } } },
      field_mappings: [...config.field_mappings, { nodeId: '3', fieldName: 'text', mappedAs: 'negative_prompt' }],
    } },
  ]
  const selection = { kind: 'image', outputTarget: 'chat_attachment', step: { ...emptyStep('image'), prompt: 'Drawer', connectionId: 'conn', workflowId: 'default' } }
  const storage = new Map<string, any>([['selection.json', selection]])
  ;(globalThis as any).spindle = {
    permissions: { has: (permission: string) => permission === 'image_gen' },
    userStorage: {
      getJson: async (path: string, options: any) => structuredClone(storage.get(path) ?? options.fallback),
      setJson: async (path: string, value: any) => storage.set(path, structuredClone(value)),
    },
    imageGen: {
      getPromptPresets: async () => ({ activeId: 'main', activeConnectionId: 'conn', presets: [{ id: 'main', name: 'Main', mode: 'parsed_custom' }] }),
      listConnections: async () => [{ id: 'conn', name: 'ComfyUI', provider: 'comfyui', metadata: { comfyui_workflows: workflows } }],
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
    getActiveChat: () => ({ chatId }),
    onBackendMessage(callback: typeof receive) { receive = callback; return () => {} },
    sendToBackend(payload: any) { void send(structuredClone(payload), 'alice') },
  } as unknown as SpindleFrontendContext)
  const open = async (name: string, prompt: string) => {
    emit('quick_gen:portrait:request', { version: 1, requester: 'story_continuity_engine', chatId, requestId: name, name, prompt })
    await Bun.sleep(1)
    expect(results.at(-1).status).toBe('opened')
  }
  const button = (label: string) => [...document.querySelectorAll('article button')].find(node => node.textContent === label) as HTMLButtonElement
  const edit = (node: HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement, value: string) => {
    node.value = value
    node.dispatchEvent(new dom.window.Event(node.tagName === 'TEXTAREA' ? 'input' : 'change'))
  }
  try {
    await Bun.sleep(1)
    await open('Ada', 'Brown eyes')
    const positive = () => document.querySelector('article textarea') as HTMLTextAreaElement
    const workflow = () => document.querySelectorAll<HTMLSelectElement>('article select')[1]!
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
    chatId = 'other'
    emit('CHAT_SWITCHED', {})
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
    expect(results.at(-1)).toMatchObject({ requestId: 'Lee', status: 'cancelled' })
  } finally { teardown(); dom.window.close() }
})

test('portrait prompts cannot pull chat macros into a reviewed description', () => {
  expect(() => portraitInput({ prompt: '{{lastMessage}}', composition: '' }, { connections: [], presets: [], activeId: null, activeConnectionId: null }, 'chat', 'job')).toThrow('plain text')
})
