import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { control, el, runOptions, select, workflowFields, workflowSelectors } from './controls'
import { emptyStep, hasLiveMacro, sceneDefaults, sceneWorkflow, workflows, type Asset, type SceneCatalog } from './model'
import { livingCastControl } from './living-cast-control'
import { scenePortraits } from './scene-portraits'
import { sceneGuidance, sceneReferences } from './scene-references'
import { inputGallery } from './input-gallery'
import { imagePicker } from './image-picker'
import { generationDialog } from './generation-dialog'
import { generationProgress } from './progress'
import { portraitFiles, type Assignment, type Request } from './portrait-files'

const channel = 'quick_gen:scene:'
interface Source {
  swipeId: number; swipeCount?: number; availableContext?: number
  text: string; visual: string; warning: string; tracked: boolean
  characters: { id: string; name: string }[]
}
interface Event {
  version: number; requester: string; requestId: string; chatId: string; source: Source
  actionId: string; data: unknown; error?: string
}
const fromSCE = (e: Event) => e?.version === 1 && e.requester === 'story_continuity_engine'
function details(title: string, content: string | HTMLTextAreaElement, open = false) {
  const group = el('details', '', 'qg-scene-info')
  group.open = open
  const body = typeof content === 'string' ? el('div', content) : content
  if (typeof content !== 'string') content.setAttribute('aria-label', title)
  group.append(el('summary', title), body)
  return group
}

function selectedReply(source: Source) {
  const group = details('Selected reply', source.text)
  const summary = group.querySelector('summary')!
  const { swipeId, swipeCount } = source
  if (swipeCount && swipeCount > 1 && swipeId >= 0 && swipeId < swipeCount) {
    summary.append(el('small', `Swipe ${swipeId + 1} of ${swipeCount}`, 'qg-reply-swipe'))
  }
  const line = source.text.trim().replace(/\s+/g, ' ')
  const preview = Array.from(line).slice(0, 120).join('')
  summary.append(el('span', preview + (preview.length < line.length ? '…' : ''), 'qg-reply-snippet'))
  return group
}

function contextHint(limit: number, available?: number) {
  if (limit === 1) return 'Includes only this reply.'
  const prior = limit - 1
  // Older SCE builds do not report how many messages precede this reply.
  if (!available) return `Includes this reply and up to ${prior} preceding ${prior === 1 ? 'message' : 'messages'}.`
  if (available === 1) return 'Only this reply is available.'
  if (available < limit) return `Only ${available} messages are available, including this reply.`
  if (prior === 1) return 'Includes this reply and the preceding message.'
  return `Includes this reply and the ${prior} preceding messages.`
}

