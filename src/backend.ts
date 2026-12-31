import { livingCastSettings, type LivingCastSettings } from './living-cast'
import type { Host } from './host-types'
import { isPortraitFile, portraitFolder, withoutPortraits, type Step, type SceneSelection, drawerAssetId, portraitInput, type PortraitSettings, buildInput, chatContent, fieldControls, migrateSettings, normalizeSettings, supportsSourceImage, workflows, type Asset, type Catalog, type Job, type LegacySettings, type MediaKind, type OutputTarget, type Result, type Settings } from './model'
declare const spindle: Host

const portraitJobs = new Map<string, { id: string; cancelled: boolean }>()
const portraitPath = 'portrait-workflows.json'
const jobs = new Map<string, Job>()
const locks = new Map<string, Promise<unknown>>()
const activeIds = new Map<string, string>()
const insertions = new Map<string, Promise<{ id: string; target: Exclude<OutputTarget, 'preview'> }>>()
const STATE_PATH = 'selection.json'
const LAST_PATH = 'last-job.json'
const inputImagesPath = (connectionId: string) => `comfy-input-images-${encodeURIComponent(connectionId)}.json`
interface CachedInputImages { apiUrl: string; files: string[] }
const supported = () => typeof spindle.imageGen.getPromptPresets === 'function' && typeof spindle.imageGen.cancelNative === 'function'
function send(userId: string, payload: unknown) { spindle.sendToFrontend(payload, userId) }
async function settings(userId: string): Promise<Settings> {
  const stored = await spindle.userStorage.getJson<Settings | null>(STATE_PATH, { userId, fallback: null })
  if (stored) return normalizeSettings(stored)
  const legacy = await spindle.userStorage.getJson<LegacySettings | null>('quickgen.json', { userId, fallback: null })
  return migrateSettings(legacy)
}
function withSettings<T>(userId: string, work: () => Promise<T>): Promise<T> {
  const pending = (locks.get(userId) ?? Promise.resolve()).catch(() => {}).then(work)
  locks.set(userId, pending)
  return pending.finally(() => { if (locks.get(userId) === pending) locks.delete(userId) })
}
async function pruneMissingWorkflows(userId: string): Promise<Settings> {
  const selection = await settings(userId)
  const step = selection.step
  const remembered = selection.workflowImages ?? []
  const ids = new Set(remembered.map((entry) => entry.connectionId))
  if (step.connectionId) ids.add(step.connectionId)
  // The catalog only lists the first page. Check saved connection IDs directly before removing preferences.
  const connections = new Map(await Promise.all([...ids].map(async (id) => [id, await spindle.imageGen.getConnection(id, userId)] as const)))
  const hasWorkflow = (connectionId: string, workflowId: string) => workflows(connections.get(connectionId) ?? undefined).some((workflow) => workflow.id === workflowId)
  const kept = remembered.filter((entry) => hasWorkflow(entry.connectionId, entry.workflowId))
  const connectionMissing = !!step.connectionId && !connections.get(step.connectionId)
  const workflowMissing = !!step.connectionId && !!step.workflowId && !hasWorkflow(step.connectionId, step.workflowId)
  if (kept.length === remembered.length && !connectionMissing && !workflowMissing) return selection

  if (kept.length) selection.workflowImages = kept
  else delete selection.workflowImages
  if (connectionMissing || workflowMissing) {
    selection.step = { ...step, connectionId: connectionMissing ? '' : step.connectionId, workflowId: '', fields: {}, source: 'none', outputNodeId: '' }
  }
  await spindle.userStorage.setJson(STATE_PATH, selection, { userId })
  return selection
}
async function catalog(userId: string): Promise<Catalog> {
  if (!supported()) throw new Error('QuickGen requires Lumiverse v1.2.4 or newer with the QuickGen APIs. Use a build containing those changes and restart Lumiverse.')
  const [presets, connections] = await Promise.all([
    spindle.imageGen.getPromptPresets(userId), spindle.imageGen.listConnections(userId),
  ])
  const comfyConnections = connections.filter((connection) => connection.provider === 'comfyui')
  return { ...presets, connections: await Promise.all(comfyConnections.map(async ({ id, name, provider, metadata, api_url }) => {
    const connection: Catalog['connections'][number] = { id, name, provider, metadata }
    try {
      const url = new URL(api_url || 'http://localhost:8188')
      if (url.pathname === '/') connection.portraitOrigin = url.origin
    } catch { /* Only a matching server can supply assigned portraits. */ }
    if (!spindle.permissions.has('cors_proxy')) return { ...connection, canPreviewInputs: false }
    const cached = await spindle.userStorage.getJson<CachedInputImages | null>(inputImagesPath(id), { userId, fallback: null })
    return cached && cached.apiUrl === api_url ? { ...connection, inputImages: cached.files } : connection
  })) }
}

