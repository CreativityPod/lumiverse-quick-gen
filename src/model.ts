import type { LivingCastSettings } from './living-cast'

export type MediaKind = 'image' | 'video'
export type Scalar = string | number | boolean
export interface Mapping { nodeId: string; fieldName: string; mappedAs: string }
export interface WorkflowConfig {
  workflow_api_json?: Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } }>
  field_mappings: Mapping[]
  field_options?: Record<string, string[]>
}
export interface Workflow { id: string; name: string; config: WorkflowConfig }
export interface Connection { id: string; name: string; provider: string; metadata: Record<string, unknown>; inputImages?: string[]; canPreviewInputs?: boolean; portraitOrigin?: string; verifiedPortraits?: string[] }
export interface Preset { id: string; name: string; mode: 'custom' | 'parsed_custom'; prompt?: string; negativePrompt?: string }
export interface Catalog { activeId: string | null; activeConnectionId: string | null; presets: Preset[]; connections: Connection[] }
export interface Step {
  connectionId: string; workflowId: string; presetId: string
  prompt: string; negativePrompt: string; fields: Record<string, Scalar>
  source: string; outputNodeId: string; bypassLoras: boolean; timeoutSeconds: number
}
export interface Recipe { id: string; name: string; image: Step; video: Step }
export interface LegacySettings { recipes: Recipe[]; selectedId: string }
export type OutputTarget = 'preview' | 'chat_attachment' | 'attach_to_message'
export interface WorkflowImageSelection { connectionId: string; workflowId: string; source: string; fields: Record<string, string> }
export interface Settings { kind: MediaKind; step: Step; outputTarget: OutputTarget; workflowImages?: WorkflowImageSelection[] }
export interface Asset { id: string; url: string; mime_type: string; original_filename: string; owner_chat_id?: string | null }
export interface Result { imageId: string; mediaUrl: string; mediaType: MediaKind; mimeType: string; prompt: string; jobId?: string; chatId?: string; chatMessageId?: string; chatOutputTarget?: Exclude<OutputTarget, 'preview'>; attachToMessageId?: string; chatError?: string }
export interface Job {
  id: string; chatId: string; attachToMessageId?: string; recipeName: string; mode: MediaKind | 'sequence'
  phase: 'image' | 'video'; status: 'running' | 'cancelling' | 'cancelled' | 'complete' | 'failed'
  image?: Result; video?: Result; error?: string; startedAt: number
}
// Lumiverse uses clientJobId as the assetId of each native progress event.
export const drawerAssetId = (job: Pick<Job, 'id' | 'phase'>) => job.id + ':' + job.phase

export interface FieldControl { key: string; semantic: string; label: string; value: Scalar; options: string[]; inputImage: boolean; imageChoice: boolean }
export const emptyStep = (kind: MediaKind): Step => ({
  connectionId: '', workflowId: '', presetId: '', prompt: '', negativePrompt: '', fields: {},
  source: 'none', outputNodeId: '', bypassLoras: kind === 'video', timeoutSeconds: kind === 'video' ? 1800 : 300,
})
export const newRecipe = (id: string, name = 'New recipe'): Recipe => ({ id, name, image: emptyStep('image'), video: emptyStep('video') })

export function workflows(connection?: Connection): Workflow[] {
  const entries = connection?.metadata.comfyui_workflows
  if (Array.isArray(entries) && entries.length) return entries.filter((entry): entry is Workflow => !!entry?.id && !!entry?.config?.workflow_api_json)
  const config = connection?.metadata.comfyui as WorkflowConfig | undefined
  return config?.workflow_api_json ? [{ id: '__legacy__', name: 'Imported workflow', config }] : []
}

export type SceneSelection = Pick<Step, 'connectionId' | 'workflowId' | 'presetId'>
export interface SceneCatalog { catalog: Catalog; livingCast: LivingCastSettings[]; selection: SceneSelection | null; contextMessages?: number; canReadImages: boolean }

export function sceneWorkflow(connection?: Connection, preferredId?: string): Workflow | undefined {
  const list = workflows(connection).filter(w => w.config.field_mappings?.some(m => m.mappedAs === 'positive_prompt'))
  return list.find(w => w.id === preferredId)
    ?? list.find(w => w.id === connection?.metadata.comfyui_active_workflow_id) ?? list[0]
}

