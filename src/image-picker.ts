import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import type { Asset } from './model'

const prefix = 'image_browser:picker:'
const requester = 'quick_gen'
interface Pending {
  requestId: string
  chatId: string | null
  timer: ReturnType<typeof setTimeout>
  validating: boolean
  resolve: (asset?: Asset) => void
  reject: (reason: unknown) => void
}

// Each view owns its request and validation. Only a matching, confirmed
// selection can update its caller, even when both views share the event bus.
export function imagePicker(ctx: SpindleFrontendContext, uid: () => string,
  lookup: (id: unknown) => Promise<Asset>, changed: () => void) {
  let available = false
  let pending: Pending | undefined
  const emit = (event: string, data = {}) => ctx.events.emit?.(prefix + event, { version: 1, requester, ...data })

  function finish(selection: Pending, asset?: Asset, error?: unknown) {
    if (selection !== pending) return
    clearTimeout(selection.timer)
    pending = undefined
    if (error) selection.reject(error)
    else selection.resolve(asset)
    changed()
  }
  function cancel(error?: Error) {
    const selection = pending
    if (!selection) return
    finish(selection, undefined, error)
    if (!selection.validating) {
      try { emit('cancel', { requestId: selection.requestId }) } catch { /* Host unloaded. */ }
    }
  }
  function availability(value: boolean) {
    available = value
    if (!value && pending) cancel()
    else changed()
  }
  const off = [
    ctx.events.on(prefix + 'availability', payload => {
      const event = payload as { version?: number; provider?: string; available?: boolean; requesters?: string[] }
      if (event?.provider !== 'image_browser' || event.version !== 1) return
      availability(event.available === true && (!Array.isArray(event.requesters) || event.requesters.includes(requester)))
    }),
    ctx.events.on('SPINDLE_EXTENSION_UNLOADED', payload => {
      if ((payload as { identifier?: string })?.identifier === 'image_browser') availability(false)
    }),
    ctx.events.on(prefix + 'result', payload => {
      const event = payload as { version?: number; provider?: string; requester?: string; requestId?: string; status?: string; error?: string; imageId?: unknown }
      const selection = pending
      if (!selection || selection.validating || event?.provider !== 'image_browser' || event.version !== 1 ||
        event.requester !== requester || event.requestId !== selection.requestId) return
      clearTimeout(selection.timer)
      if (event.status === 'opened') return
      if (event.status === 'error') return finish(selection, undefined, new Error(event.error || 'Image Browser could not open.'))
      if (event.status !== 'selected' || ctx.getActiveChat().chatId !== selection.chatId) return finish(selection)
      selection.validating = true
      changed()
      void lookup(event.imageId).then(asset => {
        if (pending === selection) finish(selection, ctx.getActiveChat().chatId === selection.chatId ? asset : undefined)
      }, error => finish(selection, undefined, error))
    }),
  ]
  return {
    probe() { availability(false); emit('probe') },
    get busy() { return !!pending },
    get validating() { return !!pending?.validating },
    update(button: HTMLButtonElement, hint: HTMLElement) {
      button.disabled = !available || !!pending
      button.title = available ? 'Choose one source image' : 'Image Browser extension required'
      hint.textContent = !available ? 'Image Browser extension v0.1.9 or later must be enabled with Images permission.'
        : pending?.validating ? 'Loading selected image…' : pending ? 'Choose one image in Image Browser.' : 'Browse all stored images, including uploads.'
    },
    async pick(source: string) {
      if (!available || pending) return
      const requestId = uid()
      return new Promise<Asset | undefined>((resolve, reject) => {
        const timer = setTimeout(() => {
          available = false
          cancel(new Error('Image Browser did not open. Enable Image Browser v0.1.9 or later, then refresh QuickGen.'))
        }, 3000)
        pending = { requestId, chatId: ctx.getActiveChat().chatId, timer, validating: false, resolve, reject }
        changed()
        try {
          emit('request', { requestId, ...(source && !['none', 'last'].includes(source) ? { selectedImageId: source } : {}) })
        } catch (error) { cancel(new Error(String(error))) }
      })
    },
    cancel,
    destroy() { for (const unsubscribe of off) unsubscribe?.(); cancel() },
  }
}
