import { Icono } from './iconos.tsx'
import { t } from './textos/index.ts'

/** Capas de las vistas planas, de arriba abajo. */
export const CAPAS = ['notices', 'cuts', 'relief', 'original', 'bed'] as const
export type Capa = (typeof CAPAS)[number]
export type Capas = Record<Capa, boolean>
export const CAPAS_INICIALES: Capas = { notices: true, cuts: true, relief: true, original: false, bed: true }

const EN_VISTA: Record<string, readonly Capa[]> = { pieces: CAPAS, image: ['notices', 'relief', 'original'] }
/** En el recorte y en 3D no hay capas que mostrar u ocultar. */
export const tieneCapa = (view: string, id: Capa) => Boolean(EN_VISTA[view]?.includes(id))

/** Móvil, como en los estilos: aquí las capas abiertas ocupan el sitio de los ajustes. */
export const MOVIL = '(max-width: 560px), (max-height: 500px) and (orientation: landscape)'
/** Empieza plegado donde quitaría sitio a los ajustes. En tableta vertical van al lado. */
export const capasDesplegadas = () => !matchMedia(MOVIL).matches && (innerWidth <= 860 || innerHeight >= 850)

interface Props { view: string; layers: Capas; onLayer: (id: Capa, on: boolean) => void; open: boolean; onOpen: (open: boolean) => void }
export function PanelCapas({ view, layers, onLayer, open, onOpen }: Props) {
  const comparing = layers.original && layers.relief && tieneCapa(view, 'original')
  return (
    <section className={`capas ${open ? 'abiertas' : ''}`}>
      <h2><button type="button" aria-expanded={open} onClick={() => onOpen(!open)}><Icono name="layers" /><span>{t.layers}</span><Icono name="chevron" /></button></h2>
      {open && (
        <div>
          {CAPAS.map((id) => (
            <button key={id} type="button" className="capa" role="switch" aria-checked={layers[id]} disabled={!tieneCapa(view, id)} onClick={() => onLayer(id, !layers[id])}>
              <Icono name={layers[id] ? 'eye' : 'hidden'} />{t.layerNames[id]}
            </button>
          ))}
          {comparing && <p className="ayuda comparar">{t.compareHint}</p>}
        </div>
      )}
    </section>
  )
}