// A workflow ID belongs to its connection. Never transplant a saved ID to a
// fallback server, even when both happen to use the same ID (e.g. __legacy__).
export function sceneDefaults(catalog: Catalog, saved?: SceneSelection | null): SceneSelection {
  const { connections, presets } = catalog
  const preferred = connections.find(c => c.id === saved?.connectionId)
  const active = connections.find(c => c.id === catalog.activeConnectionId)
  const connection = [preferred, active, ...connections].find(c => sceneWorkflow(c)) ?? active ?? connections[0]
  const workflow = sceneWorkflow(connection, connection === preferred ? saved?.workflowId : undefined)
  const preset = presets.find(p => p.id === saved?.presetId) ?? presets.find(p => p.id === catalog.activeId) ?? presets[0]
  return {
    connectionId: connection?.id ?? '', workflowId: workflow?.id ?? '',
    // An explicitly selected Manual prompt is distinct from a missing preference.
    presetId: saved?.presetId === '' ? '' : preset?.id ?? '',
  }
}

export function supportsSourceImage(workflow?: Workflow): boolean {
  return workflow?.config.field_mappings.some((mapping) => {
    const node = workflow.config.workflow_api_json?.[mapping.nodeId]
    return mapping.mappedAs === 'init_image' && !!node?.inputs && Object.hasOwn(node.inputs, mapping.fieldName)
  }) ?? false
}

export function fieldControls(workflow?: Workflow, inputImages?: string[]): FieldControl[] {
  if (!workflow) return []
  // ImgGen permits a node input to be mapped both to a standard role and as
  // a custom field. Render it once, retaining the standard injection behavior.
  const customKeys = new Set(workflow.config.field_mappings.filter((mapping) => mapping.mappedAs === 'custom').map((mapping) => `${mapping.nodeId}:${mapping.fieldName}`))
  const unique = new Map<string, Mapping>()
  for (const mapping of workflow.config.field_mappings) {
    const key = `${mapping.nodeId}:${mapping.fieldName}`
    const previous = unique.get(key)
    if (!previous || (previous.mappedAs === 'custom' && mapping.mappedAs !== 'custom')) unique.set(key, mapping)
  }
  return [...unique.values()].filter((mapping) => !['positive_prompt', 'negative_prompt'].includes(mapping.mappedAs)).flatMap((mapping) => {
    // Initial-image mapping enables the source override; only an explicit
    // custom mapping enables a manual filename/path editor for that input.
    if (mapping.mappedAs === 'init_image' && !customKeys.has(`${mapping.nodeId}:${mapping.fieldName}`)) return []
    const node = workflow.config.workflow_api_json?.[mapping.nodeId]
    const value = node?.inputs[mapping.fieldName]
    if (!['string', 'number', 'boolean'].includes(typeof value)) return []
    const key = `${mapping.nodeId}:${mapping.fieldName}`
    const imageField = customKeys.has(key) && mapping.fieldName === 'image' && typeof value === 'string'
    const inputImage = imageField && node?.class_type === 'LoadImage'
    const options = (inputImage ? inputImages : undefined) ?? workflow.config.field_options?.[key] ?? []
    const imageChoice = imageField && (inputImage || options.length > 0)
    return [{ key, semantic: mapping.mappedAs, label: `${mapping.fieldName.replaceAll('_', ' ')} · ${node?._meta?.title || node?.class_type || mapping.nodeId} (${mapping.nodeId})`, value: value as Scalar, options, inputImage, imageChoice }]
  })
}

export function inputImageValues(workflow: Workflow | undefined, fields: Step['fields']): Record<string, string> {
  const files: Record<string, string> = {}
  for (const field of fieldControls(workflow)) {
    const value = fields[field.key]
    if (field.imageChoice && typeof value === 'string') files[field.key] = value
  }
  return files
}

export function normalizeRecipe(raw: unknown): Recipe {
  const r = raw as Partial<Recipe> | null
  if (!r || typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) throw new Error('Recipe needs an ID and name.')
  const normalizeStep = (raw: unknown, kind: MediaKind): Step => {
    const step = raw as Partial<Step> | null
    const result = emptyStep(kind)
    for (const key of ['connectionId', 'workflowId', 'presetId', 'prompt', 'negativePrompt', 'source', 'outputNodeId'] as const) {
      if (typeof step?.[key] === 'string') result[key] = step[key]!
    }
    result.bypassLoras = typeof step?.bypassLoras === 'boolean' ? step.bypassLoras : result.bypassLoras
    result.timeoutSeconds = Math.max(15, Math.min(3600, Number(step?.timeoutSeconds) || result.timeoutSeconds))
    for (const [key, value] of Object.entries(step?.fields ?? {})) {
      if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'string' || typeof value === 'boolean') result.fields[key] = value
    }
    return result
  }
  return { id: r.id, name: r.name.trim().slice(0, 100), image: normalizeStep(r.image, 'image'), video: normalizeStep(r.video, 'video') }
}

export const portraitFolder = 'LivingCast/portraits/'
export const isPortraitFile = (value: unknown): value is string => typeof value === 'string' && /^LivingCast\/portraits\/[a-f0-9]{64}(?: \(\d+\))?\.(?:png|jpe?g|webp)$/.test(value)

