import { ca } from './ca.ts'
import { es, type Textos } from './es.ts'
import { eu } from './eu.ts'
import { gl } from './gl.ts'
import { oc } from './oc.ts'

export type { Textos }
export const TEXTOS = { es, ca, gl, eu, oc } satisfies Record<string, Textos>
export type Idioma = keyof typeof TEXTOS
/** Cada idioma, con su propio nombre y su código para el navegador. */
export const IDIOMAS: Record<Idioma, { nombre: string; codigo: string }> = {
  es: { nombre: 'Castellano', codigo: 'es' },
  ca: { nombre: 'Català', codigo: 'ca' },
  gl: { nombre: 'Galego', codigo: 'gl' },
  eu: { nombre: 'Euskara', codigo: 'eu' },
  oc: { nombre: 'Aranés', codigo: 'oc-aranes' },
}
const GUARDADO = 'grabado.idioma'

/** Textos del idioma activo. Quien lo importe recibe siempre el valor actual. */
export let t: Textos = es

export function cambiarIdioma(idioma: Idioma) {
  t = TEXTOS[idioma]
  document.documentElement.lang = IDIOMAS[idioma].codigo
  // Con el almacenamiento bloqueado, el idioma simplemente no se recuerda.
  try { localStorage.setItem(GUARDADO, idioma) } catch { /* sin almacenamiento */ }
}

const conocido = (v: string | null | undefined): v is Idioma => Boolean(v && Object.hasOwn(TEXTOS, v))

/** El elegido otra vez, el primero del navegador que esté disponible o el castellano. */
export function idiomaInicial(preferidos: readonly string[] = navigator.languages): Idioma {
  try {
    const guardado = localStorage.getItem(GUARDADO)
    if (conocido(guardado)) return guardado
  } catch { /* sin almacenamiento */ }
  return preferidos.map((l) => l.toLowerCase().split('-')[0]).find(conocido) ?? 'es'
}
