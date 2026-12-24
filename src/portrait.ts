import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { control, defaultSelection, el, runOptions, workflowFields, workflowSelectors } from './controls'
import { emptyStep, portraitComposition, portraitNegative, workflows, type PortraitCatalog, type Step } from './model'

const channel = 'quick_gen:portrait:'
const requester = 'story_continuity_engine'
interface PortraitRequest {
  version: number
  requester: string
  requestId: string
  chatId: string
  name: string
  prompt: string
  editedPrompt?: string
}
type Request = <T>(type: string, payload?: Record<string, unknown>, timeout?: number) => Promise<T>
export type PortraitProgress = { assetId: string; nodeId?: string; step?: number; totalSteps?: number }

export function portraitDialog(ctx: SpindleFrontendContext, request: Request, uid: () => string) {
  let active: { id: string; chatId: string; close: () => void; progress: (event: PortraitProgress) => void } | undefined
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
    try { modal = ctx.ui.showModal({ title: 'QuickGen · Portrait — ' + name, width: 680, maxHeight: 820 }) }
    catch (reason) { reply('error', { error: String(reason) }); return }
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
    modal.root.append(root)

    let jobId: string | undefined
    let loading = true
    let data: PortraitCatalog
    let step: Step
    let composition = portraitComposition
    let description = typeof incoming.editedPrompt === 'string' ? incoming.editedPrompt : prompt
    const drafts = new Map<string, { step: Step; composition: string }>()
    const key = (value: Step) => JSON.stringify([value.connectionId, value.workflowId])
    const current = () => active === session && !disposed && ctx.getActiveChat().chatId === chatId
    const session = {
      id: requestId, chatId, close: () => modal.dismiss(),
      progress(event: PortraitProgress) {
        if (!jobId || event.assetId !== jobId) return
        status.textContent = 'Generating portrait…'
        if (event.nodeId) status.append(' Node ' + event.nodeId)
        const bar = el('progress')
        if (event.totalSteps) {
          bar.max = event.totalSteps
          bar.value = event.step ?? 0
          status.append(' · ' + bar.value + '/' + bar.max)
        }
        status.append(bar)
      },
    }
    active = session
    function stopJob() {
      if (jobId) void request('qg_portrait_cancel', { jobId }).catch(() => {})
      jobId = undefined
    }
    modal.onDismiss(() => {
      if (active !== session) return
      active = undefined
      stopJob()
      reply('cancelled')
    })
    cancel.onclick = session.close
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
      if (step) drafts.set(key(step), { step, composition })
      const next = { ...emptyStep('image'), connectionId, workflowId, bypassLoras: true, negativePrompt: portraitNegative }
      defaultSelection(next, data.catalog)
      const draft = drafts.get(key(next))
      const saved = data.preferences.find(p => p.connectionId === next.connectionId && p.workflowId === next.workflowId)
      step = draft?.step ?? { ...next, ...saved, fields: { ...saved?.fields } }
      composition = draft?.composition ?? saved?.composition ?? portraitComposition
      render()
    }

    function render() {
      form.replaceChildren()
      const { catalog } = data
      const connection = catalog.connections.find(c => c.id === step.connectionId)
      const workflow = workflows(connection).find(w => w.id === step.workflowId)
      const selectors = el('div', '', 'qg-pair')
      workflowSelectors(selectors, step, catalog, choose)
      form.append(selectors)

      const positive = el('textarea')
      positive.rows = 4
      positive.value = description
      positive.placeholder = 'Enter visible character details to generate a portrait.'
      positive.oninput = () => { description = positive.value; validate() }
      const reset = el('button', 'Reset from SCE')
      reset.type = 'button'
      reset.onclick = () => { positive.value = description = prompt; validate(); positive.focus() }
      form.append(reset, control('Positive prompt · character', positive))
      const framing = el('textarea')
      framing.value = composition
      framing.oninput = () => { composition = framing.value }
      const negative = el('textarea')
      negative.disabled = !workflow?.config.field_mappings.some(m => m.mappedAs === 'negative_prompt')
      negative.value = negative.disabled ? '' : step.negativePrompt
      negative.placeholder = negative.disabled ? 'No negative prompt mapping in this workflow.' : ''
      negative.oninput = () => { step.negativePrompt = negative.value }
      form.append(control('Composition · added before the character', framing), control('Negative prompt', negative))

      const { fields, controls } = workflowFields(step, connection, workflow, () => {})
      if (connection && workflow && controls.some(field => field.inputImage)) {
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
        : !workflow ? 'Choose a saved text-to-image workflow.'
        : !workflow.config.field_mappings.some(m => m.mappedAs === 'positive_prompt') ? 'Map a positive prompt in ImgGen for this workflow.' : ''
      function validate() {
        generate.disabled = !!problem || !description.trim() || loading || !!jobId
      }
      message(problem, !!problem)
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
      jobId = uid()
      form.disabled = generate.disabled = true
      message('Generating portrait…')
      try {
        const result = await request<{ imageId: string }>('qg_portrait_generate', {
          jobId, chatId, selection: { ...step, prompt: description, composition },
        }, (step.timeoutSeconds + 60) * 1000)
        if (!current()) return
        jobId = undefined
        active = undefined
        modal.dismiss()
        reply('selected', { imageId: result.imageId, editedPrompt: description })
      } catch (reason) {
        if (!current()) return
        stopJob()
        form.disabled = generate.disabled = false
        failed(reason)
      }
    }
    void request<PortraitCatalog>('qg_portrait_catalog').then(result => {
      if (!current()) return
      data = result
      loading = false
      const last = data.preferences[0]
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
    progress(event: PortraitProgress) { active?.progress(event) },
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
