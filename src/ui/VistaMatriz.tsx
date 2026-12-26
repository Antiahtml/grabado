import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Result } from '../worker.ts'
import { t } from './textos/index.ts'

type View = 'iso' | 'top' | 'side' | 'under'
const DIRECTIONS: Record<View, [number, number, number]> = { iso: [0.35, -0.8, 0.75], top: [0, -0.001, 1], side: [0, -1, 0.06], under: [0, 0.3, -1] }
/** Hueco entre piezas al separarlas, respecto al lado mayor de la matriz. */
const GAP = 0.07

interface Scene { look(view: View): void; show(result: Result, apart: boolean): void; dispose(): void }

function createScene(host: HTMLElement): Scene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  host.append(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, 1, 10000)
  camera.up.set(0, 0, 1)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.6))
  const sun = new THREE.DirectionalLight(0xffffff, 2.2)
  sun.position.set(-0.7, -1, 1.1)
  scene.add(sun)
  const materials = [
    new THREE.MeshStandardMaterial({ color: 0x24211f, roughness: 0.55 }),
    new THREE.MeshStandardMaterial({ color: 0xd3a874, roughness: 0.9 }),
  ]
  const group = new THREE.Group()
  scene.add(group)
  const clear = () => {
    for (const m of group.children as THREE.Mesh[]) m.geometry.dispose()
    group.clear()
  }
  const controls = new OrbitControls(camera, renderer.domElement)
  let queued = 0, radius = 0
  const draw = () => {
    queued ||= requestAnimationFrame(() => { queued = 0; renderer.render(scene, camera) })
  }
  controls.addEventListener('change', draw)

  let last: View = 'iso'
  const look = (view: View) => {
    last = view
    const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * Math.min(1, camera.aspect))
    const d = new THREE.Vector3(...DIRECTIONS[view]).normalize().multiplyScalar((radius / Math.sin(half)) * 0.82)
    controls.target.set(0, 0, 0)
    camera.position.copy(d)
    controls.minDistance = radius * 0.15
    controls.maxDistance = radius * 12
    controls.update()
    draw()
  }
  const watch = new ResizeObserver(([{ contentRect: r }]) => {
    if (!r.width || !r.height) return
    renderer.setSize(r.width, r.height)
    camera.aspect = r.width / r.height
    camera.updateProjectionMatrix()
    draw()
  })
  watch.observe(host)

  return {
    look,
    show({ pieces, size }, apart) {
      clear()
      const gap = apart ? Math.max(size.width, size.height) * GAP : 0
      const cols = Math.max(...pieces.map((p) => p.layout.col)), rows = Math.max(...pieces.map((p) => p.layout.row))
      const width = size.width + gap * cols, height = size.height + gap * rows
      for (const { positions, darkVertices, layout } of pieces) {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        g.computeVertexNormals()
        g.addGroup(0, darkVertices, 0)
        g.addGroup(darkVertices, positions.length / 3 - darkVertices, 1)
        const mesh = new THREE.Mesh(g, materials)
        mesh.position.set(layout.x + gap * layout.col - width / 2, layout.y + gap * (rows - layout.row) - height / 2, 0)
        group.add(mesh)
      }
      const next = Math.hypot(width, height) / 2
      // Solo se recoloca la cámara si cambia el tamaño: así no salta al tocar otros ajustes.
      if (Math.abs(next - radius) > next * 0.01) {
        radius = next
        look(last)
      }
      draw()
    },
    dispose() {
      cancelAnimationFrame(queued)
      watch.disconnect()
      controls.dispose()
      clear()
      materials.forEach((m) => m.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

export function VistaMatriz({ result, apart, children }: { result: Result; apart: boolean; children?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene>(undefined)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    try {
      scene.current = createScene(host.current!)
    } catch {
      setFailed(true)
    }
    return () => {
      scene.current?.dispose()
      scene.current = undefined
    }
  }, [])
  useEffect(() => scene.current?.show(result, apart), [result, apart])

  if (failed) return <p className="aviso-vista">{t.no3d}</p>
  return (
    <>
      <div className="escena" ref={host} role="img" aria-label={t.plateAlt} />
      <div className="flotante abajo">
        {(['iso', 'top', 'side', 'under'] as const).map((v) => (
          <button key={v} type="button" onClick={() => scene.current?.look(v)}>{t[v]}</button>
        ))}
        {children}
      </div>
    </>
  )
}
