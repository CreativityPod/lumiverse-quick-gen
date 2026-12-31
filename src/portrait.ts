import { portraitFiles, type Assignment } from './portrait-files'
import { isPortraitFile } from './model'
import { inputGallery } from './input-gallery'
import { imagePicker } from './image-picker'
import { generationProgress } from './progress'
import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { control, defaultSelection, el, runOptions, workflowFields, workflowSelectors } from './controls'
import { emptyStep, fieldControls, portraitComposition, portraitNegative, portraitReferencePrompt, supportsSourceImage, workflows, type Asset, type PortraitCatalog, type Step } from './model'

const channel = 'quick_gen:portrait:'
const requester = 'story_continuity_engine'
interface PortraitRequest {
  version: number
  requester: string
  requestId: string
  chatId: string
  name: string
  prompt: string
  assignment?: Assignment
  editedPrompt?: string
  reference?: { imageId?: string; files?: Record<string, string>; prompt: string; connectionId: string; workflowId: string }
}
type Request = <T>(type: string, payload?: Record<string, unknown>, timeout?: number) => Promise<T>

export function portraitDialog(ctx: SpindleFrontendContext, request: Request, uid: () => string) {
  let active: { id: string; chatId: string; close: () => void } | undefined
  let disposed = false
  let availability = 'loading'

  function emit(event: string, data: object) {
    try { ctx.events.emit?.(channel + event, { version: 1, provider: 'quick_gen', ...data }) }
    catch (error) { if (!disposed) throw error }
  }
  function announce() {
    emit('availability', { requesters: [requester], available: !availability, reason: availability })
  }
  function open(payload: unknown) {
    const incoming = payload as PortraitRequest
    if (disposed || incoming?.version !== 1 || incoming.requester !== requester ||
      typeof incoming.requestId !== 'string' || !incoming.requestId || incoming.requestId.length > 256 ||
      typeof incoming.name !== 'string' || typeof incoming.prompt !== 'string') return
    const { chatId, requestId, name, prompt } = incoming
    const reply = (status: string, extra = {}) => emit('result', { requester, requestId, chatId, status, ...extra })
    if (active || availability || !chatId || ctx.getActiveChat().chatId !== chatId) {
      reply('error', { error: active ? 'Close the current portrait review first.' : 'Reopen Living Cast in the active chat.' })
      return
    }

    let modal: ReturnType<typeof ctx.ui.showModal>
    const root = el('div', '', 'qg qg-portrait')
    const form = el('fieldset')
    const status = el('div', 'Loading saved ComfyUI workflows…', 'qg-status')
    status.setAttribute('role', 'status')
    const actions = el('div', '', 'qg-actions')
    const cancel = el('button', 'Cancel')
    const generate = el('button', 'Generate image', 'qg-primary')
    cancel.type = generate.type = 'button'
    generate.disabled = true
    actions.append(cancel, generate)
    root.append(form, status, actions)

    let jobId: string | undefined
    let loading = true
    let data: PortraitCatalog
    let step: Step
    let composition = portraitComposition
    let description = typeof incoming.editedPrompt === 'string' ? incoming.editedPrompt : prompt
    const restored = incoming.reference
    let referenceId = typeof restored?.imageId === 'string' ? restored.imageId : ''
    let referencePrompt = typeof restored?.prompt === 'string' ? restored.prompt : portraitReferencePrompt
    let reference: Asset | undefined
    let updatePicker = () => {}
    let referenceMode = false
    const positiveText = () => referenceMode ? referencePrompt : description
    const gallery = inputGallery(ctx, request, failed)
    const drafts = new Map<string, { step: Step; composition: string }>()
    const key = (value: Step) => JSON.stringify([value.connectionId, value.workflowId])
    const current = () => active === session && !disposed && ctx.getActiveChat().chatId === chatId
    const session = { id: requestId, chatId, close: () => modal.dismiss() }
    const progress = generationProgress(ctx)
    function stopJob() {
      progress.clear()
      if (jobId) void request('qg_portrait_cancel', { jobId }).catch(() => {})
      jobId = undefined
    }
    // Lumiverse fixes backdrop and native close behavior at creation time.
    // Move the same content to a persistent modal only while a job runs.
    function mount(running: boolean) {
      const previous = modal
      const next = ctx.ui.showModal({
        title: 'QuickGen · Portrait — ' + name, width: running ? 460 : 680,
        maxHeight: 820, persistent: running,
      })
      modal = next
      next.onDismiss(() => {
        if (modal !== next || active !== session) return
        active = undefined
        gallery.close()
        picker.destroy()
        stopJob()
        reply('cancelled')
      })
      next.root.append(root)
      previous?.dismiss()
    }
    const lookup = (imageId: unknown) => request<Asset>('qg_source_image', { imageId })
    const picker = imagePicker(ctx, uid, lookup, () => { if (current()) updatePicker() })
    try { mount(false) }
    catch (reason) { picker.destroy(); reply('error', { error: String(reason) }); return }
    active = session
    picker.probe()
    cancel.onclick = session.close

    const close = el('button', '×', 'qg-portrait-close')
    close.setAttribute('aria-label', 'Close portrait generation')
    const stop = el('button', 'Cancel generation')
    const confirm = el('button', 'Cancel generation', 'qg-danger')
    const resume = el('button', 'Continue generating', 'qg-primary')
    const question = el('div', '', 'qg-cancel-question')
    question.setAttribute('role', 'alert')
    question.append(el('strong', 'Cancel portrait generation?'),
      el('p', 'Closing this window will request cancellation of the current portrait.'))
    function showProgress(asking: boolean) {
      if (!jobId || !current()) return
      if (asking) {
        root.replaceChildren(status, question, actions)
        actions.replaceChildren(confirm, resume)
        resume.focus()
      } else {
        root.replaceChildren(close, status, actions)
        actions.replaceChildren(stop)
        stop.focus()
      }
    }
    close.onclick = stop.onclick = () => showProgress(true)
    resume.onclick = () => showProgress(false)
    confirm.onclick = () => { if (jobId && current() && root.contains(confirm)) session.close() }
    root.onkeydown = event => {
      if (!jobId || !current()) return
      const asking = root.contains(question)
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) showProgress(!asking)
      } else if (event.key === 'Tab') {
        // Both progress and confirmation have just two available controls.
        event.preventDefault()
        const [first, second] = asking ? [confirm, resume] : [close, stop]
        if (event.target === first) second.focus()
        else first.focus()
      }
    }
    reply('opened')
    cancel.focus()

    function message(text: string, error = false) {
      status.setAttribute('role', error ? 'alert' : 'status')
      status.textContent = text
      status.hidden = !text
    }
    function failed(reason: unknown) {
      if (current()) message(reason instanceof Error ? reason.message : String(reason), true)
    }
    function choose(connectionId: string, workflowId: string) {
      picker.cancel()
      if (step) drafts.set(key(step), { step, composition })
      const next = { ...emptyStep('image'), connectionId, workflowId, bypassLoras: true, negativePrompt: portraitNegative }
      defaultSelection(next, data.catalog)
      const draft = drafts.get(key(next))
      const saved = data.preferences.find(p => p.connectionId === next.connectionId && p.workflowId === next.workflowId)
      step = draft?.step ?? { ...next, ...saved, fields: { ...saved?.fields } }
      if (!draft && restored?.connectionId === step.connectionId && restored.workflowId === step.workflowId) {
        for (const [k, v] of Object.entries(restored.files ?? {})) if (isPortraitFile(v)) step.fields[k] = v
      }
      composition = draft?.composition ?? saved?.composition ?? portraitComposition
      render()
    }

    function render() {
      gallery.close()
      form.replaceChildren()
      const { catalog } = data
      const connection = catalog.connections.find(c => c.id === step.connectionId)
      const workflow = workflows(connection).find(w => w.id === step.workflowId)
      const selectors = el('div', '', 'qg-pair')
      workflowSelectors(selectors, step, catalog, choose)
      form.append(selectors)

      const acceptsSource = supportsSourceImage(workflow)
      const usingReference = acceptsSource && !!referenceId
      step.source = usingReference ? referenceId : 'none'
      const positive = el('textarea')
      positive.rows = 4
      const reset = el('button')
      reset.type = 'button'
      const promptControl = control('', positive)
      const imageFields = fieldControls(workflow, connection?.inputImages).filter(field => field.inputImage)
      function syncPrompt() {
        // A ComfyUI filename stays in its own node. Only a library image
        // becomes a source override, even though both use the same draft.
        referenceMode = usingReference || imageFields.some(field => {
          const value = step.fields[field.key] ?? field.value
          if (typeof value !== 'string' || !value.trim()) return false
          if (isPortraitFile(value)) return true
          if (connection?.inputImages !== undefined || field.options.length) return field.options.includes(value)
          return true
        })
        positive.value = positiveText()
        positive.placeholder = referenceMode ? 'Describe how to use the reference image.' : 'Enter visible character details to generate a portrait.'
        promptControl.firstElementChild!.textContent = referenceMode ? 'Positive prompt · reference' : 'Positive prompt · character'
        reset.textContent = referenceMode ? 'Reset to default' : 'Reset from SCE'
      }
      function editPrompt(value: string) {
        if (referenceMode) referencePrompt = value
        else description = value
        validate()
      }
      positive.oninput = () => editPrompt(positive.value)
      reset.onclick = () => {
        positive.value = referenceMode ? portraitReferencePrompt : prompt
        editPrompt(positive.value)
        positive.focus()
      }
      syncPrompt()
      form.append(reset, promptControl)
      const framing = el('textarea')
      framing.value = composition
      framing.oninput = () => { composition = framing.value }
      const negative = el('textarea')
      negative.disabled = !workflow?.config.field_mappings.some(m => m.mappedAs === 'negative_prompt')
      negative.value = negative.disabled ? '' : step.negativePrompt
      negative.placeholder = negative.disabled ? 'No negative prompt mapping in this workflow.' : ''
      negative.oninput = () => { step.negativePrompt = negative.value }
      form.append(control('Composition · added before the positive prompt', framing), control('Negative prompt', negative))

      updatePicker = () => {}
      if (acceptsSource) {
        const section = el('section', '', 'qg-reference')
        section.setAttribute('aria-label', 'Reference image')
        section.append(el('span', 'Reference image'))
        const row = el('div', '', 'qg-reference-row')
        const info = el('div')
        const browse = el('button', 'Image Browser', 'qg-outline')
        browse.type = 'button'
        const hint = el('small')
        hint.id = 'qg-portrait-browser-hint'
        browse.setAttribute('aria-describedby', hint.id)
        const buttons = el('div', '', 'qg-reference-buttons')
        buttons.append(browse)
        function setReference(asset?: Asset) {
          reference = asset
          referenceId = asset?.id ?? ''
          render()
          form.querySelector<HTMLButtonElement>('.qg-reference button')?.focus({ preventScroll: true })
        }
        browse.onclick = async () => {
          const target = step
          try {
            const asset = await picker.pick(referenceId)
            if (asset && current() && step === target) setReference(asset)
          } catch (reason) { failed(reason) }
          if (current() && step === target && browse.isConnected) browse.focus({ preventScroll: true })
        }
        if (usingReference) {
          if (reference) {
            const thumbnail = el('img')
            thumbnail.alt = 'Selected reference'
            thumbnail.src = '/api/v1/images/' + encodeURIComponent(reference.id) + '?size=sm'
            thumbnail.onerror = () => thumbnail.remove()
            row.append(thumbnail)
            info.append(el('strong', reference.original_filename || reference.id))
          }
          const clear = el('button', 'Clear')
          clear.type = 'button'
          clear.onclick = () => setReference()
          buttons.append(clear)
        }
        info.append(buttons, hint)
        row.append(info)
        section.append(row)
        form.append(section)
        updatePicker = () => {
          picker.update(browse, hint)
          if (!data.canReadImages) {
            browse.disabled = true
            browse.title = 'QuickGen needs the Images permission'
            hint.textContent = 'Grant QuickGen the Images permission and reopen this review.'
          } else if (reference && !browse.disabled) {
            hint.textContent = 'The reference replaces the workflow image and supplies the character’s appearance.'
          }
          form.disabled = loading || picker.busy
          validate()
        }
      }

      const { fields, controls } = workflowFields(step, connection, workflow, imageChanged => {
        if (imageChanged) { syncPrompt(); validate(); if (form.querySelector('.qg-files img')) render() }
      }, gallery)
      if (connection && workflow && controls.some(field => field.inputImage)) {
        const referenceSection = form.querySelector('.qg-reference') ?? form
        referenceSection.append(portraitFiles(step, connection, controls, gallery, request, () => {
          if (step.source === 'none') { referenceId = ''; reference = undefined }
          render()
        }, incoming.assignment))
        const refresh = el('button', 'Refresh ComfyUI images')
        refresh.type = 'button'
        refresh.onclick = async () => {
          loading = form.disabled = generate.disabled = true
          message('Refreshing images…')
          try {
            connection.inputImages = await request<string[]>('qg_refresh_input_images', { connectionId: connection.id, workflowId: workflow.id }, 40_000)
            if (current()) render()
          } catch (reason) { failed(reason) }
          finally { loading = form.disabled = false; if (current()) validate() }
        }
        fields.append(refresh)
      }
      const advanced = el('details')
      advanced.append(el('summary', 'Run options'))
      runOptions(advanced, step, 'image', workflow, () => {})
      form.append(fields, advanced)
      const problem = !catalog.connections.length ? 'Save a ComfyUI connection in ImgGen first.'
        : !workflow ? 'Choose a saved image workflow.'
        : !workflow.config.field_mappings.some(m => m.mappedAs === 'positive_prompt') ? 'Map a positive prompt in ImgGen for this workflow.'
        : usingReference && !reference ? 'Reference unavailable. Choose another image or clear the reference.' : ''
      function validate() {
        generate.disabled = !!problem || !positiveText().trim() || loading || picker.busy || !!jobId
      }
      message(problem, !!problem)
      updatePicker()
      validate()
    }

    generate.onclick = async () => {
      if (jobId || loading || !current() || generate.disabled) return
      for (const input of form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')) {
        if (input.checkValidity()) continue
        const group = input.closest('details')
        if (group) group.open = true
        input.reportValidity()
        return
      }
      gallery.close()
      try { mount(true) }
      catch (reason) { failed(reason); return }
      jobId = uid()
      message('Generating portrait…')
      showProgress(false)
      try {
        progress.show(status, jobId, chatId)
        const result = await request<{ imageId: string }>('qg_portrait_generate', {
          jobId, chatId, selection: { ...step, prompt: positiveText(), composition },
        }, (step.timeoutSeconds + 60) * 1000)
        if (!current()) return
        progress.clear()
        jobId = undefined
        active = undefined
        picker.destroy()
        modal.dismiss()
        const files = Object.fromEntries(Object.entries(step.fields).filter(([, value]) => isPortraitFile(value)))
        // Older SCE versions understand only the character draft.
        reply('selected', {
          imageId: result.imageId, editedPrompt: description,
          ...(referenceMode && { reference: {
            ...(Object.keys(files).length && { files }),
            ...(step.source !== 'none' && { imageId: step.source }), prompt: referencePrompt, connectionId: step.connectionId, workflowId: step.workflowId,
          } }),
        })
      } catch (reason) {
        if (!current()) return
        stopJob()
        actions.replaceChildren(cancel, generate)
        root.replaceChildren(form, status, actions)
        // Even if the host cannot restore a dismissible modal, Cancel still works.
        try { mount(false) } catch { /* Keep the review in the existing modal. */ }
        updatePicker()
        failed(reason)
        generate.focus()
      }
    }
    void request<PortraitCatalog>('qg_portrait_catalog').then(async result => {
      if (!current()) return
      data = result
      if (referenceId && data.canReadImages) {
        reference = await lookup(referenceId).catch(() => undefined)
        if (!current()) return
      }
      loading = false
      const last = restored ?? data.preferences[0]
      choose(last?.connectionId ?? '', last?.workflowId ?? '')
      form.querySelector('textarea')?.focus({ preventScroll: true })
    }).catch(failed)
  }

  const off = [
    ctx.events.on(channel + 'probe', announce),
    ctx.events.on(channel + 'request', open),
    ctx.events.on(channel + 'cancel', payload => {
      const event = payload as PortraitRequest
      if (event?.version === 1 && event.requester === requester && active && active.id === event.requestId && active.chatId === event.chatId) active.close()
    }),
    ctx.events.on('SPINDLE_EXTENSION_UNLOADED', payload => {
      if ((payload as { identifier?: string })?.identifier === requester) active?.close()
    }),
  ]
  return {
    ready(supported: boolean, permitted: boolean) {
      availability = !supported || !ctx.ui.showModal ? 'unsupported' : !permitted ? 'permission' : ''
      announce()
    },
    chatChanged() { if (active && active.chatId !== ctx.getActiveChat().chatId) active.close() },
    destroy() {
      disposed = true
      active?.close()
      availability = 'unloaded'
      announce()
      for (const unsubscribe of off) unsubscribe?.()
    },
  }
}