async function inputWorkflow(userId: string, connectionId: unknown, workflowId: unknown) {
  if (!spindle.permissions.has('image_gen')) throw new Error('Grant QuickGen the Image Generation permission in Spindle.')
  if (!spindle.permissions.has('cors_proxy')) throw new Error('A Lumiverse admin must grant QuickGen the CORS Proxy permission to preview or refresh ComfyUI images.')
  if (typeof connectionId !== 'string' || typeof workflowId !== 'string') throw new Error('Choose a ComfyUI connection and workflow.')
  const connection = await spindle.imageGen.getConnection(connectionId, userId)
  if (connection?.provider !== 'comfyui') throw new Error('Choose an available ComfyUI connection.')
  const workflow = workflows(connection).find((entry) => entry.id === workflowId)
  if (!fieldControls(workflow).some((field) => field.inputImage)) throw new Error('This workflow has no Load Image input exposed as a custom field.')

  const baseUrl = (connection.api_url || 'http://localhost:8188').replace(/\/+$/, '')
  return { baseUrl, connection, workflow }
}

// A page of thumbnails shares one short-lived server listing per account.
// Opening the gallery or submitting a job always fetches the current list.
const portraitLists = new Map<string, { baseUrl: string; expires: number; files: string[] }>()
async function listPortraits(userId: string, baseUrl: string, preview = false) {
  const cached = portraitLists.get(userId)
  if (preview && cached?.baseUrl === baseUrl && cached.expires > Date.now()) return cached.files
  const response = await spindle.cors(baseUrl + '/api/livingcast/portraits', { headers: { 'Cache-Control': 'no-cache' } }) as { status: number; body: string }
  if (response.status !== 200) throw new Error('Saved Portraits unavailable. Check ComfyUI-LivingCast on this server.')
  const names: unknown = JSON.parse(response.body)?.portraits
  if (!Array.isArray(names) || !names.every(name => typeof name === 'string' && isPortraitFile(portraitFolder + name))) {
    throw new Error('ComfyUI returned an invalid portrait list.')
  }
  const files = names.map(name => portraitFolder + name)
  portraitLists.set(userId, { baseUrl, files, expires: Date.now() + 30000 })
  return files
}

// Recheck membership on the actual destination server immediately before submitting.
async function verifyPortraits(userId: string, catalog: Catalog, step: Step) {
  const connection = catalog.connections.find(c => c.id === step.connectionId)
  const workflow = workflows(connection).find(w => w.id === step.workflowId)
  if (!connection || !fieldControls(workflow).some(f => f.inputImage && !(f.semantic === 'init_image' && step.source !== 'none')
    && String(step.fields[f.key] ?? f.value).startsWith(portraitFolder))) return
  const { baseUrl } = await inputWorkflow(userId, step.connectionId, step.workflowId)
  connection.verifiedPortraits = await listPortraits(userId, baseUrl)
}

async function previewInputImage(userId: string, connectionId: unknown, workflowId: unknown, key: unknown, file: unknown) {
  const { baseUrl, connection, workflow } = await inputWorkflow(userId, connectionId, workflowId)
  const cached = await spindle.userStorage.getJson<CachedInputImages | null>(inputImagesPath(connection.id), { userId, fallback: null })
  const files = cached && cached.apiUrl === connection.api_url ? cached.files : undefined
  const field = fieldControls(workflow, files).find(entry => entry.inputImage && entry.key === key)
  if (!field || typeof file !== 'string' || (file.startsWith(portraitFolder)
    ? !isPortraitFile(file) || !(await listPortraits(userId, baseUrl, true)).includes(file) : !field.options.includes(file))) throw new Error('Refresh ComfyUI images to update this list.')

  // Accept only relative input filenames from this user's dropdown. ComfyUI
  // interprets annotated filenames as overrides of the requested directory.
  const parts = file.replaceAll('\\', '/').split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || /[:\x00-\x1f]/.test(part)) ||
      /\[(?:input|output|temp)\]$/i.test(file)) throw new Error('Unsupported ComfyUI input path.')
  const filename = encodeURIComponent(parts.pop()!)
  const subfolder = encodeURIComponent(parts.join('/'))
  const response = await spindle.cors(`${baseUrl}/view?type=input&filename=${filename}&subfolder=${subfolder}&preview=jpeg%3B55`,
    { responseType: 'arraybuffer', mediaType: 'image' }).catch(() => null) as
    { status: number; headers: Record<string, string>; encoding: string; body: string } | null
  if (response?.status !== 200 || response.encoding !== 'base64' || !/^image\/jpeg(?:;|$)/i.test(response.headers?.['content-type'] ?? '')
    || !response.body || response.body.length > 2_000_000) throw new Error('Preview unavailable. Try refreshing ComfyUI images.')
  return 'data:image/jpeg;base64,' + response.body
}