// Saved portraits belong to one review, never to the next subject or chat.
export function withoutPortraits<T extends { fields: Record<string, Scalar> }>(step: T): T {
  return { ...step, fields: Object.fromEntries(Object.entries(step.fields).filter(([, v]) => !isPortraitFile(v))) }
}

export function buildInput(step: Step, kind: MediaKind, catalog: Catalog, context: { chatId: string; jobId: string; sourceImageId?: string }) {
  const connection = catalog.connections.find((c) => c.id === step.connectionId)
  if (!connection || connection.provider !== 'comfyui') throw new Error('Choose an available ComfyUI connection.')
  const workflow = workflows(connection).find((w) => w.id === step.workflowId)
  if (!workflow) throw new Error(`Select a saved ${kind} workflow.`)
  const presetId = step.presetId || catalog.activeId
  if (presetId && !catalog.presets.some((p) => p.id === presetId)) throw new Error('Selected Main Preset is no longer available.')
  if (!presetId && !step.prompt.trim()) throw new Error('Select a Main Preset or enter a prompt override.')
  const mappings = workflow.config.field_mappings
  if (!mappings.some((m) => m.mappedAs === 'positive_prompt')) throw new Error('Map a positive prompt field in this workflow in ImgGen first.')
  const acceptsSource = supportsSourceImage(workflow)
  const sourceImageId = acceptsSource ? context.sourceImageId : undefined
  if (acceptsSource && step.source !== 'none' && !sourceImageId) throw new Error('Choose a source image or generate an image first.')
  const patch: Record<string, unknown> = { custom: {}, node_fields: {} }
  for (const field of fieldControls(workflow, connection.inputImages)) {
    if (field.semantic.startsWith('lora_') && !step.bypassLoras) continue
    if (field.semantic === 'init_image' && sourceImageId) continue
    const value = Object.hasOwn(step.fields, field.key) ? step.fields[field.key]! : field.value
    if (typeof value !== typeof field.value || (typeof value === 'number' && !Number.isFinite(value))) throw new Error(`Invalid value for ${field.label}.`)
    const portrait = field.inputImage && String(value).startsWith(portraitFolder)
    if (portrait && !connection.verifiedPortraits?.includes(String(value))) throw new Error('Portrait unavailable. Refresh Saved Portraits and choose another image.')
    if (!portrait && field.inputImage && connection.inputImages !== undefined && !field.options.length) throw new Error('ComfyUI has no input images. Add an image and refresh the list.')
    if (!portrait && field.options.length && !field.options.includes(String(value))) throw new Error(`Choose an available value for ${field.label}.`)
    if (field.semantic === 'custom') (patch.custom as Record<string, Scalar>)[field.key] = value
    else if (field.semantic === 'init_image') patch.init_image = value
    else (patch.node_fields as Record<string, Scalar>)[field.key] = value
  }
  return {
    chat_id: context.chatId, connection_id: connection.id, promptPresetId: presetId || undefined,
    prompt: step.prompt.trim() ? step.prompt : undefined,
    negativePrompt: step.negativePrompt.trim() ? step.negativePrompt : undefined,
    promptMode: presetId ? catalog.presets.find((p) => p.id === presetId)!.mode : 'custom' as const,
    source_image_id: sourceImageId, output_media_type: kind,
    output_node_id: step.outputNodeId || undefined, clientJobId: context.jobId,
    includeDataUrl: false, forceGeneration: true, generationTimeoutSeconds: step.timeoutSeconds,
    characterLora: step.bypassLoras ? { source: 'none' as const } : undefined,
    bypassActiveLoraPreset: step.bypassLoras,
    parameters: { workflow_id: workflow.id === '__legacy__' ? undefined : workflow.id, comfyui_field_values: patch },
  }
}

export function normalizeSettings(raw: unknown): Settings {
  const input = raw as Partial<Settings> | null
  if (input?.kind !== 'image' && input?.kind !== 'video') throw new Error('Choose image or video output.')
  const recipe = normalizeRecipe({ id: 'launcher', name: 'QuickGen', [input.kind]: input.step })
  const workflowImages: WorkflowImageSelection[] = []
  for (const entry of Array.isArray(input.workflowImages) ? input.workflowImages : []) {
    if (!entry || typeof entry.connectionId !== 'string' || !entry.connectionId || typeof entry.workflowId !== 'string' || !entry.workflowId) continue
    const fields = Object.fromEntries(Object.entries(entry.fields ?? {}).filter(([, value]) => typeof value === 'string'))
    const source = typeof entry.source === 'string' && entry.source ? entry.source : 'none'
    workflowImages.push({ connectionId: entry.connectionId, workflowId: entry.workflowId, source, fields })
  }
  return {
    kind: input.kind,
    step: recipe[input.kind],
    outputTarget: input.outputTarget === 'chat_attachment' || input.outputTarget === 'attach_to_message' ? input.outputTarget : 'preview',
    ...(workflowImages.length ? { workflowImages } : {}),
  }
}

