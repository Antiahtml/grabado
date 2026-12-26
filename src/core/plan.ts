import {
  appendBezierCurve, closePath, concatTransformationMatrix, lineTo, moveTo, PDFDocument, PDFOperator, PDFOperatorNames,
  popGraphicsState, pushGraphicsState, rgb, setFillingRgbColor, StandardFonts, type PDFFont, type PDFPage,
} from 'pdf-lib'
import { pinHole, pinLength, type Division } from './division.ts'
import type { Loop } from './geometry.ts'
import type { Settings, Size } from './settings.ts'

/** Textos del plano. Las fuentes del PDF solo admiten el alfabeto latino occidental. */
export interface PlanTexts {
  title: string
  subtitle: (pieces: number, w: number, h: number) => string
  front: string
  back: string
  arrow: (labels: boolean) => string
  noScale: string
  material: string
  facts: (s: { size: Size; settings: Settings; pins: number; pinLength: number; hole: number }) => string[]
  steps: string
  stepList: (pins: number, pinLength: number) => string[]
  table: string
  columns: string[]
  size: (w: number, h: number) => string
  bed: { straight: string; turned: string; big: string }
  page: (i: number, n: number) => string
}
export interface PlanInput { name: string; size: Size; settings: Settings; division: Division; loops: Loop[]; /** Contorno de la base recortada. */ base?: Loop[]; texts: PlanTexts }

const PAGE = [595.28, 841.89] as const, MARGIN = 42, WIDTH = PAGE[0] - 2 * MARGIN
const INK = rgb(0.11, 0.1, 0.09), SOFT = rgb(0.37, 0.35, 0.32), CUT = rgb(0.7, 0.15, 0.12), PIN = rgb(0.13, 0.4, 0.85)

