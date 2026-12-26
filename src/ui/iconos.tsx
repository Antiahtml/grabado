/** Dibujos de los botones, en una cuadrícula de 20 × 20. */
const TRAZOS = {
  size: 'M4 11v5h5M16 9V4h-5M4 16 16 4',
  crop: 'M6 2v12h12M2 6h12v12',
  cut: 'M10 2v3M10 8v4M10 15v3M3 4h4v12H3M17 4h-4v12h4',
  join: 'M5.5 14.5l9-9M3 15a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  undo: 'M7 4 3 8l4 4M3 8h9a4.5 4.5 0 0 1 0 9H8',
  redo: 'M13 4l4 4-4 4M17 8H8a4.5 4.5 0 0 0 0 9h4',
  hand: 'M6.5 10V5a1.3 1.3 0 0 1 2.6 0v4M9.1 9V3.5a1.3 1.3 0 0 1 2.6 0V9M11.7 9V4.7a1.3 1.3 0 0 1 2.6 0V12c0 3.5-1.8 5.5-4.8 5.5-2.4 0-3.6-1-4.7-3.2L3 10.8c-.5-1.2 1-2 1.8-1l1.7 2',
  zoom: 'M3 8.5a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M12.5 12.5 17 17M8.5 6v5M6 8.5h5',
  layers: 'M10 3 2.5 7 10 11l7.5-4zM2.5 10.5 10 14.5l7.5-4M2.5 14 10 18l7.5-4',
  chevron: 'M5 12.5l5-5 5 5',
  eye: 'M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10zM7.8 10a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0',
  hidden: 'M3 8c1.5 2.5 4 4 7 4s5.5-1.5 7-4M5 10.7 3.5 13M10 12v3M15 10.7l1.5 2.3',
  close: 'M5 5l10 10M15 5 5 15',
  warning: 'M10 3 2.5 16.5h15zM10 8v4M10 14.2v.3',
  ok: 'M4 10.5 8 14.5 16 5.5',
}
export type NombreIcono = keyof typeof TRAZOS

export function Icono({ name }: { name: NombreIcono }) {
  return (
    <svg className="icono" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={TRAZOS[name]} />
    </svg>
  )
}
