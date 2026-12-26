import { useCallback, useEffect, useRef, useState } from 'react'
import type { Settings } from '../core/settings.ts'
import type { Job, Request, Response, Result } from '../worker.ts'

/** Calcula la matriz en segundo plano. Si hay cambios durante un cálculo, solo se atiende el último. */
export function useMatriz(bitmap: ImageBitmap | undefined, settings: Settings) {
  const [state, setState] = useState<{ result?: Result; failed: boolean; busy: boolean }>({ failed: false, busy: false })
  const link = useRef<{ worker: Worker; busy: boolean; last: number; pending?: Settings }>(undefined)

  const waiting = useRef<{ resolve(f: { name: string; blob: Blob }): void; reject(e: Error): void }>(undefined)
  const [progress, setProgress] = useState<{ done: number; total: number }>()

  /** Prepara los archivos con los ajustes indicados. Solo se atiende una descarga a la vez. */
  const prepare = useCallback((job: Job) => new Promise<{ name: string; blob: Blob }>((resolve, reject) => {
    if (waiting.current) { reject(new Error('ya hay una descarga en marcha')); return }
    waiting.current = { resolve, reject }
    setProgress({ done: 0, total: 1 })
    link.current!.worker.postMessage({ type: 'export', job } satisfies Request)
  }), [])

  useEffect(() => {
    const worker = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' })
    const self = { worker, busy: false, last: 0, pending: undefined as Settings | undefined }
    link.current = self
    worker.onmessage = ({ data }: MessageEvent<Response>) => {
      if (data.type === 'progress') { setProgress({ done: data.done, total: data.total }); return }
      if (data.type === 'export') {
        if (data.file) waiting.current?.resolve(data.file)
        else waiting.current?.reject(new Error(data.error))
        waiting.current = undefined
        setProgress(undefined)
        return
      }
      self.busy = false
      if (self.pending) {
        send(self, self.pending)
        // Se muestra el resultado intermedio para que el ajuste responda mientras se arrastra.
        if (data.result) setState({ result: data.result, failed: false, busy: true })
        return
      }
      if (data.error) console.error(data.error)
      setState((s) => ({ result: data.result ?? s.result, failed: !data.result, busy: false }))
    }
    return () => worker.terminate()
  }, [])

  useEffect(() => {
    if (!bitmap) return
    link.current!.worker.postMessage({ type: 'source', bitmap } satisfies Request)
    setState({ failed: false, busy: true })
  }, [bitmap])

  useEffect(() => {
    const self = link.current!
    if (!bitmap) return
    setState((s) => ({ ...s, busy: true }))
    if (self.busy) self.pending = settings
    else send(self, settings)
  }, [bitmap, settings])

  return { ...state, prepare, progress }
}

function send(self: { worker: Worker; busy: boolean; last: number; pending?: Settings }, settings: Settings) {
  self.busy = true
  self.pending = undefined
  self.worker.postMessage({ type: 'run', id: ++self.last, settings } satisfies Request)
}