/** Plano de montaje en A4: las piezas por las dos caras, el material, los pasos y la lista de piezas. */
export async function toPlan({ name, size, settings, division, loops, base = [], texts }: PlanInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`${texts.title}: ${name}`)
  doc.setCreator('Grabado')
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold)
  let page!: PDFPage, y = 0
  const turnPage = () => { page = doc.addPage([...PAGE]); y = PAGE[1] - MARGIN }
  const text = (value: string, x: number, at: number, points: number, face: PDFFont = font, color = INK) =>
    page.drawText(value, { x, y: at, size: points, font: face, color })
  const centered = (value: string, x: number, at: number, points: number, face: PDFFont) => {
    const w = face.widthOfTextAtSize(value, points)
    page.drawRectangle({ x: x - w / 2 - 2, y: at - points * 0.22, width: w + 4, height: points * 1.08, color: rgb(1, 1, 1), opacity: 0.85 })
    text(value, x - w / 2, at, points, face)
  }
  const heading = (value: string) => { y -= 14; text(value, MARGIN, y, 12, bold); y -= 16 }
  const paragraph = (value: string, indent = 0) => {
    const points = 9.5
    let line = ''
    const flush = () => {
      if (y < MARGIN + 20) turnPage()
      text(line, MARGIN + indent, y, points)
      y -= 13.5
    }
    for (const word of value.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (line && font.widthOfTextAtSize(next, points) > WIDTH - indent) { flush(); line = word } else line = next
    }
    flush()
  }

  /** Dibuja el conjunto. Por el reverso queda reflejado, tal como se ve al darle la vuelta. */
  const drawing = (back: boolean, maxHeight: number) => {
    const k = Math.min(WIDTH / size.width, maxHeight / size.height)
    const w = size.width * k, h = size.height * k, left = MARGIN + (WIDTH - w) / 2, bottom = y - h
    const px = (x: number) => left + (back ? size.width - x : x) * k, py = (v: number) => bottom + v * k
    if (!back) {
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(k, 0, 0, k, left, bottom))
      const paint = (shape: Loop[], ...color: [number, number, number]) => {
        page.pushOperators(setFillingRgbColor(...color))
        for (const loop of shape) {
          page.pushOperators(moveTo(...loop[0].p[0]))
          for (const { line, p } of loop) {
            page.pushOperators(line ? lineTo(...p[3]) : appendBezierCurve(...p[1], ...p[2], ...p[3]))
          }
          page.pushOperators(closePath())
        }
        page.pushOperators(PDFOperator.of(PDFOperatorNames.FillEvenOdd))
      }
      if (base.length) paint(base, 0.93, 0.92, 0.89)
      if (loops.length) paint(loops, 0.8, 0.78, 0.74)
      page.pushOperators(popGraphicsState())
    }
    const rule = (x1: number, y1: number, x2: number, y2: number, thickness: number, color = INK) =>
      page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, color })
    for (const x of division.cutsX) rule(px(x), bottom, px(x), bottom + h, 1, CUT)
    for (const v of division.cutsY) rule(left, py(v), left + w, py(v), 1, CUT)
    const d = division.depth * k
    for (const p of division.pins) {
      if (p.vertical) rule(px(p.x), py(p.y) - d, px(p.x), py(p.y) + d, 1.6, PIN)
      else rule(px(p.x) - d, py(p.y), px(p.x) + d, py(p.y), 1.6, PIN)
    }
    page.drawRectangle({ x: left, y: bottom, width: w, height: h, borderColor: INK, borderWidth: 1 })
    for (const p of division.pieces) {
      const x = px(p.x + p.width / 2), mid = py(p.y + p.height / 2), pw = p.width * k, ph = p.height * k
      const points = Math.min(15, pw / (p.code.length * 0.9), ph * 0.45)
      if (!back) { centered(p.code, x, mid - points * 0.35, points, bold); continue }
      centered(p.code, x - points * 0.35, mid - points * 0.35, points, bold)
      // Flecha como la que lleva hundida cada pieza.
      const ax = x + bold.widthOfTextAtSize(p.code, points) / 2 + points * 0.2, low = mid - points * 0.35, high = low + points * 0.8
      rule(ax, low, ax, high, points * 0.09)
      rule(ax - points * 0.2, high - points * 0.28, ax, high, points * 0.09)
      rule(ax + points * 0.2, high - points * 0.28, ax, high, points * 0.09)
    }
    y = bottom - 14
  }

  turnPage()
  y -= 10
  text(texts.title, MARGIN, y, 20, bold)
  y -= 18
  text(name, MARGIN, y, 11, font, SOFT)
  y -= 15
  text(texts.subtitle(division.pieces.length, size.width, size.height), MARGIN, y, 11)
  y -= 8
  heading(texts.front)
  drawing(false, 500)
  text(texts.noScale, MARGIN, y, 9, font, SOFT)
  y -= 6
  const pins = division.pins.length, length = pinLength(division.depth)
  const facts = texts.facts({ size, settings, pins, pinLength: length, hole: pinHole(settings) })
  if (y < MARGIN + 60 + facts.length * 14) turnPage()
  heading(texts.material)
  for (const f of facts) paragraph(f)

  turnPage()
  heading(texts.back)
  drawing(true, 330)
  text(texts.arrow(settings.labels), MARGIN, y, 9, font, SOFT)
  y -= 6
  heading(texts.steps)
  texts.stepList(pins, length).forEach((s, i) => {
    text(`${i + 1}.`, MARGIN, y, 9.5, bold)
    paragraph(s, 16)
    y -= 2
  })

  const columns = [0, 80, 220]
  const row = (cells: string[], face: PDFFont) => {
    cells.forEach((c, i) => text(c, MARGIN + columns[i], y, 9.5, face))
    y -= 5
    page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + WIDTH, y }, thickness: 0.4, color: SOFT })
    y -= 12
  }
  if (y < MARGIN + 100) turnPage()
  heading(texts.table)
  row(texts.columns, bold)
  for (const p of division.pieces) {
    if (y < MARGIN + 24) { turnPage(); y -= 10; row(texts.columns, bold) }
    row([p.code, texts.size(p.width, p.height), p.fits ? (p.turned ? texts.bed.turned : texts.bed.straight) : texts.bed.big], font)
  }
  const pages = doc.getPages()
  pages.forEach((p, i) => p.drawText(texts.page(i + 1, pages.length), { x: MARGIN, y: 22, size: 8, font, color: SOFT }))
  return doc.save()
}
