import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { acercar, mover, type Camara } from './camara.ts'

export interface Encuadre {
  camara: Camara
  onCamara: (change: (c: Camara) => Camara) => void
  /** Herramienta de navegación elegida. Sin ella se puede navegar igual con la rueda, el espacio o dos dedos. */
  nav?: 'hand' | 'zoom'
}
interface Punto { x: number; y: number }

/** Controles que usan el espacio o las flechas para lo suyo. */
export const escribiendo = (el: Element) => el.matches('input[type=number], select, textarea')
const ocupado = (el: Element) => escribiendo(el) || Boolean(el.closest('dialog, [role=menu]')) || (el !== document.body && el.matches(':focus-visible'))
const FLECHAS: Record<string, [number, number]> = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

/** Zona de trabajo de las vistas planas: se acerca, se aleja y se mueve sobre todo lo que contiene. */
export function Lienzo({ encuadre: { camara, onCamara, nav }, fitRef, children }: { encuadre: Encuadre; fitRef: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null)
  const [space, setSpace] = useState(false)
  const [moving, setMoving] = useState(false)
  const [out, setOut] = useState(false)
  /** Punteros que están moviendo el dibujo. */
  const held = useRef(new Map<number, Punto>())
  /** Dedos apoyados, con el elemento que tocaron. */
  const fingers = useRef(new Map<number, Punto & { target: Element }>())
  const annulling = useRef(false)
  const latest = useRef({ onCamara, nav })
  latest.current = { onCamara, nav }

  const room = () => fitRef.current!.getBoundingClientRect()
  const fromCentre = (p: Punto): Punto => {
    const r = room()
    return { x: p.x - r.x - r.width / 2, y: p.y - r.y - r.height / 2 }
  }
  const pan = (dx: number, dy: number) => {
    const box = room()
    latest.current.onCamara((c) => mover(c, dx, dy, box))
  }
  const zoomAt = (factor: number, p: Punto) => {
    const at = fromCentre(p)
    latest.current.onCamara((c) => acercar(c, factor, at))
  }
  const live = useRef({ pan, zoomAt })
  live.current = { pan, zoomAt }

  useEffect(() => {
    const el = outer.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const unit = e.deltaMode ? 16 : 1
      if (e.ctrlKey || e.metaKey || e.altKey) {
        const d = Math.max(-40, Math.min(40, (e.deltaY || e.deltaX) * unit))
        live.current.zoomAt(Math.exp(-d * 0.01), { x: e.clientX, y: e.clientY })
      } else if (e.shiftKey && !e.deltaX) live.current.pan(-e.deltaY * unit, 0)
      else live.current.pan(-e.deltaX * unit, -e.deltaY * unit)
    }
    // Safari avisa del pellizco en el panel táctil con sus propios eventos.
    let scale = 1
    const gesture = (e: Event) => {
      e.preventDefault()
      const g = e as Event & { scale: number; clientX: number; clientY: number }
      if (e.type === 'gesturechange' && !fingers.current.size) live.current.zoomAt(g.scale / scale, { x: g.clientX, y: g.clientY })
      scale = e.type === 'gesturestart' ? 1 : g.scale
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('gesturestart', gesture)
    el.addEventListener('gesturechange', gesture)

    const down = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setOut(true)
      const target = e.target as Element
      if (e.ctrlKey || e.metaKey || e.altKey || ocupado(target)) return
      const arrow = latest.current.nav === 'hand' ? FLECHAS[e.key] : undefined
      if (e.key === ' ') setSpace(true)
      else if (arrow) live.current.pan(arrow[0] * 40, arrow[1] * 40)
      else return
      e.preventDefault()
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setOut(false)
      if (e.key !== ' ') return
      // Firefox pulsa el botón con el foco al soltar la tecla.
      if (!ocupado(e.target as Element)) e.preventDefault()
      setSpace(false)
    }
    const leave = () => { setSpace(false); setOut(false) }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', leave)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('gesturestart', gesture)
      el.removeEventListener('gesturechange', gesture)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', leave)
    }
  }, [])

  const take = (id: number, p: Punto) => {
    outer.current!.setPointerCapture(id)
    // Copia: la posición del dedo se actualiza aparte.
    held.current.set(id, { x: p.x, y: p.y })
    setMoving(true)
  }
  // En la fase de captura: así se decide antes que las herramientas que hay dentro.
  const start = (e: PointerEvent) => {
    const p = { x: e.clientX, y: e.clientY }
    if (e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, { ...p, target: e.target as Element })
      if (fingers.current.size === 2) {
        e.stopPropagation()
        annulling.current = true
        for (const [id, f] of fingers.current) {
          // El primer dedo pudo empezar un corte o un arrastre: se anula.
          if (id !== e.pointerId && !held.current.has(id)) f.target.dispatchEvent(new window.PointerEvent('pointercancel', { pointerId: id, bubbles: true }))
        }
        annulling.current = false
        for (const [id, f] of fingers.current) take(id, f)
        return
      }
      if (fingers.current.size > 2) return e.stopPropagation()
    }
    const drag = e.button === 1 || (e.button === 0 && (space || nav === 'hand'))
    if (drag) {
      e.preventDefault()
      e.stopPropagation()
      take(e.pointerId, p)
    } else if (e.button === 0 && nav === 'zoom') {
      e.stopPropagation()
      zoomAt(e.altKey ? 1 / 1.5 : 1.5, p)
    }
  }
  const move = (e: PointerEvent) => {
    const p = { x: e.clientX, y: e.clientY }
    const finger = fingers.current.get(e.pointerId)
    if (finger) Object.assign(finger, p)
    const before = held.current.get(e.pointerId)
    if (!before) return
    e.stopPropagation()
    const other = [...held.current].find(([id]) => id !== e.pointerId)?.[1]
    held.current.set(e.pointerId, p)
    if (!other) return pan(p.x - before.x, p.y - before.y)
    const reach = (a: Punto) => Math.max(1, Math.hypot(a.x - other.x, a.y - other.y))
    pan((p.x - before.x) / 2, (p.y - before.y) / 2)
    zoomAt(reach(p) / reach(before), { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 })
  }
  const end = (e: PointerEvent) => {
    // El aviso de anulación que envía `start` no levanta el dedo.
    if (!annulling.current) fingers.current.delete(e.pointerId)
    if (!held.current.delete(e.pointerId)) return
    e.stopPropagation()
    if (!held.current.size) setMoving(false)
  }

  const mode = moving ? 'moviendo' : space || nav === 'hand' ? 'mano' : nav === 'zoom' ? (out ? 'alejando' : 'acercando') : ''
  return (
    <div className={`lienzo ${mode}`} ref={outer} onPointerDownCapture={start} onPointerMoveCapture={move} onPointerUpCapture={end} onPointerCancelCapture={end}>
      <div className="encaje" ref={fitRef}>
        <div className="mundo" style={{ transform: `translate(${Math.round(camara.x)}px, ${Math.round(camara.y)}px)` }}>{children}</div>
      </div>
    </div>
  )
}
