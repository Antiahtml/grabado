import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Icono } from './iconos.tsx'

export interface Opcion {
  label: string
  onClick: () => void
  /** Con valor, la opción muestra si está elegida. */
  checked?: boolean
  disabled?: boolean
  hint?: string
  lang?: string
  /** Atajo de teclado, tal como se lee. */
  keys?: string
}
/** `null` separa grupos de opciones. */
export interface Menu { id: string; label: string; items: (Opcion | null)[] }

/** Cierra algo desplegado al pulsar fuera. */
function useFuera(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!open) return
    const outside = (e: globalThis.PointerEvent) => { if (!ref.current?.contains(e.target as Node)) latest.current() }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open, ref])
}

export function BarraMenus({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<number>()
  const bar = useRef<HTMLDivElement>(null)
  const id = useId()
  useFuera(open !== undefined, bar, () => setOpen(undefined))
  const items = () => [...bar.current!.querySelectorAll<HTMLButtonElement>('[role=menu] button:not(:disabled)')]
  const trigger = (i: number) => bar.current!.querySelectorAll<HTMLButtonElement>('[aria-haspopup]')[i]
  useEffect(() => { if (open !== undefined) items()[0]?.focus() }, [open])

  const onKeyDown = (e: KeyboardEvent) => {
    if (open === undefined) return
    if (e.key === 'Tab') return setOpen(undefined)
    const list = items(), at = list.indexOf(document.activeElement as HTMLButtonElement), last = list.length - 1
    const focus = { ArrowDown: at === last ? 0 : at + 1, ArrowUp: at <= 0 ? last : at - 1, Home: 0, End: last }[e.key]
    const next = { ArrowRight: (open + 1) % menus.length, ArrowLeft: (open + menus.length - 1) % menus.length }[e.key]
    if (focus !== undefined) list[focus]?.focus()
    else if (next !== undefined) setOpen(next)
    else if (e.key === 'Escape') {
      trigger(open).focus()
      setOpen(undefined)
    } else return
    e.preventDefault()
  }

  return (
    <div className="menus" ref={bar} onKeyDown={onKeyDown}>
      {menus.map((menu, i) => (
        <div key={menu.id}>
          <button
            type="button" id={id + menu.id} aria-haspopup="menu" aria-expanded={open === i}
            // Sin esto, el botón quitaría el foco al menú antes del clic.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen(open === i ? undefined : i)}
            onPointerEnter={(e) => { if (open !== undefined && e.pointerType === 'mouse') setOpen(i) }}
          >
            {menu.label}
          </button>
          {open === i && (
            <div className="desplegado" role="menu" aria-labelledby={id + menu.id}>
              {menu.items.map((item, j) => (item ? (
                <button
                  key={j} type="button" tabIndex={-1} disabled={item.disabled} title={item.hint} lang={item.lang}
                  {...(item.checked === undefined ? { role: 'menuitem' } : { role: 'menuitemcheckbox', 'aria-checked': item.checked })}
                  onClick={() => {
                    trigger(i).focus()
                    setOpen(undefined)
                    item.onClick()
                  }}
                >
                  <span className="marca">{item.checked && <Icono name="ok" />}</span>
                  {item.label}
                  {item.keys && <kbd>{item.keys}</kbd>}
                </button>
              ) : <hr key={j} />))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** Botón de la barra inferior que abre una lista hacia arriba. */
export function Emergente({ label, title, className, children }: { label: ReactNode; title: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useFuera(open, box, () => setOpen(false))
  return (
    <div
      className={`emergente ${className ?? ''}`} ref={box}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        setOpen(false)
        box.current!.querySelector('button')!.focus()
      }}
    >
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{label}</button>
      {open && <section className="globo" aria-label={title}>{children}</section>}
    </div>
  )
}

/** Ventana centrada sobre el resto del programa. */
export function Ventana({ open, title, close, onClose, children }: { open: boolean; title: string; close: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="ventana" aria-labelledby={id} onClose={onClose} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      {open && (
        <div>
          <div className="fila">
            <h2 id={id}>{title}</h2>
            <button type="button" className="solo-icono" aria-label={close} title={close} onClick={onClose}><Icono name="close" /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}
