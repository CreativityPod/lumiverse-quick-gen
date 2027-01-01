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
  let running = false
  const reviewClose = el('button', '×', 'qg-portrait-close')
  reviewClose.type = 'button'
  reviewClose.setAttribute('aria-label', 'Close review')
  reviewClose.onclick = () => { if (!running) modal?.dismiss() }
  const closeRow = el('div', '', 'qg-review-close-row')
  closeRow.append(reviewClose)
  root.prepend(closeRow)
  const review = Array.from(root.childNodes)

  // Persistent modals ignore backdrop clicks and use QuickGen's own close button.
  // Keep the same review controls and ignore dismissal of a replaced host.
  function mount(width: number) {
    const previous = modal
    const next = ctx.ui.showModal({ title, width, maxHeight, persistent: true })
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
    mount(460)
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
    // The review controls still work if the host cannot restore the wider modal.
    try { mount(680) } catch { /* Keep the review in the existing modal. */ }
  }

  return { open: () => mount(680), start, finish, close: () => modal?.dismiss() }
}
