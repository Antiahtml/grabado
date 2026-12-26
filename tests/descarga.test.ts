import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { cutPieces, divide } from '../src/core/division.ts'
import { pieceFile, slug, zipFiles } from '../src/core/files.ts'
import { toPlan } from '../src/core/plan.ts'
import { packProject, ProjectError, readSettings, unpackProject } from '../src/core/project.ts'
import { DEFAULTS, LIMITS, type Settings } from '../src/core/settings.ts'
import { TEXTOS } from '../src/ui/textos/index.ts'

const size = { width: 300, height: 200 }
const settings: Settings = {
  ...DEFAULTS, base: 5, threshold: 90, mirror: false, rotation: 90, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 },
  cutMode: 'manual', cutsX: [0.25, 0.5], cutsY: [0.5],
}
const image = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256)

describe('archivos', () => {
  it('da nombres válidos en cualquier sistema', () => {
    expect(slug('Peña & cañón (1).final.PNG')).toBe('Pena-canon-1-final')
    expect(slug('../../日本.png')).toBe('matriz')
  })

  it('comprime y recupera cada pieza intacta', async () => {
    const pieces = cutPieces([], size, settings)
    const files = pieces.flatMap((p) => (['step', 'stl', 'dxf'] as const).map((f) => pieceFile(p, f, 'mar', p.layout.code)))
    const zip = unzipSync(new Uint8Array(await (await zipFiles(files)).arrayBuffer()))
    expect(Object.keys(zip)).toHaveLength(18)
    for (const f of files) expect(zip[f.name]).toEqual(f.bytes)
    expect(strFromU8(zip['mar-B3.step'])).toContain("MANIFOLD_SOLID_BREP('mar-B3'")
    expect(pieceFile(pieces[0], 'stl', 'mar').name).toBe('mar.stl')
  })
})

describe('proyecto', () => {
  it('recupera la imagen y todos los ajustes', () => {
    const back = unpackProject(packProject({ name: 'Peña.PNG', image, settings, formats: ['dxf'] }))
    expect(back).toEqual({ name: 'Peña.PNG', image, settings, formats: ['dxf'] })
  })

  it('rechaza archivos dañados, ajenos o de versiones futuras', () => {
    const zip = (data: unknown, name = 'imagen.png') => zipSync({ 'proyecto.json': strToU8(JSON.stringify(data)), [name]: image })
    const reason = (bytes: Uint8Array) => { try { unpackProject(bytes) } catch (e) { return (e as ProjectError).reason } }
    expect(reason(image)).toBe('invalid')
    expect(reason(new Uint8Array())).toBe('invalid')
    expect(reason(zip({ app: 'otra', version: 1 }))).toBe('invalid')
    expect(reason(zip({ app: 'grabado', version: 1 }, 'virus.exe'))).toBe('invalid')
    expect(reason(zip({ app: 'grabado', version: 2 }))).toBe('newer')
    expect(reason(packProject({ name: 'a.png', image, settings, formats: [] }).slice(0, 3000))).toBe('invalid')
  })

  it('corrige valores imposibles y completa los que faltan', () => {
    const s = readSettings({
      base: 1e9, relief: 'mucho', bedWidth: -5, mirror: 0, cutsX: [0.7, 'x', 0.2, 0.2, 4], crop: { x: 0.9, y: 0, w: 0.9, h: 1 }, cutMode: 'rm', otro: 1,
    })
    expect(s).toEqual({ ...DEFAULTS, base: LIMITS.base.max, bedWidth: LIMITS.bedWidth.min, cutsX: [0.2, 0.7] })
    expect(readSettings(null)).toEqual(DEFAULTS)
  })

  it('tiene límites para todos los ajustes numéricos', () => {
    expect(Object.keys(LIMITS).sort()).toEqual(Object.entries(DEFAULTS).filter(([, v]) => typeof v === 'number').map(([k]) => k).sort())
  })
})

describe('plano', () => {
  it('cabe en dos páginas y crece con la lista de piezas', async () => {
    const plan = async (s: Settings, mm = size) => PDFDocument.load(await toPlan({ name: 'mar', size: mm, settings: s, division: divide(mm, s), loops: [], texts: TEXTOS.es.plan }))
    expect((await plan(settings)).getPageCount()).toBe(2)
    expect((await plan({ ...DEFAULTS, bedWidth: 80, bedDepth: 80 }, { width: 900, height: 700 })).getPageCount()).toBeGreaterThan(4)
    expect((await plan({ ...settings, pins: false }, { width: 100, height: 1500 })).getPageCount()).toBeGreaterThanOrEqual(2)
  })
})
