// Import libraries
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls'
import rhino3dm from 'rhino3dm'
import { unpack } from './compute.js'

const viewport = document.querySelector('main')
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

const rhino = await rhino3dm()
const points = new THREE.PointsMaterial({ color: 0xe25028, size: 5, sizeAttenuation: false })
const line = new THREE.LineBasicMaterial({ color: 0x134661 })
const surface = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide })
const wire = new THREE.MeshBasicMaterial({ color: 0x00766e, wireframe: true })
const outputs = new THREE.Group()
const preview = new THREE.Points(new THREE.BufferGeometry(), points)
scene.add(outputs, preview)

function xyz(p) { return new THREE.Vector3(p.X, p.Y, p.Z) }

export function previewPoints(list) {
  preview.geometry.dispose()
  preview.geometry = new THREE.BufferGeometry().setFromPoints(list.map(xyz))
  render()
}

export function fit() {
  const box = new THREE.Box3().setFromObject(scene)
  if (box.isEmpty()) return
  const { center, radius } = box.getBoundingSphere(new THREE.Sphere())
  const angle = Math.atan(Math.tan(Math.PI / 8) * Math.min(camera.aspect, 1))
  const distance = (radius || 1) / Math.sin(angle)
  camera.position.sub(controls.target).setLength(distance).add(center)
  camera.near = distance / 1000
  camera.far = distance * 100
  camera.updateProjectionMatrix()
  controls.target.copy(center)
  controls.update()
  render()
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

const checkbox = document.querySelector('#wire')
checkbox.onchange = () => {
  outputs.traverse(obj => { if (obj.isMesh) obj.material = checkbox.checked ? wire : surface })
  render()
}

function meshObject(mesh) {
  const buffers = mesh.toThreejsBuffers(false)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(buffers.position, 3))
  geometry.setIndex(new THREE.BufferAttribute(buffers.index, 1))
  geometry.computeVertexNormals()
  return new THREE.Mesh(geometry, checkbox.checked ? wire : surface)
}

function polyline(vertices) {
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(vertices), line)
}

function drawCurve(curve) {
  const { T0, T1 } = curve.domain
  const steps = curve instanceof rhino.LineCurve ? 1 : 100
  return polyline(Array.from({ length: steps + 1 }, (_, i) =>
    xyz(curve.pointAt(T0 + (T1 - T0) * i / steps))))
}

// Convert Rhino objects to Three.js buffers before freeing the WASM objects.
function geometry(data) {
  if (data?.From && data?.To) return polyline([xyz(data.From), xyz(data.To)])
  if (!data?.archive3dm && !data?.opennurbs) return
  const obj = rhino.CommonObject.decode(data)
  try {
    if (obj instanceof rhino.Mesh) return meshObject(obj)
    if (obj instanceof rhino.PointCloud) {
      const buffer = new THREE.BufferGeometry()
      buffer.setAttribute('position', new THREE.BufferAttribute(obj.toThreejsBuffers(false).position, 3))
      return new THREE.Points(buffer, points)
    }
    if (obj instanceof rhino.Curve) return drawCurve(obj)
    if (obj instanceof rhino.Brep) {
      const group = new THREE.Group()
      const faces = obj.faces
      for (let i = 0; i < faces.count; i++) {
        const face = faces.get(i)
        const mesh = face.getMesh(rhino.MeshType.Render)
        if (mesh) group.add(meshObject(mesh))
        mesh?.delete()
        face.delete()
      }
      // Some Breps have no cached render mesh. Show their edges instead.
      if (group.children.length < faces.count) {
        const edges = obj.edges
        for (let i = 0; i < edges.count; i++) {
          const edge = edges.get(i)
          group.add(drawCurve(edge))
          edge.delete()
        }
        edges.delete()
      }
      faces.delete()
      if (group.children.length) return group
    }
    // Sample an untrimmed surface on a regular UV grid.
    if (obj instanceof rhino.Surface) {
      const { T0: u0, T1: u1 } = obj.domain(0)
      const { T0: v0, T1: v1 } = obj.domain(1)
      const grid = new THREE.PlaneGeometry(1, 1, 32, 32)
      const { position, uv } = grid.attributes
      for (let i = 0; i < position.count; i++) {
        const u = u0 + uv.getX(i) * (u1 - u0)
        const v = v0 + uv.getY(i) * (v1 - v0)
        const { X, Y, Z } = obj.pointAt(u, v)
        position.setXYZ(i, X, Y, Z)
      }
      grid.computeVertexNormals()
      return new THREE.Mesh(grid, checkbox.checked ? wire : surface)
    }
  } finally { obj?.delete() }
}

const panel = document.querySelector('#outputs')
export function clearOutputs() {
  outputs.traverse(obj => obj.geometry?.dispose())
  outputs.clear()
  panel.replaceChildren()
  render()
}

export function showOutputs(values) {
  const hidden = new Set([...panel.querySelectorAll('input:not(:checked)')].map(box => box.value))
  clearOutputs()
  for (const { ParamName, InnerTree } of values) {
    const group = new THREE.Group()
    const vertices = []
    const info = []
    for (const [path, items] of Object.entries(InnerTree)) {
      for (const item of items) {
        const data = unpack(item)
        if (data?.X != null && data.Y != null && data.Z != null && !/Vector/i.test(item.type)) {
          vertices.push(xyz(data))
          continue
        }
        try {
          const object = geometry(data)
          if (object) group.add(object)
          else info.push(path + ' · ' + (data?.archive3dm ? 'No preview for ' + item.type :
            typeof data === 'string' ? data : JSON.stringify(data)))
        } catch (error) { info.push(path + ' · ' + error.message) }
      }
    }
    if (vertices.length) group.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(vertices), points))
    outputs.add(group)
    const label = document.createElement('label')
    const box = document.createElement('input')
    const details = document.createElement('small')
    details.textContent = info.join('\n')
    box.type = 'checkbox'
    box.value = ParamName
    box.checked = !hidden.has(ParamName)
    box.onchange = () => {
      group.visible = box.checked
      details.hidden = !box.checked
      render()
    }
    label.append(box, ' ' + ParamName)
    panel.append(label, details)
    box.onchange()
  }
  render()
  return !new THREE.Box3().setFromObject(outputs).isEmpty()
}
