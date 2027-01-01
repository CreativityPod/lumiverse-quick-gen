import type { SpindleFrontendContext } from 'lumiverse-spindle-types'
import { el } from './controls'
import type { FieldControl, Step } from './model'

const pageSize = 12
type Request = <T>(type: string, payload?: Record<string, unknown>) => Promise<T>

export function inputGallery(ctx: SpindleFrontendContext, request: Request, failed: (error: unknown) => void) {
  let active: ReturnType<typeof ctx.ui.showModal> | undefined

  function open(step: Step, field: FieldControl, select: HTMLSelectElement | undefined, trigger: HTMLButtonElement, apply: (file: string) => void) {
    if (active || select?.disabled || !field.options.length) return
    try { active = ctx.ui.showModal({ title: select ? 'ComfyUI input images' : 'Saved Portraits · newest first', width: 760, maxHeight: 830 }) }
    catch (error) { failed(error); return }
    const modal = active
    const filenames = field.options
    const initial = select?.value ?? String(step.fields[field.key] ?? '')
    let chosen = filenames.includes(initial) ? initial : ''
    let page = Math.max(0, Math.floor(filenames.indexOf(chosen) / pageSize))
    const root = el('div', '', 'qg qg-gallery')
    const search = el('input')
    search.type = 'search'
    search.placeholder = 'Search filenames and folders'
    search.setAttribute('aria-label', search.placeholder)
    const grid = el('div', '', 'qg-gallery-grid')
    const status = el('small')
    status.setAttribute('role', 'status')
    const previous = el('button', 'Previous')
    const next = el('button', 'Next')
    const pageInfo = el('small')
    const pages = el('div', '', 'qg-gallery-pages')
    pages.append(previous, pageInfo, next)
    const actions = el('div', '', 'qg-gallery-actions')
    const selected = el('small')
    const cancel = el('button', 'Cancel')
    const use = el('button', 'Use image', 'qg-primary')
    actions.append(selected, cancel, use)
    root.append(search, pages, status, grid, actions)
    modal.root.append(root)
    modal.onDismiss(() => {
      active = undefined
      queue = []
      if (trigger.isConnected) trigger.focus({ preventScroll: true })
    })
    cancel.onclick = () => modal.dismiss()
    root.onkeydown = event => {
      if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); modal.dismiss() }
    }
    use.onclick = () => {
      if (active !== modal || !chosen || !(select ?? trigger).isConnected || select?.disabled) return
      modal.dismiss()
      if (select) select.value = chosen
      apply(chosen)
    }

    // ComfyUI's preview route compresses the original at its native dimensions.
    // Bound concurrent downloads, dropping queued work on search or dismissal.
    let queue: Array<{ filename: string; frame: HTMLElement }> = []
    let running = 0
    function load() {
      while (active === modal && running < 3 && queue.length) {
        const { filename, frame } = queue.shift()!
        running++
        void request<string>('qg_preview_input_image', {
          connectionId: step.connectionId, workflowId: step.workflowId, fieldKey: field.key, filename,
        }).then(src => {
          if (!grid.contains(frame) || active !== modal) return
          const image = el('img')
          image.alt = ''
          image.decoding = 'async'
          image.onerror = () => { frame.textContent = 'Preview unavailable' }
          image.src = src
          frame.replaceChildren(image)
        }).catch(error => {
          if (!grid.contains(frame) || active !== modal) return
          frame.textContent = 'Preview unavailable'
          status.textContent = error instanceof Error ? error.message : 'Could not load previews.'
        }).finally(() => { running--; load() })
      }
    }
    function highlight() {
      for (const tile of grid.querySelectorAll('button')) tile.setAttribute('aria-pressed', String(tile.value === chosen))
      selected.textContent = chosen || 'Select an image'
      use.disabled = !chosen
    }
    function render() {
      const query = search.value.trim().toLowerCase()
      const matches = query ? filenames.filter(file => file.toLowerCase().includes(query)) : filenames
      const total = Math.ceil(matches.length / pageSize)
      previous.disabled = page === 0
      next.disabled = page + 1 >= total
      pages.hidden = total < 2
      pageInfo.textContent = `${page + 1} / ${total}`
      status.textContent = matches.length ? `${matches.length} image${matches.length === 1 ? '' : 's'}` : 'No matching images'
      queue = []
      grid.replaceChildren()
      grid.scrollTop = 0
      for (const filename of matches.slice(page * pageSize, (page + 1) * pageSize)) {
        const tile = el('button')
        tile.title = tile.value = filename
        tile.setAttribute('aria-label', filename)
        const frame = el('span', 'Loading…')
        tile.append(frame, el('small', filename))
        tile.onclick = () => { chosen = filename; highlight() }
        grid.append(tile)
        queue.push({ filename, frame })
      }
      highlight()
      load()
    }
    search.oninput = () => { page = 0; render() }
    previous.onclick = () => { page--; render() }
    next.onclick = () => { page++; render() }
    render()
    search.focus({ preventScroll: true })
  }
  return { open, close: () => active?.dismiss() }
}
