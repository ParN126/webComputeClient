// Import libraries
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'
import rhino3dm from 'rhino3dm'
import { RhinoCompute } from 'rhinocompute'

function meshToThreejs(mesh, material) {
  const buffers = mesh.toThreejsBuffers(false)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.position, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(buffers.normal, 3))
  geometry.setIndex(new THREE.BufferAttribute(buffers.index, 1))
  return new THREE.Mesh(geometry, material)
}

const $ = selector => document.querySelector(selector)
const form = $('form')
const mode = $('#mode')
const server = $('#server')
const key = $('#key')
const submit = $('button[type=submit]')
const viewport = $('main')
const urls = { local: server.value, remote: '' }
const fields = [
  ['count', 'Point count', 3, 2000, 100],
  ['x', 'X extent (±)', 1, 500, 100],
  ['y', 'Y extent (±)', 1, 500, 100],
  ['z', 'Z extent (±)', 0, 500, 10]
]
const settings = {}
let revision = 0
let mesh, rhino, definition
const scene = new THREE.Scene()
scene.background = new THREE.Color(0xedf2f4)
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 10000)
camera.up.set(0, 0, 1)
camera.position.set(1, -1.5, 2)
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
viewport.append(renderer.domElement)
const controls = new OrbitControls(camera, renderer.domElement)
const render = () => renderer.render(scene, camera)
controls.addEventListener('change', render)
const cloud = new THREE.Points(new THREE.BufferGeometry(),
  new THREE.PointsMaterial({ color: 0xe25028, size: 5, sizeAttenuation: false }))
scene.add(cloud)
const wire = new THREE.MeshBasicMaterial({ color: 0x00766e, wireframe: true })
let samples = []
let points = []

function status(message, error = false) {
  $('output').textContent = message
  $('output').dataset.error = error
}

function invalidate() {
  revision++
  if (mesh) {
    scene.remove(mesh)
    mesh.geometry.dispose()
    mesh = null
    render()
  }
  status('Preview only · Compute to generate the mesh.')
}

function fit() {
  const radius = Math.hypot(settings.x, settings.y, settings.z)
  const angle = Math.atan(Math.tan(Math.PI / 8) * Math.min(camera.aspect, 1))
  camera.position.sub(controls.target).setLength(radius / Math.sin(angle))
  controls.target.set(0, 0, 0)
  controls.update()
}

function preview(refit = false) {
  invalidate()
  while (samples.length < settings.count) {
    samples.push(Array.from({ length: 3 }, () => Math.random() * 2 - 1))
  }
  points = samples.slice(0, settings.count).map(([x, y, z]) =>
    new THREE.Vector3(x * settings.x, y * settings.y, z * settings.z))
  cloud.geometry.dispose()
  cloud.geometry = new THREE.BufferGeometry().setFromPoints(points)
  if (refit) fit()
  render()
}

for (const [name, title, min, max, value] of fields) {
  settings[name] = value
  const label = document.createElement('div')
  label.className = 'field'
  label.textContent = title
  const number = document.createElement('input')
  const slider = document.createElement('input')
  for (const input of [number, slider]) {
    Object.assign(input, { type: input === number ? 'number' : 'range', min, max, value, required: true })
    input.setAttribute('aria-label', title)
    input.oninput = () => {
      if (!input.validity.valid) return invalidate()
      settings[name] = input.valueAsNumber
      number.value = slider.value = input.value
      preview(name !== 'count')
    }
    label.append(input)
  }
  $('#inputs').append(label)
}

$('#shuffle').onclick = () => {
  samples = []
  preview()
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

function baseUrl(value) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw Error('Enter an HTTP or HTTPS base URL without credentials, query or fragment.')
  url.pathname = url.pathname.replace(/\/*$/, '/')
  return url.href
}

form.onsubmit = async event => {
  event.preventDefault()
  const current = ++revision
  submit.disabled = true
  try {
    RhinoCompute.url = baseUrl(server.value)
    server.value = urls[mode.value] = RhinoCompute.url
    RhinoCompute.apiKey = mode.value === 'remote' ? key.value.trim() : ''
    if (RhinoCompute.apiKey && !server.value.startsWith('https:'))
      throw Error('Use HTTPS for a remote API key.')
    status('Computing mesh…')
    if (!definition) {
      const file = await fetch('delaunay.gh')
      if (!file.ok) throw Error('Could not load delaunay.gh (' + file.status + ').')
      definition = new Uint8Array(await file.arrayBuffer())
    }
    if (current !== revision) return
    const tree = new RhinoCompute.Grasshopper.DataTree('points')
    tree.append([0], points.map(({ x, y, z }) => JSON.stringify({ X: x, Y: y, Z: z })))
    const result = await RhinoCompute.Grasshopper.evaluateDefinition(definition, [tree])
    if (current !== revision) return
    const item = Object.values(result.values?.[0]?.InnerTree ?? {}).flat()[0]
    if (!item) throw Error(result.errors?.join?.(' ') || 'Compute returned no mesh.')
    const decoded = rhino.CommonObject.decode(JSON.parse(item.data))
    let next
    try {
      next = meshToThreejs(decoded, wire)
    } finally {
      decoded?.delete?.()
    }
    invalidate()
    mesh = next
    scene.add(mesh)
    render()
    status(points.length + ' points · ' + mesh.geometry.index.count / 3 + ' triangles')
  } catch (error) {
    if (current === revision) status('Compute failed. ' + error.message, true)
  } finally {
    submit.disabled = false
  }
}

new ResizeObserver(() => {
  const { clientWidth: width, clientHeight: height } = viewport
  if (!width || !height) return
  renderer.setSize(width, height)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
  fit()
  render()
}).observe(viewport)
preview(true)
try {
  rhino = await rhino3dm()
  submit.disabled = false
} catch (error) {
  status('Could not initialize Rhino. ' + error.message, true)
}
