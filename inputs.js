import { tree, unpack } from './compute.js'

function add(parent, tag, props = {}) {
  const element = document.createElement(tag)
  Object.assign(element, props)
  parent.append(element)
  return element
}

function number(parent, name, value, min, max, integer = false) {
  const label = add(parent, 'label', { className: 'field', textContent: name })
  const box = add(label, 'input', { type: 'number', required: true,
    step: integer ? 1 : 'any', min: min ?? '', max: max ?? '', value })
  if (min != null && max != null && min < max) {
    const slider = add(label, 'input', { type: 'range', min, max, value, step: box.step })
    slider.setAttribute('aria-label', name)
    slider.oninput = () => box.value = slider.value
    box.oninput = () => slider.value = box.value
  }
  return () => box.valueAsNumber
}

// Keep the same random samples when scaling or changing the point count.
function generator(parent) {
  const count = number(parent, 'Point count', 100, 3, 2000, true)
  const x = number(parent, 'X extent (±)', 100, 1, 500)
  const y = number(parent, 'Y extent (±)', 100, 1, 500)
  const z = number(parent, 'Z extent (±)', 10, 0, 500)
  let samples = []
  add(parent, 'button', { type: 'button', textContent: 'Randomize points', onclick() {
    samples = []
    parent.dispatchEvent(new Event('input', { bubbles: true }))
  } })
  return () => {
    const random = () => Math.random() * 2 - 1
    while (samples.length < count()) samples.push([random(), random(), random()])
    return samples.slice(0, count()).map(([a,b,c]) => ({ X: a*x(), Y: b*y(), Z: c*z() }))
  }
}

function editor(parent, param, defaults) {
  const { Name, ParamType, Minimum, Maximum, AtLeast, AtMost, TreeAccess } = param
  const type = ParamType?.toLowerCase()
  const items = Object.values(defaults).flat()
  const value = items[0]
  const single = read => () => ({ 0: [read()] })
  const many = AtMost > 1 || AtLeast > 1 || items.length > 1
  const paths = TreeAccess || Object.keys(defaults).some(key => key !== '0' && key !== '{0}')

  if (!paths && !many) {
    if (['integer','number','double'].includes(type)) {
      const initial = Math.min(Maximum ?? Infinity, Math.max(Minimum ?? -Infinity, 0))
      return single(number(parent, Name, value ?? initial, Minimum, Maximum, type === 'integer'))
    }
    const label = add(parent, 'label', { textContent: Name })
    if (type === 'boolean') {
      const box = add(label, 'input', { type: 'checkbox', checked: value === true })
      return single(() => box.checked)
    }
    if (['text','string','colour','color'].includes(type)) {
      const color = ['colour','color'].includes(type)
      const box = add(label, 'input', { type: color ? 'color' : 'text', value: value ?? '' })
      return single(() => box.value)
    }
    if (['point','vector','point3d','vector3d'].includes(type)) {
      const row = add(parent, 'div', { className: 'xyz' })
      const axes = ['X','Y','Z'].map(axis => number(row, axis, value?.[axis] ?? 0))
      return single(() => ({ X: axes[0](), Y: axes[1](), Z: axes[2]() }))
    }
    label.remove()
  }

  add(parent, 'strong', { textContent: Name + ' · ' + (ParamType || 'JSON') })
  const initial = paths ? defaults : many ? items : value ?? null
  const manual = add(parent, 'div')
  add(manual, 'small', { textContent: paths ? 'JSON branches, e.g. {"0":[1],"1":[2]}'
    : many ? 'JSON list' : 'JSON value' })
  const area = add(manual, 'textarea', { value: JSON.stringify(initial), ariaLabel: Name })
  let generate
  if (!paths && many && ['point','point3d'].includes(type)) {
    const label = add(parent, 'label')
    const toggle = add(label, 'input', { type: 'checkbox', checked: !items.length && AtMost >= 100 })
    label.append(' Generate random points')
    const panel = add(parent, 'fieldset')
    const read = generator(panel)
    toggle.oninput = () => {
      manual.hidden = toggle.checked
      panel.hidden = panel.disabled = !toggle.checked
    }
    toggle.oninput()
    generate = () => toggle.checked && read()
  }
  return () => {
    const data = generate?.() || JSON.parse(area.value)
    if (paths) return data
    return { 0: many ? data : [data] }
  }
}

// Each control returns a function that reads its current branches.
export function buildInputs(container, params) {
  container.replaceChildren()
  if (!params.length) container.textContent = 'No exposed inputs.'
  const readers = params.map(param => {
    const panel = add(container, 'div')
    const raw = param.Default
    const defaults = raw?.InnerTree
      ? Object.fromEntries(Object.entries(raw.InnerTree).map(([key, list]) => [key, list.map(unpack)]))
      : { 0: raw == null ? [] : [raw].flat() }
    const read = editor(panel, param, defaults)
    if (param.Description) add(panel, 'small', { textContent: param.Description })
    return () => {
      const branches = read()
      for (const list of Object.values(branches)) {
        if (list.length < (param.AtLeast ?? 0) || list.length > (param.AtMost ?? Infinity))
          throw Error(param.Name + ' requires ' + param.AtLeast + ' to ' + param.AtMost + ' items.')
      }
      return tree(param.Name, branches)
    }
  })
  return () => readers.map(read => read())
}
