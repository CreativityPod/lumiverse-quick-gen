import { el, type ImageRow } from './controls'
import { portraitFolder, isPortraitFile, type Step, type Connection } from './model'
import type { inputGallery } from './input-gallery'

export type Assignment = { origin: string; image: string; name: string }
export type Request = <T>(type: string, payload?: Record<string, unknown>, timeout?: number) => Promise<T>

// Bind each gallery to its own Load Image field, including manual filename inputs.
export function portraitFiles(step: Step, connection: Connection, rows: ImageRow[], gallery: ReturnType<typeof inputGallery>,
  request: Request, changed: () => void, assignment?: Assignment | Promise<Assignment | null>) {
  if (connection.canPreviewInputs === false) return
  const ids = { connectionId: connection.id, workflowId: step.workflowId }
  const previews = new Map<string, Promise<string>>()
  for (const { field, group } of rows) {
    const section = el('div', '', 'qg-files')
    const info = el('div')
    const buttons = el('div', '', 'qg-reference-buttons')
    const hint = el('small')
    hint.setAttribute('role', 'status')
    const override = field.semantic === 'init_image' && step.source !== 'none'
    const value = step.fields[field.key] ?? field.value
    const current = !override && isPortraitFile(value) ? value : ''
    function apply(file: string) {
      if (!group.isConnected) return
      if (override) step.source = 'none'
      if (file) step.fields[field.key] = file
      else delete step.fields[field.key]
      changed()
    }
    function button(label: string, fn: () => void | Promise<void>) {
      const b = el('button', label, 'qg-outline')
      b.type = 'button'
      b.setAttribute('aria-label', label + ' for ' + field.label)
      b.onclick = async () => {
        b.disabled = true
        try { await fn() } catch (error) { hint.textContent = error instanceof Error ? error.message : String(error) }
        finally { b.disabled = false }
      }
      buttons.append(b)
      return b
    }
    const browse = button('Saved Portraits', async () => {
      hint.textContent = 'Loading portraits…'
      const files = await request<string[]>('qg_saved_portraits', ids)
      if (!browse.isConnected) return
      hint.textContent = files.length ? override ? 'Use image replaces the source override.' : '' : 'No saved portraits on this server.'
      if (files.length) gallery.open(step, { ...field, options: files }, undefined, browse, apply)
    })
    browse.setAttribute('aria-haspopup', 'dialog')
    if (current) button('Clear portrait', () => apply(''))
    if (override) hint.textContent = 'Choosing a portrait replaces the source override.'
    info.append(buttons, hint)
    section.append(info)
    group.append(section)

    function preview(filename: string, title: string, use?: HTMLButtonElement) {
      const img = el('img')
      img.alt = title
      section.prepend(img)
      info.prepend(el('strong', title))
      if (use) use.disabled = true
      // One assigned portrait can be offered on several fields in this render.
      if (!previews.has(filename)) previews.set(filename, request<string>('qg_preview_input_image', { ...ids, fieldKey: field.key, filename }))
      void previews.get(filename)!.then(src => { img.src = src; if (use) use.disabled = false })
        .catch(() => { img.remove(); hint.textContent = 'Portrait unavailable. Choose a saved portrait or refresh ComfyUI.' })
    }
    if (current) preview(current, 'Selected portrait')
    else if (assignment) void Promise.resolve(assignment).then(assigned => {
      if (!assigned || assigned.origin !== connection.portraitOrigin || !group.isConnected) return
      const file = portraitFolder + assigned.image
      if (!isPortraitFile(file)) return
      const use = button((override ? 'Replace override with ' : 'Use ') + assigned.name + '’s portrait', () => apply(file))
      buttons.prepend(use)
      preview(file, assigned.name + ' · current Living Cast portrait', use)
    })
  }
}