/** Use the host's authenticated asset route, never HTML or URLs supplied by a client. */
export function chatContent(result: Result): string {
  const url = `/api/v1/images/${encodeURIComponent(result.imageId)}`
  return result.mediaType === 'video'
    ? `<video src="${url}" controls playsinline preload="metadata"></video>`
    : `<img src="${url}" alt="QuickGen image" />`
}

export function migrateSettings(legacy?: LegacySettings | null): Settings {
  const recipe = legacy?.recipes.find((entry) => entry.id === legacy.selectedId) ?? legacy?.recipes[0]
  const kind = recipe?.video.workflowId ? 'video' : recipe?.image.workflowId ? 'image' : 'video'
  return normalizeSettings({ kind, step: recipe?.[kind] ?? emptyStep(kind) })
}

// Only workflow preferences travel between portrait sessions. The subject is
// supplied by Living Cast for each review, even for two people with the same name.
export type PortraitSettings = Pick<Step, 'connectionId' | 'workflowId' | 'negativePrompt' | 'fields' | 'outputNodeId' | 'timeoutSeconds'> & { composition: string }
export interface PortraitCatalog { catalog: Catalog; preferences: PortraitSettings[]; canReadImages: boolean }
export const portraitComposition = 'Solo upper-body portrait, facing the camera, relaxed neutral expression, centered at eye level. Full head and shoulders in frame with room around the face, soft even lighting, plain background.'
export const portraitReferencePrompt = 'Create a portrait of the same person shown in the reference image. Preserve their identity, facial structure, facial features, eye color, skin tone, hairstyle, hair color, and distinctive characteristics. Maintain a faithful resemblance to the reference image.'
export const portraitNegative = 'multiple people, cropped head, obstructed face, text, watermark'

export function portraitInput(raw: unknown, catalog: Catalog, chatId: string, jobId: string, scene = false) {
  const { step } = normalizeSettings({ kind: 'image', step: raw })
  const composition = (raw as Partial<PortraitSettings>)?.composition
  if (typeof composition !== 'string' || !step.prompt.trim()) throw new Error(scene ? 'Enter a positive scene prompt.' : 'Enter a positive prompt for this portrait.')
  // Native generation still expands macros in custom prompts. Keep the
  // reviewed description literal, including when it came from tracked text.
  if (/\{\{|<(?:user|char|bot)>/i.test([step.prompt, composition, step.negativePrompt].join('\n'))) {
    throw new Error(scene ? 'Replace live macros with plain text before generating the scene.' : 'Replace macros with plain text before generating a portrait.')
  }
  const { connectionId, workflowId, outputNodeId, timeoutSeconds } = step
  const connection = catalog.connections.find(c => c.id === connectionId)
  const workflow = workflows(connection).find(w => w.id === workflowId)
  const sourceImageId = step.source === 'none' ? undefined : step.source
  if (sourceImageId !== undefined && (!sourceImageId || sourceImageId === 'last' || !supportsSourceImage(workflow))) {
    throw new Error('Choose a workflow with a mapped initial image and select a valid reference.')
  }
  const negativePrompt = workflow?.config.field_mappings.some(m => m.mappedAs === 'negative_prompt') ? step.negativePrompt : ''
  if (outputNodeId && !Object.hasOwn(workflow?.config.workflow_api_json ?? {}, outputNodeId)) {
    throw new Error('Choose an available output node.')
  }
  const fields = Object.fromEntries(fieldControls(workflow, connection?.inputImages)
    .filter(field => Object.hasOwn(step.fields, field.key))
    .map(field => [field.key, step.fields[field.key]]))
  const preferences: PortraitSettings = { connectionId, workflowId, negativePrompt, outputNodeId, timeoutSeconds, fields, composition }
  const input = buildInput({
    ...step, presetId: '', bypassLoras: true,
    prompt: [composition.trim(), step.prompt.trim()].filter(Boolean).join('\n'),
  }, 'image', { ...catalog, activeId: null }, { chatId, jobId, sourceImageId })
  return {
    preferences,
    input: {
      ...input, skipParse: true, negativePrompt,
      parameters: {
        ...input.parameters, negativePrompt, referenceImages: [], resolvedSourceImages: [],
        // Preserve an explicit blank even when the workflow embeds its own negative text.
        comfyui_field_values: { ...input.parameters.comfyui_field_values, negative_prompt: negativePrompt },
        includeCharacterAvatar: false, includePersonaAvatar: false,
      },
    },
  }
}
