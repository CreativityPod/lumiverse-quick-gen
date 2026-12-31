import { portraitFiles } from './portrait-files'
import { sceneDialog } from './scene'
import { withoutPortraits } from './model'
import { inputGallery } from './input-gallery'
import { imagePicker } from './image-picker'
import { portraitDialog } from './portrait'
import { generationProgress } from './progress'
import { control, defaultSelection, el, runOptions, select, workflowFields, workflowSelectors } from './controls'
import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { drawerAssetId, inputImageValues, supportsSourceImage, workflows, type Asset, type Catalog, type Job, type MediaKind, type OutputTarget, type Settings, type Step } from './model'
import { styles } from './styles'
interface Bootstrap { supported: boolean; settings: Settings; catalog: Catalog | null; assets: Asset[]; selectedSource?: Asset | null; job: Job | null }
type WorkflowKey = Pick<Step, 'connectionId' | 'workflowId'>
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const uid = () => `qg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const sameWorkflow = (a: WorkflowKey, b: WorkflowKey) => a.connectionId === b.connectionId && a.workflowId === b.workflowId

export function setup(ctx: SpindleFrontendContext) {
  const tab = ctx.ui.registerDrawerTab({ id: 'quickgen', title: 'QuickGen', shortName: 'QuickGen', description: 'Run a saved ComfyUI workflow', keywords: ['image', 'video', 'comfyui', 'workflow', 'preset'], iconSvg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/></svg>' })
  const action = ctx.ui.registerInputBarAction({ id: 'quickgen', label: 'QuickGen', subtitle: 'Run a saved workflow' })
  const offAction = action.onClick(() => tab.activate())
  const removeStyle = ctx.dom.addStyle(styles)
  const root = document.createElement('section')
  root.className = 'qg'
  tab.root.append(root)
  let state: Bootstrap | null = null
  let draft: Settings | null = null
  let statusRoot: HTMLElement
  let savedLabel: HTMLElement
  let error = ''
  let disposed = false
  let starting = false
  let refreshingInputImages = false
  let pickingFor: WorkflowKey | undefined
  let browserButton: HTMLButtonElement | undefined
  let browserHint: HTMLElement | undefined
  const inserting = new Set<string>()
  const unavailableMedia = new Set<string>()
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  const pending = new Map<string, { resolve: (value: unknown) => void; reject: (reason: Error) => void; timer: ReturnType<typeof setTimeout> }>()
  function request<T>(type: string, payload: Record<string, unknown> = {}, timeout = 30_000): Promise<T> {
    const requestId = uid()
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(requestId); reject(new Error('QuickGen did not respond. Check that its backend is enabled.')) }, timeout)
      pending.set(requestId, { resolve: (value) => resolve(value as T), reject, timer })
      try { ctx.sendToBackend({ type, requestId, ...payload }) }
      catch (reason) { clearTimeout(timer); pending.delete(requestId); reject(reason) }
    })
  }
  const progress = generationProgress(ctx)
  const gallery = inputGallery(ctx, request, showError)
  const portraits = portraitDialog(ctx, request, uid)
  const scenes = sceneDialog(ctx, request, uid)
  const offBackend = ctx.onBackendMessage((payload) => {
    const message = payload as { type?: string; job?: Job; requestId?: string; ok?: boolean; result?: unknown; error?: string }
    if (message.requestId) {
      const callback = pending.get(message.requestId)
      if (callback) {
        clearTimeout(callback.timer); pending.delete(message.requestId)
        if (message.ok) callback.resolve(message.result)
        else callback.reject(new Error(message.error || 'QuickGen failed.'))
      }
    }
    if (message.type === 'qg_job' && message.job && state) {
      state.job = message.job
      renderStatus()
    }
  })
  function button(text: string, run: () => void | Promise<void>, className = '') {
    const node = el('button', text, className)
    node.type = 'button'
    node.onclick = () => { void Promise.resolve().then(run).catch(showError) }
    return node
  }
  function showError(reason: unknown) { error = reason instanceof Error ? reason.message : String(reason); renderStatus() }
  async function save() {
    if (!draft || !state) return
    clearTimeout(saveTimer)
    state.settings = await request<Settings>('qg_save', { selection: clone(draft) })
    if (savedLabel) savedLabel.textContent = 'Saved'
  }
  function changed(saveImmediately = false) {
    if (savedLabel) savedLabel.textContent = 'Saving…'
    clearTimeout(saveTimer)
    const persist = () => { void save().catch(showError) }
    if (saveImmediately) persist()
    else saveTimer = setTimeout(persist, 600)
  }
  let pickerBusy = false
  const picker = imagePicker(ctx, uid, imageId => request<Asset>('qg_source_image', { imageId }), () => {
    updateBrowserControl()
    if (pickerBusy !== picker.busy) {
      pickerBusy = picker.busy
      renderStatus()
    }
  })
  function updateBrowserControl() {
    if (browserButton && browserHint) picker.update(browserButton, browserHint)
  }
  function workflowFor(step: WorkflowKey) {
    const connection = state?.catalog?.connections.find((entry) => entry.id === step.connectionId)
    return workflows(connection).find((entry) => entry.id === step.workflowId)
  }
  function restoreWorkflowImages(selection: Settings, step: Step) {
    const history = selection.workflowImages ?? []
    const remembered = history.find((entry) => sameWorkflow(entry, step))
    if (!remembered) return
    selection.workflowImages = history.filter((entry) => entry !== remembered)
    const workflow = workflowFor(step)
    step.source = supportsSourceImage(workflow) ? remembered.source : 'none'
    step.fields = inputImageValues(workflow, remembered.fields)
  }
  function loadSelectedSource(step: Step) {
    const source = step.source
    if (!state || source === 'none' || source === 'last' || state.assets.some((asset) => asset.id === source)) return
    void request<Asset>('qg_source_image', { imageId: source }).then((asset) => {
      if (disposed || !state || draft?.step !== step || step.source !== source) return
      state.selectedSource = asset
      const selectedOption = root.querySelector<HTMLSelectElement>('#qg-source-image select')?.selectedOptions[0]
      if (selectedOption?.value === asset.id) selectedOption.textContent = `Selected image: ${asset.original_filename || asset.id}`
    }).catch(() => { /* An unavailable source can still be cleared in the dropdown. */ })
  }
  function changeWorkflow(connectionId: string, workflowId: string) {
    if (!draft || !state) return
    const step = draft.step
    const next: Step = { ...step, connectionId, workflowId, source: 'none', fields: {}, outputNodeId: '' }
    defaultSelection(next, state.catalog)
    if (sameWorkflow(step, next)) {
      render()
      return
    }

    // The active workflow's values already live in draft.step.
    draft.workflowImages = (draft.workflowImages ?? []).filter((entry) => !sameWorkflow(entry, step))
    const fields = inputImageValues(workflowFor(step), step.fields)
    if (step.connectionId && step.workflowId && (step.source !== 'none' || Object.keys(fields).length)) {
      draft.workflowImages.push({ connectionId: step.connectionId, workflowId: step.workflowId, source: step.source, fields })
    }
    restoreWorkflowImages(draft, next)

    if (!picker.validating) picker.cancel()
    state.selectedSource = null
    draft.step = next
    render(); changed(true)
    loadSelectedSource(next)
  }
  async function openImageBrowser() {
    if (picker.busy || !draft) return
    const selected = pickingFor = { connectionId: draft.step.connectionId, workflowId: draft.step.workflowId }
    const asset = await picker.pick(draft.step.source)
    if (!asset || disposed || !state || selected !== pickingFor || !supportsSourceImage(workflowFor(selected))) return
    if (sameWorkflow(draft.step, selected)) {
      state.selectedSource = asset
      draft.step.source = asset.id
      render()
    } else {
      const history = draft.workflowImages ??= []
      const previous = history.find((entry) => sameWorkflow(entry, selected))
      if (previous) previous.source = asset.id
      else history.push({ ...selected, source: asset.id, fields: {} })
    }
    changed(true)
  }
  function renderStep() {
    const { kind, step } = draft!
    const connection = state!.catalog?.connections.find((c) => c.id === step.connectionId)
    const list = workflows(connection)
    const workflow = list.find((w) => w.id === step.workflowId)
    const acceptsSource = supportsSourceImage(workflow)
    if (!acceptsSource) step.source = 'none'
    const panel = el('section', '', 'qg-step')
    workflowSelectors(panel, step, state!.catalog, changeWorkflow)
    panel.append(control('Main Preset', select([{ value: '', label: 'Use active Main Preset' }, ...(state!.catalog?.presets ?? []).map((p) => ({ value: p.id, label: p.name }))], step.presetId, (value) => { step.presetId = value; changed() })))
    panel.append(control('Media type', select([{ value: 'image', label: 'Image' }, { value: 'video', label: 'Video' }], kind, (value) => { draft!.kind = value as MediaKind; changed(); render() })))
    const output = control('Output', select([
      { value: 'chat_attachment', label: 'Insert into chat' },
      { value: 'attach_to_message', label: 'Attach to last message' },
      { value: 'preview', label: 'Preview only' },
    ], draft!.outputTarget ?? 'preview', (value) => { draft!.outputTarget = value as OutputTarget; changed(); render() }))
    output.append(el('small', draft!.outputTarget === 'chat_attachment'
      ? 'Insert the generated image or video into the chat where this run starts.'
      : draft!.outputTarget === 'attach_to_message'
        ? 'Attach to the last message in this chat when generation starts.'
        : kind === 'image' ? 'Preview the image here. You can insert or attach it afterward.' : 'Preview the video here.'))
    panel.append(output)
    if (acceptsSource) {
      const sourceItems = [{ value: 'none', label: 'Use workflow image fields / no override' }, { value: 'last', label: 'Previous QuickGen image' }, ...state!.assets.map((asset) => ({ value: asset.id, label: asset.original_filename || asset.id }))]
      if (state!.selectedSource?.id === step.source && !state!.assets.some((asset) => asset.id === step.source)) sourceItems.push({ value: step.source, label: `Selected image: ${state!.selectedSource.original_filename || step.source}` })
      const sourceControl = select(sourceItems, step.source, (value) => {
        if (pickingFor && sameWorkflow(step, pickingFor)) { pickingFor = undefined; picker.cancel() }
        step.source = value
        render(); changed(true)
      })
      sourceControl.id = 'qg-source-image'
      panel.append(control('Source image override', sourceControl))
      const browserControl = el('div', '', 'qg-browser-control')
      browserButton = button('Image Browser', openImageBrowser, 'qg-outline')
      browserHint = el('small'); browserHint.id = 'qg-image-browser-hint'
      browserButton.setAttribute('aria-describedby', browserHint.id)
      browserControl.append(browserButton, browserHint); panel.append(browserControl)
      updateBrowserControl()
      if (step.source !== 'none') panel.append(el('small', 'The source image override replaces the workflow’s Load Image value.'))
    }
    const { fields, controls } = workflowFields(step, connection, workflow, imageChanged => {
      changed(imageChanged)
      if (imageChanged && panel.querySelector('.qg-files img')) render()
    }, gallery)
    if (connection && workflow && controls.some((field) => field.inputImage)) {
      panel.append(portraitFiles(step, connection, controls, gallery, request, () => { render(); changed(true) }))
      const refreshImages = button(refreshingInputImages ? 'Refreshing ComfyUI images…' : 'Refresh ComfyUI images', async () => {
        if (refreshingInputImages) return
        refreshingInputImages = true
        error = ''; render()
        try {
          connection.inputImages = await request<string[]>('qg_refresh_input_images', { connectionId: connection.id, workflowId: workflow.id }, 40_000)
        } finally {
          refreshingInputImages = false
          render()
        }
      }, 'qg-outline')
      refreshImages.disabled = refreshingInputImages
      fields.append(refreshImages)
    }
    panel.append(fields)
    const advanced = el('details')
    advanced.append(el('summary', 'Prompt and run options'))
    for (const [key, label] of [['prompt', 'Prompt override · optional'], ['negativePrompt', 'Negative prompt override · optional']] as const) {
      const input = el('textarea'); input.value = step[key]; input.onchange = () => { step[key] = input.value; changed() }
      advanced.append(control(label, input))
    }
    runOptions(advanced, step, kind, workflow, changed)
    const bypass = el('input'); bypass.type = 'checkbox'; bypass.checked = step.bypassLoras; bypass.onchange = () => { step.bypassLoras = bypass.checked; changed(); render() }
    const bypassLabel = control('Skip ImgGen character and active preset LoRAs for this step', bypass); bypassLabel.className = 'qg-check'; advanced.append(bypassLabel)
    panel.append(advanced)
    return panel
  }
  async function generate() {
    if (!draft || !state || picker.busy || refreshingInputImages) return
    const chatId = ctx.getActiveChat().chatId
    if (!chatId) { renderStatus(); return }
    starting = true; error = ''; renderStatus()
    try {
      if (draft.outputTarget && draft.outputTarget !== 'preview') await ensureChatPermission()
      await save()
      const activeChatId = ctx.getActiveChat().chatId
      if (!activeChatId) return
      if (activeChatId !== chatId) throw new Error('The active chat changed. Generate again in the chat you want to use.')
      const started = await request<Job>('qg_start', { selection: clone(draft), chatId })
      // A newer job status can arrive before the start response.
      if (state.job?.id !== started.id) state.job = started
    } finally { starting = false; renderStatus() }
  }
  async function ensureChatPermission() {
    if ((await ctx.permissions.getGranted()).includes('chat_mutation')) return
    const granted = await ctx.permissions.request(['chat_mutation'])
    if (!granted.includes('chat_mutation')) throw new Error('Grant QuickGen the Chat Mutation permission or choose Preview only.')
  }
  async function insertIntoChat(job: Job, kind: MediaKind, outputTarget: Exclude<OutputTarget, 'preview'> = 'chat_attachment') {
    const key = `${job.id}:${kind}`
    if (inserting.has(key)) return
    inserting.add(key); error = ''; renderStatus()
    try {
      await ensureChatPermission()
      const updated = await request<Job>('qg_insert', { jobId: job.id, kind, outputTarget })
      if (state?.job?.id === updated.id) state.job = updated
    } finally { inserting.delete(key); renderStatus() }
  }
  function renderStatus() {
    if (!statusRoot || disposed) return
    statusRoot.replaceChildren()
    const job = state?.job
    const running = job?.status === 'running' || job?.status === 'cancelling'
    const busy = starting || running
    const chatId = ctx.getActiveChat().chatId
    tab.setBadge(busy ? '…' : null)
    const actions = el('div', '', 'qg-actions')
    const generateButton = button(`Generate ${draft?.kind ?? 'video'}`, generate, 'qg-primary')
    generateButton.disabled = !chatId || busy || picker.busy || refreshingInputImages || inserting.size > 0 || !state?.supported || !state.catalog?.connections.length
    actions.append(generateButton)
    if (!chatId) {
      const hint = el('small', 'Open a chat to generate.')
      hint.id = 'qg-chat-required'
      generateButton.setAttribute('aria-describedby', hint.id)
      generateButton.title = hint.textContent!
      actions.append(hint)
    }
    if (busy && !starting) actions.append(button('Cancel', async () => { await request('qg_cancel') }, 'qg-danger'))
    statusRoot.append(actions)
    const preparing = starting && !running
    const failure = !preparing && (error || job?.error)
    const description = job ? `${job.recipeName} · ${job.status === 'running' ? `Generating ${job.phase}` : job.status}`
      : 'Choose a workflow and Main Preset, then generate.'
    const status = el('div', preparing ? 'Preparing generation…' : failure || description, 'qg-status')
    status.setAttribute('role', failure ? 'alert' : 'status')
    status.setAttribute('aria-live', 'polite')
    if (running && job.chatId === chatId) progress.show(status, drawerAssetId(job), job.chatId)
    else if (busy) progress.show(status)
    else progress.clear()
    statusRoot.append(status)
    if (job?.chatId && job.chatId !== ctx.getActiveChat().chatId) statusRoot.append(el('p', 'These results belong to the chat where the job was started.'))
    const results = el('div', '', 'qg-results')
    for (const kind of ['image', 'video'] as const) {
      const result = job?.[kind]
      if (!result) continue
      const figure = el('figure')
      const caption = el('figcaption')
      const link = el('a', `Open ${kind}`); link.href = result.mediaUrl; link.target = '_blank'; link.rel = 'noopener'
      const resultActions = el('div', '', 'qg-result-actions')
      const postingActions = el('div', '', 'qg-post-actions')
      resultActions.append(link)
      if (result.chatMessageId) {
        resultActions.append(el('span', result.chatOutputTarget === 'attach_to_message' ? 'Attached to message' : 'Inserted into chat', 'qg-result-posted'))
      } else if (kind === 'image' && result.mediaType === 'image') {
        if (inserting.has(`${job!.id}:${kind}`)) {
          const posting = el('span', 'Posting…', 'qg-result-posting')
          posting.setAttribute('role', 'status')
          postingActions.append(posting)
        } else {
          const insert = button('Insert into chat', () => insertIntoChat(job!, kind))
          insert.disabled = inserting.size > 0 || busy
          const attach = button('Attach to last message', () => insertIntoChat(job!, kind, 'attach_to_message'))
          attach.disabled = inserting.size > 0 || busy
          postingActions.append(insert, attach)
        }
        resultActions.append(postingActions)
      }
      caption.append(resultActions)
      const destination = el('small', 'Inserts into the original chat.')
      if (!result.chatMessageId && kind === 'image' && result.mediaType === 'image' && (result.chatId ?? job!.chatId) !== ctx.getActiveChat().chatId) caption.append(destination)
      if (result.chatError) {
        const warning = el('p', `Generated successfully, but could not post to chat: ${result.chatError}`)
        warning.setAttribute('role', 'alert'); caption.append(warning)
      }
      const prompt = el('details'); prompt.append(el('summary', 'Resolved prompt'), el('p', result.prompt))
      if (!busy && result.prompt) caption.append(prompt)
      const unavailable = () => {
        link.remove(); postingActions.remove(); destination.remove(); prompt.remove()
        return el('p', `${kind === 'image' ? 'Image' : 'Video'} unavailable.`, 'qg-media-unavailable')
      }
      if (!result.mediaUrl || unavailableMedia.has(result.mediaUrl)) {
        figure.append(unavailable())
      } else {
        const media = result.mediaType === 'video' ? el('video') : el('img')
        media.onerror = () => {
          if (disposed || !figure.isConnected) return
          unavailableMedia.add(result.mediaUrl)
          media.replaceWith(unavailable())
        }
        if (media instanceof HTMLVideoElement) { media.controls = true; media.preload = 'metadata'; media.playsInline = true }
        else media.alt = `QuickGen ${kind} result`
        media.src = result.mediaUrl
        figure.append(media)
      }
      figure.append(caption); results.append(figure)
    }
    statusRoot.append(results)
  }
  function render() {
    if (disposed) return
    gallery.close()
    browserButton = undefined; browserHint = undefined
    root.replaceChildren()
    root.append(el('h2', 'QuickGen'), el('p', 'Choose an existing ComfyUI workflow, Main Preset, and field values. Generate one image or video at a time.'))
    if (!state || !draft) { root.append(el('p', error || 'Loading QuickGen…')); return }
    if (!state.supported) root.append(el('p', 'QuickGen requires Lumiverse v1.2.4 or newer with the QuickGen APIs. Use a build containing those changes and restart Lumiverse.'))
    else if (!state.catalog) root.append(button('Grant generation permissions', async () => { await ctx.permissions.request(['image_gen', 'images']); await refresh() }))
    const toolbar = el('div', '', 'qg-toolbar')
    const refreshPanel = button('Refresh', async () => { await save(); await refresh(true) })
    refreshPanel.disabled = refreshingInputImages
    toolbar.append(refreshPanel)
    savedLabel = el('span', 'Selection remembered', 'qg-saved'); toolbar.append(savedLabel)
    root.append(toolbar, renderStep())
    statusRoot = el('div'); root.append(statusRoot); renderStatus()
    root.append(el('footer', 'Your last selection is remembered in QuickGen. “Use active” is captured when a run starts. ImgGen’s active selections stay unchanged.'))
  }
  async function refresh(pruneMissingWorkflows = false) {
    picker.probe()
    error = ''
    const next = await request<Bootstrap>('qg_bootstrap', { pruneMissingWorkflows })
    if (disposed) return
    state = next
    portraits.ready(next.supported, !!next.catalog)
    scenes.ready(next.supported && !!next.catalog)
    unavailableMedia.clear()
    draft = clone(state.settings)
    const step = draft.step
    const { connectionId, workflowId } = step
    defaultSelection(step, state.catalog)
    const selectedDefault = connectionId !== step.connectionId || workflowId !== step.workflowId
    if (selectedDefault) restoreWorkflowImages(draft, step)
    render()
    if (selectedDefault && state.selectedSource?.id !== step.source) loadSelectedSource(step)
  }
  let lastChat = ctx.getActiveChat().chatId
  function chatChanged() {
    portraits.chatChanged(); scenes.chatChanged(); gallery.close(); picker.cancel()
    const id = ctx.getActiveChat().chatId
    if (draft && lastChat !== id) {
      draft.step = withoutPortraits(draft.step)
      draft.workflowImages = draft.workflowImages?.map(entry => withoutPortraits(entry))
      render()
    } else renderStatus()
    lastChat = id
  }
  const offChat = ctx.events.on('CHAT_SWITCHED', chatChanged)
  const offChatState = ctx.state?.subscribe('chat.active', chatChanged)
  const offConnections = ctx.events.on('IMAGE_GEN_CONNECTION_CHANGED', () => { if (savedLabel) savedLabel.textContent = 'Connections changed · click Refresh' })
  render()
  void refresh().catch((reason) => { error = reason instanceof Error ? reason.message : String(reason); render() })
  return () => {
    disposed = true
    progress.clear()
    gallery.close()
    portraits.destroy()
    scenes.destroy()
    picker.destroy()
    clearTimeout(saveTimer)
    for (const callback of pending.values()) { clearTimeout(callback.timer); callback.reject(new Error('QuickGen panel closed.')) }
    pending.clear(); offBackend(); offChat(); offChatState?.(); offConnections(); offAction(); action.destroy(); tab.destroy(); removeStyle()
  }
}
