import { describe, expect, it } from 'vitest'
import { divide } from '../src/core/division.ts'
import { toPlan } from '../src/core/plan.ts'
import { DEFAULTS } from '../src/core/settings.ts'
import { idiomaInicial, TEXTOS, type Idioma } from '../src/ui/textos/index.ts'

const others = (Object.keys(TEXTOS) as Idioma[]).filter((k) => k !== 'es')
type Tree = Record<string, unknown>
/** Recorre los textos y llama a cada función con valores de ejemplo de su mismo tipo. */
function each(a: unknown, b: unknown, path: string, visit: (es: string, other: string, path: string) => void) {
  if (typeof a === 'string') return visit(a, b as string, path)
  if (typeof a === 'object' && a) {
    expect(Object.keys(b as Tree), path).toEqual(Object.keys(a))
    for (const k of Object.keys(a)) each((a as Tree)[k], (b as Tree)[k], `${path}.${k}`, visit)
  }
}

describe('idiomas', () => {
  it.each(others)('%s tiene los mismos textos y ninguno vacío', (id) => {
    let same = 0, total = 0
    each(TEXTOS.es, TEXTOS[id], id, (es, other, path) => {
      expect(other.trim(), path).not.toBe('')
      total++
      if (es === other) same++
    })
    expect(same / total).toBeLessThan(0.45)
  })

  it.each(Object.keys(TEXTOS) as Idioma[])('%s conserva los datos en los textos con números', (id) => {
    const t = TEXTOS[id]
    for (const c of [1, 6]) {
      const mustHave: [string, string[]][] = [
        [t.split(c + 1, 300, 225.5), [String(c + 1), '300', '225,5']], [t.lines(c + 1, 0.45), [String(c + 1), '0,45']],
        [t.gaps(c + 1, 0.45), [String(c + 1), '0,45']], [t.thickened(c + 1, 0.45), [String(c + 1), '0,45']],
        [t.pinsNeeded(c + 1, 15, 1.95), [String(c + 1), '15', '1,95']], [t.tooBig(['A1', 'B2']), ['A1', 'B2']],
        [t.cutName('x', c), [String(c)]], [t.looseFile('C3', 'STL'), ['C3', 'STL']], [t.thinBase(3.2), ['3,2']],
        [t.plan.page(c, 9), [String(c), '9']], [t.plan.stepList(c + 1, 15).join(), [String(c + 1), '15']], [t.heavyStep(31), ['31']],
      ]
      for (const [text, parts] of mustHave) for (const p of parts) expect(text).toContain(p)
    }
    expect(t.cutName('x', 1)).not.toBe(t.cutName('y', 1))
    expect(t.plan.stepList(0, 0)).toHaveLength(4)
  })

  it.each(Object.keys(TEXTOS) as Idioma[])('%s genera el plano en PDF', async (id) => {
    const settings = { ...DEFAULTS, bedWidth: 140, bedDepth: 200 }, size = { width: 300, height: 220 }
    for (const s of [settings, { ...settings, pins: false, labels: false, mirror: false }]) {
      const pdf = await toPlan({ name: 'mar', size, settings: s, division: divide(size, s), loops: [], texts: TEXTOS[id].plan })
      expect(pdf.length).toBeGreaterThan(1000)
    }
  })

  it('elige el idioma del navegador y, si no está, castellano', () => {
    expect(idiomaInicial(['en-US', 'eu-ES', 'es'])).toBe('eu')
    expect(idiomaInicial(['oc-aranes'])).toBe('oc')
    expect(idiomaInicial(['fr', 'constructor'])).toBe('es')
  })
})
