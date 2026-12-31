import { el, control, select } from './controls'
import { portraitFolder, isPortraitFile, type FieldControl, type Step, type Connection } from './model'
import type { inputGallery } from './input-gallery'

export type Assignment = { origin: string; image: string; name: string }
export type Request = <T>(type: string, payload?: Record<string, unknown>, timeout?: number) => Promise<T>

const targets = new WeakMap<Step, string>()

// Every shortcut edits one explicit field. Ordinary inputs (pose, background, etc.) stay intact.
export function portraitFiles(step: Step, connection: Connection, controls: FieldControl[], gallery: ReturnType<typeof inputGallery>,
  request: Request, changed: () => void, assigned?: Assignment, targetKey?: string, onTarget?: (key: string) => void) {
  const images = controls.filter(f => f.inputImage)
  const section = el('section', '', 'qg-reference qg-files')
  if (!images.length || connection.canPreviewInputs === false) return section
  let target = images.find(f => f.key === (targetKey ?? targets.get(step))) ?? images[0]
  if (images.length > 1) {
    section.append(control('Target field', select(images.map(f => ({ value: f.key, label: f.label })), target.key, key => {
      target = images.find(f => f.key === key)!
      targets.set(step, key)
      onTarget?.(key)
      paint()
    })))
  } else section.append(el('span', target.label))
  const row = el('div', '', 'qg-reference-row')
  section.append(row)
  const ids = { connectionId: connection.id, workflowId: step.workflowId }
  function paint() {
    row.replaceChildren()
    const field = target
    const info = el('div')
    const buttons = el('div', '', 'qg-reference-buttons')
    const hint = el('small')
    hint.setAttribute('role', 'status')
    const override = field.semantic === 'init_image' && step.source !== 'none'
    const value = step.fields[field.key] ?? field.value
    const current = !override && isPortraitFile(value) ? value : ''
    const candidate = assigned?.origin === connection.portraitOrigin && assigned ? portraitFolder + assigned.image : ''
    const proposed = isPortraitFile(candidate) ? candidate : ''
    function apply(file: string) {
      if (!section.isConnected || field !== target) return
      if (override) step.source = 'none'
      if (file) step.fields[field.key] = file
      else delete step.fields[field.key]
      changed()
    }
    function button(label: string, fn: () => void | Promise<void>) {
      const b = el('button', label, 'qg-outline')
      b.type = 'button'
      b.onclick = async () => {
        b.disabled = true
        try { await fn() } catch (error) { hint.textContent = error instanceof Error ? error.message : String(error) }
        finally { b.disabled = false }
      }
      buttons.append(b)
      return b
    }
    const preview = current || proposed
    if (preview) {
      const img = el('img')
      img.alt = current ? 'Selected portrait' : 'Current Living Cast assignment'
      row.append(img)
      const title = current ? current === proposed ? assigned!.name + ' · selected portrait' : 'Selected portrait'
        : assigned!.name + ' · current Living Cast portrait'
      info.append(el('strong', title))
      const use = proposed && !current ? button((override ? 'Replace override with ' : 'Use ') + assigned!.name + '’s portrait', () => apply(proposed)) : null
      if (use) use.disabled = true
      void request<string>('qg_preview_input_image', { ...ids, fieldKey: field.key, filename: preview })
        .then(src => { img.src = src; if (use) use.disabled = false })
        .catch(() => { img.remove(); hint.textContent = 'Portrait unavailable. Choose a saved portrait or refresh ComfyUI.' })
    }
    const browse = button('Saved Portraits', async () => {
      hint.textContent = 'Loading portraits…'
      const files = await request<string[]>('qg_saved_portraits', ids)
      if (!browse.isConnected || field !== target) return
      hint.textContent = files.length ? override ? 'Use image replaces the source override.' : '' : 'No saved portraits on this server.'
      if (files.length) gallery.open(step, { ...field, options: files }, undefined, browse, apply)
    })
    if (current) button('Clear portrait', () => apply(''))
    hint.textContent = override ? 'Choosing a portrait replaces the source override.' : current ? current : ''
    info.append(buttons, hint)
    row.append(info)
  }
  paint()
  return section
}
