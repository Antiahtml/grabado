import { useCallback, useEffect, useRef, useState } from 'react'
import { cambiar, deshacer, hayPasado, historial, rehacer, type Gesto } from '../core/historial.ts'
import { DEFAULTS, type Settings } from '../core/settings.ts'

/** Ajustes del proyecto, con todos los cambios anteriores para deshacer y rehacer. */
export function useAjustes() {
  const [h, setH] = useState(() => historial<Settings>(DEFAULTS))
  const gesto = useRef<Omit<Gesto, 'time'>>({ id: 0, typed: false })

  useEffect(() => {
    const start = (typed: boolean) => { gesto.current = { id: gesto.current.id + 1, typed } }
    const pointer = () => start(false)
    const key = (e: KeyboardEvent) => start(!(e.target as Element).closest?.('button'))
    // Un clic sin puntero viene del teclado o de un lector de pantalla.
    const click = (e: MouseEvent) => { if (!e.detail) start(false) }
    window.addEventListener('pointerdown', pointer, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('pointerdown', pointer, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('click', click, true)
    }
  }, [])

  const set = useCallback((change: Partial<Settings>) => {
    const now = { ...gesto.current, time: performance.now() }
    setH((x) => cambiar(x, change, now))
  }, [])
  /** Empieza de cero con otra imagen o proyecto. */
  const restart = useCallback((change: Partial<Settings>) => setH((x) => historial({ ...x.now, ...change })), [])

  return {
    settings: h.now, set, restart,
    undo: useCallback(() => setH(deshacer), []), redo: useCallback(() => setH(rehacer), []),
    canUndo: hayPasado(h), canRedo: h.future.length > 0,
  }
}