async function refreshInputImages(userId: string, connectionId: unknown, workflowId: unknown): Promise<string[]> {
  const { baseUrl, connection } = await inputWorkflow(userId, connectionId, workflowId)
  const response = await spindle.cors(`${baseUrl}/object_info/LoadImage`, { headers: { 'Cache-Control': 'no-cache' } }).catch(() => {
    throw new Error('Could not reach ComfyUI to refresh its input images.')
  }) as { status: number; body: string }
  if (response.status < 200 || response.status >= 300) throw new Error(`ComfyUI returned HTTP ${response.status} while refreshing input images.`)
  let info: { LoadImage?: { input?: { required?: { image?: unknown } } } } | null
  try { info = JSON.parse(response.body) }
  catch { throw new Error('ComfyUI returned an invalid Load Image response.') }
  const schema = info?.LoadImage?.input?.required?.image
  const options: unknown = Array.isArray(schema) && (schema[0] === 'COMBO' ? schema[1]?.options : schema[0])
  if (!Array.isArray(options) || !options.every((file) => typeof file === 'string')) throw new Error('ComfyUI did not return a Load Image file list.')
  const files: string[] = [...new Set(options)]
  await spindle.userStorage.setJson(inputImagesPath(connection.id), { apiUrl: connection.api_url, files }, { userId })
  return files
}
async function assets(userId: string): Promise<Asset[]> {
  if (!spindle.permissions.has('images')) return []
  const generated: Asset[] = []
  let offset = 0
  do {
    const list = await spindle.images.list({ limit: 200, offset, userId })
    for (const asset of list.data) {
      if (asset.mime_type.startsWith('image/') && asset.original_filename?.toLowerCase().startsWith('image-gen-')) generated.push(asset)
      if (generated.length === 100) return generated
    }
    offset += list.data.length
    if (!list.data.length || offset >= (list.total ?? offset)) break
  } while (true)
  return generated
}
async function sourceImage(imageId: unknown, userId: string): Promise<Asset> {
  if (!spindle.permissions.has('images')) throw new Error('Grant QuickGen the Images permission to choose a source image.')
  if (typeof imageId !== 'string' || !imageId || imageId.length > 256) throw new Error('Choose a valid source image.')
  const image = await spindle.images.get(imageId, { specificity: 'sm', userId })
  if (!image || !image.mime_type.startsWith('image/')) throw new Error('This source image is unavailable. Choose another image.')
  return image
}
async function lastJob(userId: string): Promise<Job | null> {
  if (jobs.has(userId)) return jobs.get(userId)!
  const stored = await spindle.userStorage.getJson<Job | null>(LAST_PATH, { userId, fallback: null })
  if (stored?.status === 'running' || stored?.status === 'cancelling') {
    return { ...stored, status: 'failed', error: 'QuickGen restarted before completion. Check ComfyUI before retrying; completed assets remain in Lumiverse.' }
  }
  return stored
}
async function insertResult(userId: string, job: Job, kind: MediaKind, target: Exclude<OutputTarget, 'preview'> = 'chat_attachment'): Promise<void> {
  if (!spindle.permissions.has('chat_mutation')) throw new Error('Grant QuickGen the Chat Mutation permission to insert into chat.')
  const result = job[kind]
  if (!result?.imageId) throw new Error('No saved result is available to insert.')
  if (result.chatMessageId) return
  const key = `${userId}:${result.imageId}`
  if ([...insertions.keys()].some((entry) => entry.startsWith(`${userId}:`) && entry !== key)) throw new Error('Wait for the current chat output to finish.')
  let pending = insertions.get(key)
  if (!pending) {
    pending = (async () => {
      const chatId = result.chatId ?? job.chatId
      const content = chatContent(result)
      if (target === 'attach_to_message') {
        const messages = await spindle.chat.getMessages(chatId)
        // Automatic output captures the target before generation; manual output
        // captures it once on first attempt, and retries keep that same target.
        const message = result.attachToMessageId
          ? messages.find((entry) => entry.id === result.attachToMessageId)
          : messages.at(-1)
        if (!message) throw new Error(result.attachToMessageId ? 'The target message no longer exists.' : 'No message to attach to. Send a message first.')
        result.attachToMessageId = message.id
        // Patch only content so existing metadata and attachments remain intact.
        if (!message.content.includes(content)) {
          await spindle.chat.updateMessage(chatId, message.id, { content: `${message.content}${message.content ? '\n\n' : ''}${content}` })
        }
        return { id: message.id, target }
      }
      return { ...await spindle.chat.appendMessage(chatId, {
        role: 'assistant', content,
        metadata: { quickGen: { jobId: job.id, imageId: result.imageId, mediaType: result.mediaType } },
      }), target }
    })()
    insertions.set(key, pending)
  }
  try {
    const posted = await pending
    result.chatMessageId = posted.id
    result.chatOutputTarget = posted.target
    delete result.chatError
  } catch (error) {
    result.chatError = error instanceof Error ? error.message : String(error)
    throw error
  } finally {
    if (insertions.get(key) === pending) insertions.delete(key)
  }
}
const livingCastPath = 'scene-living-cast.json'
async function livingCastPreferences(userId: string): Promise<LivingCastSettings[]> {
  const saved = await spindle.userStorage.getJson<unknown>(livingCastPath, { userId, fallback: [] })
  return Array.isArray(saved) ? saved.map(livingCastSettings).filter((s): s is LivingCastSettings => !!s) : []
}

