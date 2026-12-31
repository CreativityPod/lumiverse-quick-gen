import type { inputGallery } from './input-gallery'
import { isPortraitFile, fieldControls, workflows, type Catalog, type Connection, type FieldControl, type MediaKind, type Scalar, type Step, type Workflow } from './model'

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}
export function control(label: string, node: HTMLElement): HTMLElement {
  const wrapper = el('label')
  wrapper.append(el('span', label), node)
  return wrapper
}
export function select(items: Array<{ value: string; label: string; disabled?: boolean }>, value: string, changed: (value: string) => void) {
  const node = el('select')
  for (const item of items) { const option = el('option', item.label); option.value = item.value; option.disabled = item.disabled ?? false; node.append(option) }
  if (value && !items.some((item) => item.value === value)) {
    const missing = el('option', `Unavailable selection (${value})`); missing.value = value; node.append(missing)
  }
  node.value = value
  node.onchange = () => changed(node.value)
  const wrapper = el('span', '', 'qg-select')
  wrapper.append(node)
  return wrapper
}
export function defaultSelection(step: Step, catalog?: Catalog | null) {
  if (!catalog) return
  if (!step.connectionId) step.connectionId = catalog.connections.find((c) => c.id === catalog.activeConnectionId)?.id || catalog.connections[0]?.id || ''
  const connection = catalog.connections.find((c) => c.id === step.connectionId)
  if (!step.workflowId) step.workflowId = String(connection?.metadata.comfyui_active_workflow_id || workflows(connection)[0]?.id || '')
}

export function workflowSelectors(panel: HTMLElement, step: Step, catalog: Catalog | null, changeWorkflow: (connectionId: string, workflowId: string) => void) {
  const list = workflows(catalog?.connections.find(c => c.id === step.connectionId))
  const connections = catalog?.connections ?? []
  panel.append(control('ComfyUI connection', select([{ value: '', label: 'Choose a connection' }, ...connections.map((c) => ({ value: c.id, label: c.name }))], step.connectionId, (value) => changeWorkflow(value, ''))))
  panel.append(control('Workflow', select([{ value: '', label: 'Choose a saved workflow' }, ...list.map((w) => ({ value: w.id, label: w.name }))], step.workflowId, (value) => changeWorkflow(step.connectionId, value))))
}

export interface ImageRow { field: FieldControl; group: HTMLElement }

export function workflowFields(step: Step, connection: Connection | undefined, workflow: Workflow | undefined, changed: (immediate?: boolean) => void, gallery: ReturnType<typeof inputGallery>, separateImages = false) {
  const controls = fieldControls(workflow, connection?.inputImages).filter((field) => (step.bypassLoras || !field.semantic.startsWith('lora_')))
  const imageRows: ImageRow[] = []
  const fields = el('details')
  fields.open = true
  const count = separateImages ? controls.filter(field => !field.inputImage).length : controls.length
  fields.append(el('summary', `Workflow fields · ${count}`))
  if (!count) fields.append(el('small', 'Map CUSTOM FIELDS in ImgGen when importing the workflow to expose more controls here.'))
  for (const field of controls) {
    const value = Object.hasOwn(step.fields, field.key) ? step.fields[field.key]! : field.value
    if (field.inputImage && (connection?.inputImages !== undefined || field.options.length) && isPortraitFile(value) && !field.options.includes(value)) {
      field.options = [value, ...field.options]
    }
    const update = (value: Scalar) => { step.fields[field.key] = value; changed(field.imageChoice) }
    let node: HTMLElement
    if (field.inputImage && connection?.inputImages !== undefined) {
      const items: Array<{ value: string; label: string; disabled?: boolean }> = field.options.map((name) => ({ value: name, label: name }))
      const available = field.options.includes(String(value))
      if (!available) items.unshift({ value: '', label: items.length ? 'Choose a ComfyUI input image' : 'No ComfyUI input images', disabled: true })
      node = select(items, available ? String(value) : '', update)
    } else if (field.options.length) {
      node = select(field.options.map((value) => ({ value, label: value })), String(value), (value) => update(typeof field.value === 'number' ? Number(value) : typeof field.value === 'boolean' ? value === 'true' : value))
    } else if (typeof field.value === 'boolean') {
      const input = el('input'); input.type = 'checkbox'; input.checked = Boolean(value); input.onchange = () => update(input.checked); node = input
    } else {
      const input = el('input'); input.type = typeof field.value === 'number' ? 'number' : 'text'; input.step = 'any'; input.required = input.type === 'number'; input.value = String(value)
      input.onchange = () => update(typeof field.value === 'number' ? Number(input.value) : input.value); node = input
    }
    if (field.semantic === 'init_image' && step.source !== 'none') (node.querySelector('select') ?? node as HTMLInputElement).disabled = true
    const label = control(field.label, node)
    if (!field.inputImage) { fields.append(label); continue }

    // Keep the picker and the portrait controls in the same grid cell as their field.
    const group = el('div', '', 'qg-image-field')
    const row = el('div', '', 'qg-load-image')
    row.append(label)
    const dropdown = node.querySelector('select')
    if (dropdown) {
      const button = el('button', '', 'qg-preview-button')
      button.type = 'button'
      button.title = connection?.canPreviewInputs === false ? 'Grant QuickGen the CORS Proxy permission to preview ComfyUI images'
        : dropdown.disabled ? 'A source image overrides this input' : !field.options.length ? 'No input images to preview' : 'Preview ComfyUI input images'
      button.setAttribute('aria-label', button.title + ' for ' + field.label)
      button.setAttribute('aria-haspopup', 'dialog')
      button.disabled = dropdown.disabled || !field.options.length || connection?.canPreviewInputs === false
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('aria-hidden', 'true')
      const path = document.createElementNS(svg.namespaceURI, 'path')
      path.setAttribute('d', 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 4-5 5 6M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0')
      svg.append(path)
      button.append(svg)
      button.onclick = () => gallery.open(step, field, dropdown, button, update)
      row.append(button)
    }
    group.append(row)
    if (!separateImages) fields.append(group)
    imageRows.push({ field, group })
  }
  return { fields, imageRows, count }
}

export function runOptions(advanced: HTMLElement, step: Step, kind: MediaKind, workflow: Workflow | undefined, changed: () => void) {
  const nodes = Object.entries(workflow?.config.workflow_api_json ?? {}).filter(([, node]) => /save|combine|preview|output/i.test(node.class_type))
  advanced.append(control('Final output node', select([{ value: '', label: `Auto · saved ${kind} output` }, ...nodes.map(([id, node]) => ({ value: id, label: `${node._meta?.title || node.class_type} (${id})` }))], step.outputNodeId, (value) => { step.outputNodeId = value; changed() })))
  const timeout = el('input'); timeout.type = 'number'; timeout.required = true; timeout.min = '15'; timeout.max = '3600'; timeout.value = String(step.timeoutSeconds); timeout.onchange = () => { step.timeoutSeconds = Number(timeout.value); changed() }
  advanced.append(control('Generation timeout · seconds', timeout))
}
