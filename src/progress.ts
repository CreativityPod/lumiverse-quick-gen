import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { el } from './controls'

interface ProgressEvent {
  assetId: string
  chatId: string
  nodeId?: string
  step?: number
  totalSteps?: number
}

// Lumiverse publishes native generation progress to the frontend. Keep only the
// current job's counters here, independent of backend job snapshots and previews.
export function generationProgress(ctx: SpindleFrontendContext) {
  const label = el('div')
  const bar = el('progress')
  bar.setAttribute('aria-label', 'Generation progress')
  let active: { assetId: string; chatId: string } | undefined
  let unsubscribe: (() => void) | undefined

  function clear() {
    active = undefined
    unsubscribe?.()
    unsubscribe = undefined
    label.remove()
    bar.remove()
    label.textContent = ''
    bar.removeAttribute('value')
    bar.removeAttribute('max')
  }

  function show(parent: HTMLElement, assetId?: string, chatId?: string) {
    if (active?.assetId !== assetId || active?.chatId !== chatId) {
      clear()
      if (assetId && chatId) {
        const job = { assetId, chatId }
        active = job
        let node = ''
        let steps = ''
        unsubscribe = ctx.events.on('IMAGE_GEN_PROGRESS', payload => {
          const event = payload as ProgressEvent | null
          if (active !== job || event?.assetId !== assetId || event.chatId !== chatId) return
          const { nodeId, step, totalSteps } = event
          if (typeof nodeId === 'string' && nodeId) node = 'Node ' + nodeId
          if (typeof totalSteps === 'number' && Number.isFinite(totalSteps) && totalSteps > 0 &&
              typeof step === 'number' && Number.isFinite(step)) {
            bar.max = totalSteps
            bar.value = Math.min(totalSteps, Math.max(0, step))
            steps = 'Step ' + bar.value + '/' + bar.max
          }
          const text = [node, steps].filter(Boolean).join(' · ')
          if (label.textContent !== text) label.textContent = text
        })
      }
    }
    // Moving the same elements preserves progress across drawer rerenders.
    parent.append(label, bar)
  }
  return { show, clear }
}