function sceneCardPath(cardId: unknown) {
  if (typeof cardId !== 'string' || !cardId.trim() || encodeURIComponent(cardId).length > 200) {
    throw new Error('No valid active character card.')
  }
  return 'scene-card-' + encodeURIComponent(cardId) + '.json'
}

function sceneContextCount(input: unknown): number | undefined {
  return typeof input === 'number' && Number.isInteger(input) && input >= 1 && input <= 10 ? input : undefined
}
type ScenePreferences = Partial<SceneSelection> & { contextMessages?: number }

// Whitelist the three selectors on both sides of storage. Scene text, references,
// workflow fields and the selected cast belong only to the current dialog.
function sceneSelection(input: unknown): SceneSelection | null {
  const { connectionId, workflowId, presetId } = (input ?? {}) as Partial<SceneSelection>
  if (typeof connectionId !== 'string' || !connectionId || typeof workflowId !== 'string' || !workflowId ||
    typeof presetId !== 'string') return null
  return { connectionId, workflowId, presetId }
}

async function portraitPreferences(userId: string) {
  return spindle.userStorage.getJson<PortraitSettings[]>(portraitPath, { userId, fallback: [] })
}

// Both review dialogs share the native job reservation. A scene can be inserted
// once from its own preview, independently of the drawer's last result.
const sceneResults = new Map<string, Job>()
async function generateReview(userId: string, raw: unknown, chatId: unknown, jobId: unknown, scene: boolean) {
  if (!spindle.permissions.has('image_gen')) throw new Error('Grant QuickGen the Image Generation permission.')
  if (typeof chatId !== 'string' || !chatId || typeof jobId !== 'string' || !jobId || jobId.length > 128) {
    throw new Error('Open the chat and try again.')
  }
  const drawer = jobs.get(userId)
  if (portraitJobs.has(userId) || drawer?.status === 'running' || drawer?.status === 'cancelling') {
    throw new Error('Wait for the current QuickGen job or cancel it.')
  }
  const job = { id: jobId, cancelled: false }
  portraitJobs.set(userId, job)
  try {
    const options = await catalog(userId)
    await verifyPortraits(userId, options, normalizeSettings({ kind: 'image', step: raw }).step)
    const { input, preferences } = portraitInput(raw, options, chatId, jobId, scene)
    if (input.source_image_id) await sourceImage(input.source_image_id, userId)
    if (!scene) {
      const saved = await portraitPreferences(userId)
      const others = saved.filter(entry => entry.connectionId !== preferences.connectionId || entry.workflowId !== preferences.workflowId)
      if (job.cancelled) throw new Error('Generation cancelled.')
      await spindle.userStorage.setJson(portraitPath, [withoutPortraits(preferences), ...others], { userId })
    }
    if (job.cancelled) throw new Error('Generation cancelled.')
    const result = await spindle.imageGen.generateNative({ ...input, userId })
    if (job.cancelled) throw new Error('Generation cancelled.')
    if (!result.generated || !result.imageId || (result.mediaType && result.mediaType !== 'image')) {
      throw new Error(result.reason || 'The workflow returned no saved image. Check the final output node.')
    }
    if (scene) sceneResults.set(userId, {
      id: jobId, chatId, recipeName: 'Scene', mode: 'image', phase: 'image', status: 'complete', startedAt: Date.now(),
      image: { imageId: result.imageId, mediaType: 'image', mimeType: result.mimeType || 'image/png',
        mediaUrl: '/api/v1/images/' + result.imageId, prompt: input.prompt!, chatId },
    })
    return { imageId: result.imageId }
  } finally {
    portraitJobs.delete(userId)
  }
}

