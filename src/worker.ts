import { cutPieces, divide, type Piece, type PieceLayout } from './core/division.ts'
import { pieceFile, zipFiles, type Format, type OutputFile } from './core/files.ts'
import { toTriangles } from './core/export-stl.ts'
import type { Loop } from './core/geometry.ts'
import { checkDetail, toGray } from './core/image.ts'
import { cropPixels, drawRotated, plateSize, rotatedSize, type Settings, type Size } from './core/settings.ts'
import type { Idioma } from './ui/textos/index.ts'
import { gaussian, trace } from './core/trace.ts'

interface Trace {
  size: Size
  loops: Loop[]
  lines: number
  gaps: number
  mask: Uint8Array
  maskSize: Size
  /** Milímetros que ocupa cada píxel de la imagen. */
  pixelMm: number
}
export interface PieceMesh {
  layout: PieceLayout
  unlabelled: boolean
  /** Vértices de los triángulos; primero los de las zonas que se ven oscuras. */
  positions: Float32Array
  darkVertices: number
  /** Tramos del relieve: de ellos depende lo que pesa el STEP. */
  segments: number
}
export interface Result extends Trace { pieces: PieceMesh[]; milliseconds: number }

/** Qué descargar: todo (`all`), solo el plano (`plan`) o una pieza suelta, por su código. */
export interface Job { idioma: Idioma; name: string; settings: Settings; formats: Format[]; what: 'all' | 'plan' | { code: string } }
export type Request =
  | { type: 'source'; bitmap: ImageBitmap }
  | { type: 'run'; id: number; settings: Settings }
  | { type: 'export'; job: Job }
export type Response =
  | { type: 'run'; id: number; result?: Result; error?: string }
  | { type: 'progress'; done: number; total: number }
  | { type: 'export'; file?: { name: string; blob: Blob }; error?: string }

let source: ImageBitmap | undefined
let cached: { key: string; rgba: Uint8ClampedArray; size: Size } | undefined

function pixels(s: Settings) {
  const key = JSON.stringify([s.rotation, s.crop])
  if (cached?.key === key) return cached
  const area = cropPixels(rotatedSize(source!, s.rotation), s.crop)
  const ctx = new OffscreenCanvas(area.width, area.height).getContext('2d', { willReadFrequently: true })!
  drawRotated(ctx, source!, s.rotation, area.x, area.y)
  cached = { key, rgba: ctx.getImageData(0, 0, area.width, area.height).data, size: { width: area.width, height: area.height } }
  return cached
}

const DIVISION = [
  'base', 'relief', 'bedWidth', 'bedDepth', 'bedMargin', 'allowTurn', 'cutMode', 'cutsX', 'cutsY', 'pins', 'pinClearance', 'labels',
] as const satisfies (keyof Settings)[]

let traced: { key: string; value: Trace } | undefined

/** Pasa la imagen a contornos. Mover un corte o cambiar la cama no obliga a repetirlo. */
function outline(s: Settings): Trace {
  const key = JSON.stringify(s, (k, v) => ((DIVISION as readonly string[]).includes(k) ? undefined : v))
  if (traced?.key === key) return traced.value
  const { rgba, size: { width: w, height: h } } = pixels(s)
  const size = plateSize(source!, s)
  const pixelMm = size.width / w
  let field = gaussian(toGray(rgba, w, h, s), s.blur)
  const detail = checkDetail(field, w, h, s.threshold, s.minWidth / pixelMm, s.thicken)
  field = detail.thickened ?? field
  const loops = trace({ width: w, height: h, data: field }, {
    threshold: s.threshold, blur: 0, tolerance: s.tolerance,
    minArea: Math.max(2, s.minArea / pixelMm ** 2), widthMm: size.width, mirror: s.mirror,
  })
  const value = { size, loops, lines: detail.lines, gaps: detail.gaps, mask: detail.mask, maskSize: { width: w, height: h }, pixelMm }
  traced = { key, value }
  return value
}

function mesh({ layout, plate, unlabelled }: Piece): PieceMesh {
  const triangles = toTriangles(plate, 0.02)
  const top = plate.base + plate.relief
  const mark = plate.engraving?.depth
  // El fondo del rótulo se pinta oscuro solo en pantalla, para poder leerlo.
  const isDark = (t: number[][]) => t.every((v) => v[2] === top) || t.every((v) => v[2] === mark)
  const dark = triangles.filter(isDark)
  const positions = new Float32Array(triangles.length * 9)
  let at = 0
  for (const t of [...dark, ...triangles.filter((t) => !isDark(t))]) for (const v of t) for (const x of v) positions[at++] = x
  return { layout, unlabelled, positions, darkVertices: dark.length * 3, segments: plate.loops.reduce((n, l) => n + l.length, 0) }
}

function run(s: Settings): Result {
  const start = performance.now()
  const base = outline(s)
  const pieces = cutPieces(base.loops, base.size, s).map(mesh)
  return { ...base, pieces, milliseconds: performance.now() - start }
}

async function output({ idioma, name, settings, formats, what }: Job): Promise<{ name: string; blob: Blob }> {
  // Todo lo que depende de la imagen se calcula antes de la primera espera: después puede cambiar.
  const { loops, size } = outline(settings)
  const division = divide(size, settings)
  const pieces = cutPieces(loops, size, settings, division)
  const divided = pieces.length > 1
  const plan = async (): Promise<OutputFile> => {
    const [{ toPlan }, { TEXTOS }] = await Promise.all([import('./core/plan.ts'), import('./ui/textos/index.ts')])
    return { name: `${name}-plano.pdf`, bytes: await toPlan({ name, size, settings, division, loops, texts: TEXTOS[idioma].plan }) }
  }
  const only = ({ name, bytes }: OutputFile, type = 'application/octet-stream') =>
    ({ name, blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type }) })
  if (what === 'plan') return only(await plan(), 'application/pdf')

  const chosen = what === 'all' ? pieces : pieces.filter((p) => p.layout.code === what.code)
  const list = formats.flatMap((format) => chosen.map((piece) => ({ format, piece })))
  const make = ({ format, piece }: (typeof list)[number]) => pieceFile(piece, format, name, divided ? piece.layout.code : undefined)
  if (what !== 'all' || (list.length === 1 && !divided)) return only(make(list[0]))
  const total = list.length + (divided ? 1 : 0)
  async function* all() {
    for (const [done, item] of list.entries()) {
      post({ type: 'progress', done, total })
      const file = make(item)
      yield divided && formats.length > 1 ? { ...file, name: `${item.format.toUpperCase()}/${file.name}` } : file
    }
    if (!divided) return
    post({ type: 'progress', done: list.length, total })
    yield await plan()
  }
  return { name: `${name}.zip`, blob: await zipFiles(all()) }
}

const post = (r: Response, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: Response, t: Transferable[]): void }).postMessage(r, transfer)

self.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.type === 'source') {
    source?.close()
    source = data.bitmap
    cached = undefined
    traced = undefined
    return
  }
  if (data.type === 'export') {
    output(data.job).then((file) => post({ type: 'export', file }), (e) => post({ type: 'export', error: String(e) }))
    return
  }
  try {
    const result = run(data.settings)
    post({ type: 'run', id: data.id, result }, result.pieces.map((p) => p.positions.buffer))
  } catch (e) {
    post({ type: 'run', id: data.id, error: String(e) })
  }
}
