import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { el } from './controls'

interface Review {
  title: string
  maxHeight: number
  root: HTMLElement
  status: HTMLElement
  onDismiss: () => void
}

export function generationDialog(ctx: SpindleFrontendContext, { title, maxHeight, root, status, onDismiss }: Review) {
  let modal: ReturnType<typeof ctx.ui.showModal> | undefined
  const review = Array.from(root.childNodes)
  let running = false

  // Lumiverse fixes backdrop and native close behavior at creation time.
  // Keep the same review controls and ignore dismissal of a replaced host.
  function mount(persistent: boolean) {
    const previous = modal
    const next = ctx.ui.showModal({ title, width: persistent ? 460 : 680, maxHeight, persistent })
    modal = next
    next.onDismiss(() => {
      if (modal !== next) return
      modal = undefined
      running = false
      onDismiss()
    })
    next.root.append(root)
    previous?.dismiss()
  }

  function start(kind: 'portrait' | 'scene' | 'prompt') {
    mount(true)
    running = true
    const close = el('button', '×', 'qg-portrait-close')
    close.setAttribute('aria-label', 'Close ' + kind + ' generation')
    const stop = el('button', kind === 'portrait' ? 'Cancel generation' : 'Cancel')
    const confirm = el('button', 'Cancel generation', 'qg-danger')
    const resume = el('button', 'Continue generating', 'qg-primary')
    const actions = el('div', '', 'qg-actions')
    const question = el('div', '', 'qg-cancel-question')
    question.setAttribute('role', 'alert')
    question.append(el('strong', 'Cancel ' + kind + ' generation?'),
      el('p', kind === 'portrait'
        ? 'Closing this window will request cancellation of the current portrait.'
        : 'Generation continues while you decide. Cancelling closes Scene and discards your draft.'))

    function showProgress(asking: boolean) {
      if (!running) return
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
    confirm.onclick = () => { if (running && root.contains(confirm)) modal?.dismiss() }
    root.onkeydown = event => {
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
    showProgress(false)
  }

  function finish() {
    if (!running) return
    running = false
    root.onkeydown = null
    root.replaceChildren(...review)
    // The review's own Cancel button still works if the host is at its modal limit.
    try { mount(false) } catch { /* Keep the review in the existing modal. */ }
  }

  return { open: () => mount(false), start, finish, close: () => modal?.dismiss() }
}
