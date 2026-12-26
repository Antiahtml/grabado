// Uso: node scripts/prueba-tecnica.ts <imagen.gray> <ancho px> <alto px> <ancho mm>
import { readFileSync, writeFileSync } from 'node:fs'
import { findCrossings } from '../src/core/check.ts'
import { toDxf } from '../src/core/export-dxf.ts'
import { toStep } from '../src/core/export-step.ts'
import { toStl, toTriangles } from '../src/core/export-stl.ts'
import { buildPlate } from '../src/core/plate.ts'
import { DEFAULT_FIT, trace } from '../src/core/trace.ts'

const [file, w, h, mm] = process.argv.slice(2)
const width = +w, height = +h, widthMm = +mm
const out = file.replace(/\.gray$/, '')
const clock = <T>(name: string, run: () => T): T => {
  const t = performance.now(), r = run()
  times.push(`${name} ${Math.round(performance.now() - t)} ms`)
  return r
}
const times: string[] = []
const img = { width, height, data: readFileSync(file) }
const loops = clock('trazado', () => trace(img, { threshold: 128, ...DEFAULT_FIT, minArea: 6, widthMm, mirror: true }))
const plate = clock('zonas', () => buildPlate(loops, { width: widthMm, height: (widthMm * height) / width, base: 3, relief: 2 }))
const step = clock('STEP', () => toStep(plate))
const triangles = clock('STL', () => toTriangles(plate))
const stl = toStl(triangles)
const dxf = clock('DXF', () => toDxf(plate))
const edges = new Map<string, number>()
for (const t of triangles) for (let i = 0; i < 3; i++) {
  const a = t[i].join(), b = t[(i + 1) % 3].join()
  const [k, s] = a < b ? [`${a}|${b}`, 1] : [`${b}|${a}`, -1]
  edges.set(k, (edges.get(k) ?? 0) + s)
}
writeFileSync(`${out}.step`, step)
writeFileSync(`${out}.stl`, stl)
writeFileSync(`${out}.dxf`, dxf)
const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`
console.log(out.split('/').pop(), {
  contornos: loops.length, tramos: loops.flat().length, cruces: findCrossings(loops).length,
  triangulos: triangles.length, aristasAbiertas: [...edges.values()].filter(Boolean).length,
  step: mb(step.length), stl: mb(stl.length), dxf: mb(dxf.length), tiempos: times.join(', '),
})
