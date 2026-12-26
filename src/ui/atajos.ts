import { useEffect, useRef } from 'react'
import { escribiendo } from './Lienzo.tsx'

const MAC = typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform)
export const CTRL = MAC ? '⌘' : 'Ctrl'

/** Combinaciones, con `mod` en lugar de ⌘ o Ctrl. El zoom no usa `mod` para no quitarle el suyo al navegador. */
export const ATAJOS = {
  open: 'mod+o', save: 'mod+s', export: 'mod+e', undo: 'mod+z', redo: MAC ? 'mod+shift+z' : 'mod+y',
  size: 'v', crop: 'c', cut: 'k', join: 'u', hand: 'h', zoom: 'z',
  zoomIn: '+', zoomOut: '-', fit: '0',
} as const
export type Atajo = keyof typeof ATAJOS
const OTROS: Record<string, Atajo> = { 'mod+shift+z': 'redo', 'mod+y': 'redo', '=': 'zoomIn', _: 'zoomOut' }
const POR_TECLA: Record<string, Atajo> = { ...OTROS, ...Object.fromEntries(Object.entries(ATAJOS).map(([id, keys]) => [keys, id as Atajo])) }

/** Tal como se lee en los menús. */
export const tecla = (id: Atajo) => {
  const keys: string = ATAJOS[id]
  const shown = keys.split(/\+(?=.)/).map((k) => (k === 'mod' ? CTRL : k === 'shift' ? '⇧' : k.toUpperCase()))
  return MAC ? shown.sort((a, b) => Number(b === '⇧') - Number(a === '⇧')).join('') : shown.join('+')
}

export function atajoDe(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): Atajo | undefined {
  if (e.altKey) return undefined
  const key = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey
  // En muchos teclados, «+» ya necesita la tecla de mayúsculas.
  const shift = e.shiftKey && key.toUpperCase() !== key
  const id = [mod && 'mod', shift && 'shift', key].filter(Boolean).join('+')
  return Object.hasOwn(POR_TECLA, id) ? POR_TECLA[id] : undefined
}

/** Atiende los atajos en todo el programa. Sin `run`, no hace nada. */
export function useAtajos() {
  const run = useRef<(id: Atajo) => void>(undefined)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const id = run.current && !e.defaultPrevented ? atajoDe(e) : undefined
      if (!id) return
      const target = e.target as Element
      const command = ATAJOS[id].startsWith('mod')
      if (target.closest('dialog') || (!command && (escribiendo(target) || target.closest('[role=menu]')))) return
      e.preventDefault()
      if (!e.repeat || ['undo', 'redo', 'zoomIn', 'zoomOut'].includes(id)) run.current!(id)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
  return run
}