async function start(userId: string, raw: unknown, chatId: unknown): Promise<Job> {
  if (!spindle.permissions.has('image_gen')) throw new Error('Grant QuickGen the Image Generation permission in Spindle.')
  if (typeof chatId !== 'string' || !chatId) throw new Error('Open a chat before generating.')
  if (jobs.get(userId)?.status === 'running' || jobs.get(userId)?.status === 'cancelling') throw new Error('Wait for the current QuickGen job or cancel it.')
  // Resolve the previous result, then reserve before loading the catalog.
  const selection = normalizeSettings(raw)
  if (selection.outputTarget !== 'preview' && !spindle.permissions.has('chat_mutation')) throw new Error('Grant QuickGen the Chat Mutation permission or choose Preview Only.')
  const { kind, step } = selection
  const previous = await lastJob(userId)
  if ([...insertions.keys()].some((entry) => entry.startsWith(`${userId}:`))) throw new Error('Wait for the current chat output to finish.')
  // lastJob may yield, so recheck before acquiring the reservation.
  if (portraitJobs.has(userId) || jobs.get(userId)?.status === 'running' || jobs.get(userId)?.status === 'cancelling') throw new Error('QuickGen is already running.')
  const previousImage = previous?.image ? { ...previous.image, chatId: previous.image.chatId ?? previous.chatId } : undefined
  const job: Job = { id: crypto.randomUUID(), chatId, recipeName: 'QuickGen', mode: kind, phase: kind, status: 'running', startedAt: Date.now(), image: kind === 'video' ? previousImage : undefined }
  jobs.set(userId, job)
  const cancelled = () => job.status === 'cancelling'
  try {
    if (selection.outputTarget === 'attach_to_message') {
      const messages = await spindle.chat.getMessages(chatId)
      const last = messages.at(-1)
      if (!last) throw new Error('No message to attach to. Send a message first.')
      job.attachToMessageId = last.id
    }
    const options = await catalog(userId)
    const connection = options.connections.find((entry) => entry.id === step.connectionId)
    const workflow = workflows(connection).find((entry) => entry.id === step.workflowId)
    const selectedSource = !supportsSourceImage(workflow) ? undefined : step.source === 'last' ? previous?.image?.imageId : step.source === 'none' ? undefined : step.source
    await verifyPortraits(userId, options, step)
    const input = buildInput(step, kind, options, { chatId, jobId: drawerAssetId(job), sourceImageId: selectedSource })
    job.recipeName = connection?.name ?? 'QuickGen'
    await spindle.userStorage.setJson(LAST_PATH, job, { userId })
    send(userId, { type: 'qg_job', job })
    void (async () => {
      try {
        if (job.status !== 'running') throw new Error('Generation cancelled')
        activeIds.set(userId, input.clientJobId)
        const generated = await spindle.imageGen.generateNative({ ...input, userId })
        if (!generated.generated || !generated.imageId) throw new Error(generated.reason || 'The workflow returned no saved output.')
        const result: Result = { imageId: generated.imageId, mediaUrl: generated.mediaUrl ?? generated.imageUrl!, mediaType: generated.mediaType ?? kind, mimeType: generated.mimeType ?? (kind === 'video' ? 'video/mp4' : 'image/png'), prompt: generated.prompt, jobId: generated.jobId, chatId, attachToMessageId: job.attachToMessageId }
        job[kind] = result
        if (!cancelled() && selection.outputTarget !== 'preview') {
          // A posting failure must not discard a successfully generated asset.
          try { await insertResult(userId, job, kind, selection.outputTarget) }
          catch (error) { result.chatError = error instanceof Error ? error.message : String(error) }
        }
        job.status = cancelled() ? 'cancelled' : 'complete'
      } catch (error) {
        job.error = error instanceof Error ? error.message : String(error)
        job.status = cancelled() ? 'cancelled' : 'failed'
      } finally {
        activeIds.delete(userId)
        await spindle.userStorage.setJson(LAST_PATH, job, { userId })
        send(userId, { type: 'qg_job', job })
      }
    })().catch((error) => spindle.log.error(String(error)))
    return job
  } catch (error) {
    job.status = 'failed'
    job.error = error instanceof Error ? error.message : String(error)
    jobs.set(userId, previous ?? job)
    throw error
  }
}

