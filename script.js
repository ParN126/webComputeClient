import { connection, encode, unpack } from './compute.js'
import { buildInputs } from './inputs.js'
import { clearOutputs, showOutputs, fit, previewPoints } from './viewer.js'

const $ = selector => document.querySelector(selector)
const form = $('form')
const mode = $('#mode')
const server = $('#server')
const key = $('#key')
const submit = $('button[type=submit]')
const urls = { local: server.value, remote: '' }
const file = $('#file')
const inputs = $('#inputs')
const live = $('#live')
const discover = $('#discover')

// The bundled example can run even on servers without /io.
const example = [{ Name: 'points', ParamType: 'Point', AtLeast: 3, AtMost: 2000 }]
let params, readInputs, definition, request, timer
let firstResult = true

function status(message, error = false) {
  $('output').textContent = message
  $('output').dataset.error = error
}

function invalidate() {
  clearTimeout(timer)
  request?.abort()
  discover.disabled = false
  submit.disabled = !readInputs
  if ($('#outputs').childElementCount) status('Showing the previous result. Compute to refresh.')
  else status(readInputs ? 'Ready to compute.' : 'Discover inputs to continue.')
}

mode.onchange = () => {
  server.value = urls[mode.value]
  server.placeholder = mode.value === 'remote' ? 'https://compute.example.com/' : 'http://localhost:6001/'
  key.value = ''
  key.parentElement.style.display = mode.value === 'remote' ? 'block' : 'none'
  invalidate()
}
server.oninput = () => {
  urls[mode.value] = server.value
  key.value = ''
  invalidate()
}
key.oninput = invalidate

function reset() {
  readInputs = params && buildInputs(inputs, params)
  if (!params) inputs.replaceChildren()
  $('#reset').disabled = !params
  invalidate()
  updatePreview()
}

// 1. Select a definition locally. Only an explicit request sends it to Compute.
function select() {
  definition = null
  params = file.files.length ? null : example
  $('#name').textContent = file.files[0]?.name ?? 'delaunay.gh'
  firstResult = true
  live.checked = false
  clearOutputs()
  reset()
  fit()
}
file.onchange = select
$('#example').onclick = () => { file.value = ''; select() }
$('#fit').onclick = fit
$('#reset').onclick = () => { reset(); changed() }

async function loadDefinition() {
  if (file.files.length) return encode(file.files[0])
  const response = await fetch('delaunay.gh')
  if (!response.ok) throw Error('Could not load delaunay.gh')
  return encode(await response.blob())
}

// 2. Inspect metadata or solve using the current controls.
async function run(inspect) {
  invalidate()
  const controller = new AbortController()
  request = controller
  const { signal } = controller
  submit.disabled = discover.disabled = true
  try {
    const post = connection(mode, server, key, urls)
    const values = inspect ? undefined : readInputs()
    status(inspect ? 'Discovering inputs…' : 'Computing…')
    const algo = definition ?? await loadDefinition()
    if (signal.aborted) return
    definition = algo
    const result = await post(inspect ? 'io' : 'grasshopper', algo, values, signal)
    if (signal.aborted) return
    if (inspect) {
      const fields = result.Inputs ?? result.inputs
      if (!Array.isArray(fields)) throw Error('No input metadata returned by /io.')
      params = fields
      firstResult = true
      clearOutputs()
      reset()
      fit()
      status(fields.length + ' inputs · ' + (result.Outputs ?? result.outputs ?? []).length + ' outputs')
    } else {
      const outputs = result.values ?? result.Values ?? []
      if (showOutputs(outputs) && firstResult) {
        fit()
        firstResult = false
      }
      status([outputs.length + ' outputs', ...(result.warnings ?? [])].join(' · '))
    }
  } catch (error) {
    if (!signal.aborted) status((inspect ? 'Discovery' : 'Compute') + ' failed. ' + error.message, true)
  } finally {
    if (request === controller) {
      submit.disabled = !readInputs
      discover.disabled = false
    }
  }
}

discover.onclick = () => run(true)
form.onsubmit = event => {
  event.preventDefault()
  if (readInputs) run(false)
}

// 3. Preview point lists locally. Delay live solves until editing pauses.
function updatePreview() {
  if (!readInputs) return previewPoints([])
  try {
    const values = readInputs()
    const points = values.flatMap((tree, i) => /^point(3d)?$/i.test(params[i].ParamType)
      ? Object.values(tree.InnerTree).flat().map(unpack) : [])
    previewPoints(points.filter(p => [p?.X,p?.Y,p?.Z].every(Number.isFinite)))
  } catch { previewPoints([]) } // JSON may be incomplete while typing.
}

function changed() {
  invalidate()
  if (!form.checkValidity()) return status('Check the input values.', true)
  updatePreview()
  if (live.checked && readInputs) timer = setTimeout(() => form.requestSubmit(), 350)
}
inputs.oninput = changed
live.onchange = changed
select()
