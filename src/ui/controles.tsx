import { useEffect, useId, useState, type ReactNode } from 'react'
import { IDIOMAS, type Idioma } from './textos/index.ts'

interface NumberProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange: (v: number) => void
}

const decimals = (step: number) => (String(step).split('.')[1] ?? '').length

function useDraft({ value, min, max, step, onChange }: NumberProps) {
  const shown = String(+value.toFixed(decimals(step)))
  const [draft, setDraft] = useState(shown)
  useEffect(() => setDraft(shown), [shown])
  // Los valores fuera de rango solo se corrigen al terminar de escribir.
  const commit = () => {
    const v = parseFloat(draft.replace(',', '.'))
    if (Number.isFinite(v) && draft !== shown) onChange(Math.min(max, Math.max(min, v)))
    setDraft(shown)
  }
  return {
    type: 'number', inputMode: 'decimal', min, max, step, value: draft,
    onChange: (e: { target: HTMLInputElement }) => {
      setDraft(e.target.value)
      const v = e.target.valueAsNumber
      if (v >= min && v <= max) onChange(v)
    },
    onBlur: commit,
    onKeyDown: (e: { key: string }) => { if (e.key === 'Enter') commit() },
  } as const
}

export function Medida(props: NumberProps) {
  const id = useId()
  return (
    <div className="medida">
      <label htmlFor={id}>{props.label}</label>
      <span><input id={id} {...useDraft(props)} /> {props.unit}</span>
    </div>
  )
}

export function Deslizador(props: NumberProps & { hint?: string; ends?: string[] }) {
  const id = useId()
  const { label, value, min, max, step, unit, hint, ends, onChange } = props
  const field = useDraft(props)
  return (
    <div className="deslizador">
      <div className="fila">
        <label htmlFor={id}>{label}</label>
        {!ends && <span><input aria-label={label} {...field} /> {unit}</span>}
      </div>
      <input
        id={id} type="range" min={min} max={max} step={step} value={value}
        aria-describedby={hint ? `${id}-h` : undefined}
        onChange={(e) => onChange(+e.target.value)}
      />
      {ends && <div className="fila extremos"><span>{ends[0]}</span><span>{ends[1]}</span></div>}
      {hint && <p className="ayuda" id={`${id}-h`}>{hint}</p>}
    </div>
  )
}

export function Casilla({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <div className="casilla">
      <label><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
      {hint && <p className="ayuda">{hint}</p>}
    </div>
  )
}

/** Papel con un grupo de controles. En pantallas pequeñas solo se ve el activo. */
export function Grupo({ id, active, title, children }: { id: string; active: string; title: string; children: ReactNode }) {
  return <section className={`grupo ${id} ${id === active ? 'activo' : ''}`}><h2>{title}</h2>{children}</section>
}

const FUENTES = ['alfa', 'maquina', 'anton', 'abril', 'mono', 'anton', 'alfa']

/** Nombre compuesto con letras recortadas de distintas publicaciones. */
export function Titulo({ text }: { text: string }) {
  return (
    <h1 className="titulo" aria-label={text}>
      {[...text].map((letter, i) => <span key={i} aria-hidden="true" className={FUENTES[i % FUENTES.length]}>{letter}</span>)}
    </h1>
  )
}

export function SelectorIdioma({ label, value, onChange }: { label: string; value: Idioma; onChange: (v: Idioma) => void }) {
  return (
    <select className="idioma" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Idioma)}>
      {Object.entries(IDIOMAS).map(([id, { nombre, codigo }]) => <option key={id} value={id} lang={codigo}>{nombre}</option>)}
    </select>
  )
}