spindle.onFrontendMessage(async (payload, userId, frontendSessionId) => {
  const message = payload as { type?: string; requestId?: string; selection?: unknown; cardId?: unknown; contextMessages?: unknown; chatId?: string; jobId?: string; kind?: MediaKind; outputTarget?: unknown; imageId?: unknown; connectionId?: unknown; workflowId?: unknown; fieldKey?: unknown; filename?: unknown; pruneMissingWorkflows?: unknown } | null
  if (!userId || !message?.type?.startsWith('qg_') || !message.requestId) return
  try {
    let result: unknown
    switch (message.type) {
      case 'qg_scene_catalog': {
        if (!spindle.permissions.has('image_gen')) throw new Error('Grant QuickGen the Image Generation permission.')
        const path = message.cardId ? sceneCardPath(message.cardId) : null
        const [options, [preferences, livingCast]] = await Promise.all([
          catalog(userId),
          withSettings(userId, () => Promise.all([
            path ? spindle.userStorage.getJson<ScenePreferences | null>(path, { userId, fallback: null }) : null,
            livingCastPreferences(userId),
          ])),
        ])
        result = { catalog: options, selection: sceneSelection(preferences),
          livingCast: livingCast.filter(s => options.connections.some(c => c.id === s.connectionId)),
          contextMessages: sceneContextCount(preferences?.contextMessages), canReadImages: spindle.permissions.has('images') }
        break
      }
      case 'qg_scene_living_cast_save': {
        if (!spindle.permissions.has('image_gen')) throw new Error('Grant QuickGen the Image Generation permission.')
        const settings = livingCastSettings(message.selection)
        if (!settings) throw new Error('Invalid Living Cast URL or connection.')
        await withSettings(userId, async () => {
          const connection = await spindle.imageGen.getConnection(settings.connectionId, userId)
          if (connection?.provider !== 'comfyui') throw new Error('Choose an available ComfyUI connection.')
          const saved = await livingCastPreferences(userId)
          const others = saved.filter(s => s.connectionId !== settings.connectionId)
          await spindle.userStorage.setJson(livingCastPath, [settings, ...others], { userId })
        })
        result = true
        break
      }
      case 'qg_scene_save': {
        if (!spindle.permissions.has('image_gen')) throw new Error('Grant QuickGen the Image Generation permission.')
        const path = sceneCardPath(message.cardId)
        const selection = sceneSelection(message.selection)
        const count = sceneContextCount(message.contextMessages)
        if (message.contextMessages !== undefined && !count) throw new Error('Choose between 1 and 10 context messages.')
        if (!selection && !count) throw new Error('Choose a connection, workflow and prompt mode first.')
        // A count change should never commit a fallback workflow. Message-only
        // scenes can change selectors without overwriting the tracked count.
        await withSettings(userId, async () => {
          const saved = await spindle.userStorage.getJson<ScenePreferences | null>(path, { userId, fallback: null })
          const contextMessages = count ?? sceneContextCount(saved?.contextMessages)
          await spindle.userStorage.setJson(path, {
            ...(selection ?? sceneSelection(saved)), ...(contextMessages ? { contextMessages } : {}),
          }, { userId })
        })
        result = true
        break
      }
      case 'qg_portrait_catalog': {
        if (!spindle.permissions.has('image_gen')) throw new Error('Grant QuickGen the Image Generation permission.')
        result = { catalog: await catalog(userId), preferences: await portraitPreferences(userId), canReadImages: spindle.permissions.has('images') }
        break
      }
      case 'qg_saved_portraits': {
        const { baseUrl } = await inputWorkflow(userId, message.connectionId, message.workflowId)
        result = await listPortraits(userId, baseUrl)
        break
      }
      case 'qg_scene_insert': {
        const job = sceneResults.get(userId)
        if (!job || job.id !== message.jobId || job.chatId !== message.chatId) throw new Error('Scene preview expired.')
        await insertResult(userId, job, 'image')
        result = true
        break
      }
      case 'qg_scene_generate':
      case 'qg_portrait_generate':
        result = await generateReview(userId, message.selection, message.chatId, message.jobId, message.type === 'qg_scene_generate')
        break
      case 'qg_scene_cancel':
      case 'qg_portrait_cancel': {
        const job = portraitJobs.get(userId)
        if (!job || job.id !== message.jobId) { result = false; break }
        job.cancelled = true
        result = await spindle.imageGen.cancelNative(job.id, userId)
        break
      }
      case 'qg_bootstrap': {
        const available = spindle.permissions.has('image_gen') && supported() ? await catalog(userId) : null
        const selection = message.pruneMissingWorkflows === true && available
          ? await withSettings(userId, () => pruneMissingWorkflows(userId))
          : await settings(userId)
        const selectedSource = ['none', 'last'].includes(selection.step.source) ? null : await sourceImage(selection.step.source, userId).catch(() => null)
        result = { supported: supported(), settings: selection, catalog: available, assets: await assets(userId), selectedSource, job: await lastJob(userId) }
        break
      }
      case 'qg_source_image': result = await sourceImage(message.imageId, userId); break
      case 'qg_preview_input_image':
        result = await previewInputImage(userId, message.connectionId, message.workflowId, message.fieldKey, message.filename)
        spindle.sendToFrontend({ requestId: message.requestId, ok: true, result }, userId, { frontendSessionId })
        return
      case 'qg_refresh_input_images': result = await refreshInputImages(userId, message.connectionId, message.workflowId); break
      case 'qg_save':
        result = await withSettings(userId, async () => {
          const state = normalizeSettings(message.selection)
          await spindle.userStorage.setJson(STATE_PATH, { ...state, step: withoutPortraits(state.step),
            workflowImages: state.workflowImages?.map(entry => withoutPortraits(entry)) }, { userId })
          return state
        })
        break
      case 'qg_start': result = await start(userId, message.selection, message.chatId); break
      case 'qg_insert': {
        const job = await lastJob(userId)
        if (!job || job.id !== message.jobId) throw new Error('This result is no longer current. Refresh QuickGen.')
        if (message.kind !== 'image' && message.kind !== 'video') throw new Error('Choose an image or video result.')
        if (job.status === 'running' || job.status === 'cancelling') throw new Error('Wait for this generation to finish before inserting.')
        const target = message.outputTarget ?? 'chat_attachment'
        if (target !== 'chat_attachment' && target !== 'attach_to_message') throw new Error('Choose a valid chat output.')
        jobs.set(userId, job)
        try { await insertResult(userId, job, message.kind, target) }
        finally {
          // A newer run may have started while chat insertion was in flight.
          if (jobs.get(userId)?.id === job.id) {
            await spindle.userStorage.setJson(LAST_PATH, job, { userId })
            send(userId, { type: 'qg_job', job })
          }
        }
        result = job
        break
      }
      case 'qg_cancel': {
        const job = jobs.get(userId)
        if (!job || job.status !== 'running') { result = false; break }
        job.status = 'cancelling'
        send(userId, { type: 'qg_job', job })
        const id = activeIds.get(userId)
        result = id ? await spindle.imageGen.cancelNative(id, userId) : true
        break
      }
      default: return
    }
    send(userId, { requestId: message.requestId, ok: true, result })
  } catch (error) {
    send(userId, { requestId: message.requestId, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
})
spindle.log.info('QuickGen loaded.')