export function sceneDialog(ctx: SpindleFrontendContext, request: Request, uid: () => string) {
  let enabled = false
  let active: { chatId: string; cardId: string | null; requestId: string; close: () => void } | undefined
  const inChat = (session: { chatId: string; cardId: string | null }) => {
    const chat = ctx.getActiveChat()
    return chat.chatId === session.chatId && chat.characterId === session.cardId
  }
  const emit = (event: string, data: object) => ctx.events.emit?.(channel + event, { version: 1, provider: 'quick_gen', ...data })
  function open(event: Event) {
    if (!fromSCE(event) || !event.source || !Array.isArray(event.source.characters) || !event.requestId) return
    const { chatId, requestId, source } = event
    const reply = (status: string, error?: string) => emit('result', { chatId, requestId, status, error })
    // The active Lumiverse card owns the preferences, even if a different NPC
    // is chosen as the reference subject for this particular scene.
    const { characterId: cardId, chatId: activeChatId } = ctx.getActiveChat()
    if (!enabled || active || !chatId || chatId !== activeChatId) return reply('error', 'Reopen Scene in the active chat.')
    const session = { chatId, cardId, requestId, close: () => dialog.close() }
    const current = () => active === session && inChat(session)
    const pending = new Map<string, (response: Pick<Event, 'data' | 'error'>) => void>()
    function action<T>(action: string, data: object = {}): Promise<T> {
      const actionId = uid()
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => pending.get(actionId)?.({ data: null, error: 'SCE did not respond. Reopen Scene.' }), action === 'prompt' ? 305000 : 25000)
        pending.set(actionId, response => {
          clearTimeout(timer)
          pending.delete(actionId)
          if (response.error) reject(new Error(response.error))
          else resolve(response.data as T)
        })
        emit('action', { requestId, chatId, actionId, action, ...data })
      })
    }
    const offResponse = ctx.events.on(channel + 'response', value => {
      const response = value as Event
      if (current() && fromSCE(response) && response.requestId === requestId && response.chatId === chatId) pending.get(response.actionId)?.(response)
    })
    const root = el('div', '', 'qg qg-portrait qg-scene')
    const form = el('fieldset')
    const status = el('div', 'Loading workflows…', 'qg-status')
    const actions = el('div', '', 'qg-actions')
    const preview = el('div', '', 'qg-scene-preview')
    const cancel = el('button', 'Cancel')
    const generate = el('button', 'Generate Image', 'qg-primary')
    generate.disabled = true
    actions.append(cancel, generate)
    root.append(form, status, preview, actions)
    const message = (text: string, error = false) => {
      status.setAttribute('role', error ? 'alert' : 'status')
      status.textContent = text
      status.hidden = !text
    }
    const failed = (reason: unknown) => { if (current()) message(reason instanceof Error ? reason.message : String(reason), true) }
    const progress = generationProgress(ctx)
    const gallery = inputGallery(ctx, request, failed)
    let update = () => {}
    const picker = imagePicker(ctx, uid, imageId => request<Asset>('qg_source_image', { imageId }), () => update())
    let jobId = ''
    let busy = false
    function stop() {
      progress.clear()
      if (jobId) void request('qg_scene_cancel', { jobId }).catch(() => {})
      jobId = ''
    }
    function onDismiss() {
      if (active !== session) return
      active = undefined
      stop()
      offResponse()
      for (const finish of pending.values()) finish({ data: null, error: 'Scene closed.' })
      gallery.close()
      picker.destroy()
      reply('closed')
    }
    const dialog = generationDialog(ctx, { title: 'QuickGen · Scene', maxHeight: 850, root, status, onDismiss })
    try { dialog.open() }
    catch (reason) { offResponse(); picker.destroy(); reply('error', String(reason)); return }
    active = session
    cancel.onclick = session.close
    reply('opened')
    picker.probe()
    const step = { ...emptyStep('image'), bypassLoras: true }
    let data: SceneCatalog
    const preferenceHint = el('small', '', 'qg-scene-preferences')
    preferenceHint.setAttribute('role', 'status')
    let saveRevision = 0
    async function remember(contextOnly = false) {
      if (!current() || !cardId) return
      const revision = ++saveRevision
      const { connectionId, workflowId, presetId } = step
      const connection = data.catalog.connections.find(c => c.id === connectionId)
      const workflow = workflows(connection).find(w => w.id === workflowId)
      if (!contextOnly && !workflow?.config.field_mappings.some(m => m.mappedAs === 'positive_prompt')) {
        preferenceHint.textContent = 'Select a compatible workflow to save these choices.'
        return
      }
      preferenceHint.textContent = 'Saving choices for this character…'
      try {
        await request('qg_scene_save', contextOnly ? { cardId, contextMessages: limit } : { cardId, selection: { connectionId, workflowId, presetId } })
        if (current() && saveRevision === revision) preferenceHint.textContent = contextOnly
          ? 'Context message count saved for this character.' : 'Connection, workflow and preset saved for this character.'
      } catch {
        if (current() && saveRevision === revision) preferenceHint.textContent = 'Could not save these choices. You can still use them in this scene.'
      }
    }
    let asset: Asset | undefined
    let fieldsOpen: boolean | undefined
    let referencesOpen = true
    const portraits = scenePortraits(step, request, (characterId, origin) =>
      action<Assignment | null>('assignment', { characterId, origin }))
    const livingControls = new Map<string, ReturnType<typeof livingCastControl>>()
    const subjectsByInput = new Map<string, string>()
    const cast = new Set(source.characters.map(c => c.id))
    let limit = source.tracked ? 3 : 1
    let includeVisual = source.tracked
    let confirmed = source.tracked
    let guide = true
    let dirty = false
    // Retain the disclosure elements across workflow, preset and reference changes.
    const excerpt = selectedReply(source)
    const directions = el('textarea')
    directions.placeholder = 'Framing, camera angle, lighting…'
    const instructions = details('Additional instructions', directions)
    const positive = el('textarea')
    positive.rows = 5
    positive.placeholder = 'Generate a draft or enter your own image prompt.'
    positive.oninput = () => { step.prompt = positive.value; dirty = true; update() }
    const negative = el('textarea')
    negative.oninput = () => { step.negativePrompt = negative.value; dirty = true; update() }
    const positiveGroup = details('Positive prompt', positive, true)
    const negativeGroup = details('Negative prompt', negative)
    const macroWarning = el('p', '', 'qg-scene-macro-warning')
    macroWarning.setAttribute('role', 'status')
    macroWarning.hidden = true
    const build = el('button', 'Generate Prompt', 'qg-outline')
    const controls = el('div', '', 'qg-reference-buttons')
    controls.append(build)
    function checkbox(label: string, checked: boolean, set: (v: boolean) => void) {
      const wrapper = el('label', '', 'qg-check')
      const box = el('input')
      box.type = 'checkbox'
      box.checked = checked
      box.onchange = () => { set(box.checked); update() }
      wrapper.append(box, document.createTextNode(label))
      return wrapper
    }
    async function run(label: string, task: () => Promise<void>, generation?: 'scene' | 'prompt') {
      if (busy || !current()) return
      busy = true
      cancel.textContent = 'Cancel'
      update()
      message(label)
      try {
        if (generation) dialog.start(generation)
        await task()
      } catch (error) {
        stop()
        failed(error)
      } finally {
        busy = false
        if (current()) {
          if (generation) dialog.finish()
          cancel.textContent = preview.childElementCount ? 'Close' : 'Cancel'
          update()
          if (generation === 'prompt') positive.focus()
          if (generation === 'scene') {
            generate.focus()
            preview.querySelector('img')?.scrollIntoView?.({ block: 'nearest' })
          }
        }
      }
    }
    function choose(connectionId: string, workflowId: string) {
      Object.assign(step, { connectionId, workflowId, fields: {}, source: 'none', outputNodeId: '' })
      if (!workflowId) {
        const connection = data.catalog.connections.find(c => c.id === connectionId)
        step.workflowId = sceneWorkflow(connection)?.id ?? ''
      }
      asset = undefined
      fieldsOpen = undefined
      subjectsByInput.clear()
      portraits.reset()
      referencesOpen = true
      render()
      void remember()
    }
    function render() {
      gallery.close()
      form.replaceChildren()
      const { catalog } = data
      const connection = catalog.connections.find(c => c.id === step.connectionId)
      const workflow = workflows(connection).find(w => w.id === step.workflowId)
      const preset = catalog.presets.find(p => p.id === step.presetId)
      const selectors = el('div', '', 'qg-pair')
      workflowSelectors(selectors, step, catalog, choose)
      form.append(selectors, control('Main Preset', select([{ value: '', label: 'Manual prompt' },
        ...catalog.presets.map(p => ({ value: p.id, label: p.name }))], step.presetId, id => {
        step.presetId = id
        if (!dirty) {
          step.prompt = ''
          step.negativePrompt = catalog.presets.find(p => p.id === id)?.negativePrompt ?? ''
        }
        render()
        void remember()
      })))
      form.append(preferenceHint)
      if (preset) form.append(details('View preset instructions', preset.prompt || 'Empty preset'))
      form.append(excerpt)
      if (source.warning) form.append(el('p', source.warning))
      if (source.tracked) {
        const hint = el('small', contextHint(limit, source.availableContext), 'qg-context-hint')
        hint.setAttribute('role', 'status')
        const context = control('Context messages', select(
          [1,2,3,4,5,6,7,8,9,10].map(n => ({ value: String(n), label: String(n) })), String(limit),
          v => {
            limit = Number(v)
            hint.textContent = contextHint(limit, source.availableContext)
            void remember(true)
          },
        ))
        context.className = 'qg-scene-context'
        form.append(context, hint)
        form.append(checkbox('Include tracked scene details', includeVisual, v => { includeVisual = v }))
        const subjects = el('div', '', 'qg-reference-buttons')
        for (const c of source.characters) subjects.append(checkbox(c.name, cast.has(c.id), selected => {
          if (selected) {
            cast.add(c.id)
            if (source.characters.length === 1 && subjectsByInput.size === 1) subjectsByInput.clear()
          } else cast.delete(c.id)
          render()
        }))
        form.append(subjects, details('Tracked scene details', source.visual))
      } else form.append(checkbox('Use this message only', confirmed, v => { confirmed = v }))

      const mapped = workflowFields(step, connection, workflow, changed => { if (changed) render() }, gallery, true)
      mapped.fields.open = fieldsOpen ?? false
      mapped.fields.ontoggle = () => { if (mapped.fields.isConnected) fieldsOpen = mapped.fields.open }
      const references = sceneReferences(workflow, mapped.imageRows, subjectsByInput, cast)
      let living
      if (connection && mapped.imageRows.length && connection.canPreviewInputs !== false) {
        living = livingControls.get(connection.id)
        if (!living) {
          const saved = data.livingCast.find(s => s.connectionId === connection.id)
          living = livingCastControl(connection, saved, request, () => {
            portraits.refresh()
            render()
          }, () => run('Refreshing portraits…', async () => {
            await request('qg_saved_portraits', { connectionId: connection.id, workflowId: step.workflowId })
            if (current()) { portraits.refresh(); render() }
          }))
          livingControls.set(connection.id, living)
        }
      }
      portraits.beginRender(living?.origins() ?? [])
      let browser: HTMLButtonElement | undefined
      const hint = el('small')
      if (references.length && connection && workflow) {
        const section = el('details', '', 'qg-scene-references')
        section.open = referencesOpen
        section.ontoggle = () => { if (section.isConnected) referencesOpen = section.open }
        section.append(el('summary', 'Reference images · ' + references.length))
        if (living) section.append(living.root)
        const people = source.characters.filter(c => cast.has(c.id))
        for (const [index, ref] of references.entries()) {
          const card = el('div', '', 'qg-scene-slot')
          const title = 'Reference ' + (index + 1)
          card.setAttribute('role', 'group')
          card.setAttribute('aria-label', title)
          const header = el('div', '', 'qg-slot-heading')
          const heading = el('strong', title)
          header.append(heading)
          if (source.characters.length === 1 && references.length === 1 && ref.characterId) header.append(el('span', people[0].name))
          else if (people.length) {
            const subject = select([{ value: '', label: 'No character' }, ...people.map(c => ({ value: c.id, label: c.name }))],
              ref.characterId, id => { subjectsByInput.set(ref.key, id); render() })
            subject.querySelector('select')!.setAttribute('aria-label', title + ' character')
            header.append(control('Character', subject))
          }
          card.append(header)
          if (ref.browser) {
            const bar = el('div', '', 'qg-reference-row')
            browser = el('button', 'Image Browser', 'qg-outline')
            browser.onclick = async () => {
              try {
                const result = await picker.pick(step.source)
                if (result && current()) { asset = result; step.source = result.id; render() }
              } catch (e) { failed(e) }
            }
            if (asset) {
              const img = el('img')
              img.src = '/api/v1/images/' + encodeURIComponent(asset.id) + '?size=sm'
              img.alt = 'Image Browser reference'
              const clear = el('button', 'Clear')
              clear.onclick = () => {
                portraits.clear(ref.key, ref.characterId)
                step.source = 'none'
                asset = undefined
                render()
              }
              bar.append(img, clear)
            }
            bar.append(browser, hint)
            card.append(bar)
          }
          if (ref.row) {
            const { group } = ref.row
            const override = ref.browser && !!asset
            if (override) {
              group.querySelector<HTMLElement>('.qg-load-image')!.hidden = true
              heading.textContent = title + ' · ' + ref.row.field.label
            }
            const portrait = portraits.reference(connection, ref.key, ref.characterId, override, () => {
              if (ref.browser) { step.source = 'none'; asset = undefined }
              render()
            }, () => update())
            portraitFiles(step, connection, [ref.row], gallery, request, () => {
              if (!Object.hasOwn(step.fields, ref.key)) portraits.clear(ref.key, ref.characterId)
              if (step.source === 'none') asset = undefined
              render()
            }, portrait)
            card.append(group)
          }
          section.append(card)
        }
        if (mapped.imageRows.length) {
          const refresh = el('button', 'Refresh ComfyUI images', 'qg-outline')
          refresh.onclick = () => run('Refreshing images…', async () => {
            connection.inputImages = await request<string[]>('qg_refresh_input_images', { connectionId: connection.id, workflowId: workflow.id }, 40000)
            if (current()) { portraits.refresh(); render() }
          })
          section.append(refresh)
        }
        section.append(checkbox('Use references for identity and the scene for clothing and pose', guide, v => { guide = v }))
        form.append(section)
      }
      if (preset?.mode === 'parsed_custom') form.append(instructions)
      build.textContent = preset?.mode === 'custom' ? 'Apply Prompt' : 'Generate Prompt'
      controls.hidden = !preset
      if (preset && !preset.prompt?.trim()) form.append(el('p', 'This preset has no instructions. Choose another or enter a manual prompt.'))
      positive.value = step.prompt
      form.append(controls, positiveGroup)
      const hasNegativePrompt = workflow?.config.field_mappings.some(m => m.mappedAs === 'negative_prompt')
      if (hasNegativePrompt) {
        negative.value = step.negativePrompt
        form.append(negativeGroup)
      }
      form.append(macroWarning)
      const options = el('details')
      options.append(el('summary', 'Run options'))
      runOptions(options, step, 'image', workflow, () => {})
      if (mapped.count) form.append(mapped.fields)
      form.append(options)
      const problem = !workflow ? 'Choose a saved ComfyUI workflow.' : !workflow.config.field_mappings.some(m => m.mappedAs === 'positive_prompt') ? 'Map a positive prompt in ImgGen.' : ''
      message(problem || (step.prompt ? 'Review the draft before generating. Changes to scene inputs require a new prompt.' : 'Preview only · The original reply stays unchanged.'), !!problem)
      update = () => {
        form.disabled = busy || picker.busy
        generate.disabled = portraits.pending || !!problem || !confirmed || !step.prompt.trim() || form.disabled
        build.disabled = portraits.pending || !confirmed || !preset?.prompt?.trim() || form.disabled
        const fieldsWithMacros = [
          hasLiveMacro(step.prompt) && 'Positive prompt',
          hasNegativePrompt && hasLiveMacro(step.negativePrompt) && 'Negative prompt',
        ].filter(Boolean)
        const warning = fieldsWithMacros.length
          ? 'Live macros in ' + fieldsWithMacros.join(' and ') + ' may expand during image generation.'
          : ''
        if (macroWarning.textContent !== warning) macroWarning.textContent = warning
        macroWarning.hidden = !warning
        if (browser) {
          picker.update(browser, hint)
          if (!data.canReadImages) { browser.disabled = true; hint.textContent = 'Grant QuickGen Images permission.' }
          else if (!browser.disabled && asset) hint.textContent = asset.original_filename
          else if (!browser.disabled && mapped.imageRows.some(r => r.field.semantic === 'init_image')) hint.textContent = 'Choose a library image to replace the ComfyUI input below.'
        }
      }
      update()
      build.onclick = () => run(preset?.mode === 'custom' ? 'Resolving preset…' : 'Generating prompt with SCE…', async () => {
        const result = await action<{ prompt: string; negativePrompt: string }>('prompt', { input: {
          instructions: preset?.prompt, negativePrompt: preset?.negativePrompt, mode: preset?.mode,
          characterIds: [...cast], limit, includeVisual, messageOnly: !source.tracked,
          ...sceneGuidance(references, portraits.selection(), source.characters, guide, preset?.mode === 'parsed_custom' ? directions.value : ''),
        } })
        if (!current()) return
        positive.value = step.prompt = result.prompt
        positiveGroup.open = true
        negative.value = step.negativePrompt = result.negativePrompt
        dirty = false
        message('Review the prompt before generating your preview.')
      }, preset?.mode === 'custom' ? undefined : 'prompt')
    }

    generate.onclick = () => {
      for (const input of form.querySelectorAll<HTMLInputElement>('input')) {
        if (!input.checkValidity()) {
          const group = input.closest('details')
          if (group) group.open = true
          input.reportValidity()
          return
        }
      }
      void run('Checking selected reply…', async () => {
        await action('check')
        if (!current()) return
        jobId = uid()
        message('Generating scene…')
        progress.show(status, jobId, chatId)
        const result = await request<{ imageId: string }>('qg_scene_generate', { jobId, chatId, selection: { ...portraits.selection(), composition: '' } }, (step.timeoutSeconds + 60) * 1000)
        if (!current()) return
        progress.clear()
        const completed = jobId
        jobId = ''
        const img = el('img')
        img.alt = 'Generated scene'
        img.src = '/api/v1/images/' + encodeURIComponent(result.imageId)
        const save = el('a', 'Save image')
        save.href = img.src
        save.download = 'scene-' + result.imageId
        const insert = el('button', 'Insert into chat')
        insert.onclick = () => run('Inserting…', async () => {
          if (!(await ctx.permissions.getGranted()).includes('chat_mutation') && !(await ctx.permissions.request(['chat_mutation'])).includes('chat_mutation')) throw new Error('Grant Chat Mutation permission to insert.')
          if (!current()) return
          await request('qg_scene_insert', { jobId: completed, chatId })
          insert.disabled = true
          message('Inserted as a new message.')
        })
        preview.replaceChildren(img, save, insert)
        message('Preview saved to Lumiverse. Insert adds a new message at the end of this chat.')
        generate.textContent = 'Regenerate'
      }, 'scene')
    }
    void request<SceneCatalog>('qg_scene_catalog', { cardId }).then(result => {
      if (!current()) return
      data = result
      const { catalog, selection } = data
      if (source.tracked) limit = data.contextMessages ?? 3
      Object.assign(step, sceneDefaults(catalog, selection))
      step.negativePrompt = catalog.presets.find(p => p.id === step.presetId)?.negativePrompt ?? ''
      preferenceHint.textContent = !cardId ? 'No active character card. Choices apply to this scene only.'
        : !selection ? 'Connection, workflow, preset and context count are saved for this character.'
        : selection.connectionId !== step.connectionId || selection.workflowId !== step.workflowId || selection.presetId !== step.presetId
          ? 'Some saved choices are unavailable. Review the replacements before generating.'
          : 'Using this character’s saved connection, workflow and preset.'
      render()
    }).catch(failed)
  }
  const off = [
    ctx.events.on(channel + 'probe', () => emit('availability', { available: enabled })),
    ctx.events.on(channel + 'request', event => open(event as Event)),
    ctx.events.on(channel + 'cancel', event => {
      const m = event as Event
      if (fromSCE(m) && active && m.requestId === active.requestId && m.chatId === active.chatId) active.close()
    }),
    ctx.events.on('SPINDLE_EXTENSION_UNLOADED', e => { if ((e as { identifier?: string })?.identifier === 'story_continuity_engine') active?.close() }),
  ]
  return {
    ready(value: boolean) { enabled = value && !!ctx.ui.showModal },
    chatChanged() { if (active && !inChat(active)) active.close() },
    destroy() { active?.close(); off.forEach(remove => remove?.()) },
  }
}
