import type { Loop } from './geometry.ts'
import { usedLoops, type Plate } from './plate.ts'

/** Contornos 2D en milímetros (DXF R2000), con curvas reales. Capas: BASE y RELIEVE. */
export function toDxf(plate: Plate): string {
  const out: string[] = []
  let next = 0x100
  const handle = () => (next++).toString(16).toUpperCase()
  const put = (...pairs: (string | number)[]) => {
    for (let i = 0; i < pairs.length; i += 2) out.push(String(pairs[i]), String(pairs[i + 1]))
  }
  const table = (name: string, id: string, entries: (string | number)[][]) => {
    put(0, 'TABLE', 2, name, 5, id, 330, 0, 100, 'AcDbSymbolTable', 70, entries.length)
    if (name === 'DIMSTYLE') put(100, 'AcDbDimStyleTable')
    for (const e of entries) put(0, name, name === 'DIMSTYLE' ? 105 : 5, handle(), 330, id, 100, 'AcDbSymbolTableRecord', ...e)
    put(0, 'ENDTAB')
  }
  const layer = (name: string, color: number) =>
    [100, 'AcDbLayerTableRecord', 2, name, 70, 0, 62, color, 6, 'Continuous', 390, 'F']
  const ltype = (name: string) =>
    [100, 'AcDbLinetypeTableRecord', 2, name, 70, 0, 3, '', 72, 65, 73, 0, 40, 0]
  const spaces = [['*Model_Space', '1F', '20', '21'], ['*Paper_Space', '1B', '1C', '1D']]

  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$HANDSEED', 5, 'FFFFFF', 9, '$INSUNITS', 70, 4, 9, '$MEASUREMENT', 70, 1, 0, 'ENDSEC')
  put(0, 'SECTION', 2, 'CLASSES', 0, 'ENDSEC')
  put(0, 'SECTION', 2, 'TABLES')
  table('VPORT', '8', [])
  table('LTYPE', '5', ['ByBlock', 'ByLayer', 'Continuous'].map(ltype))
  table('LAYER', '2', [layer('0', 7), layer('BASE', 5), layer('RELIEVE', 7)])
  table('STYLE', '3', [[100, 'AcDbTextStyleTableRecord', 2, 'Standard', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 2.5, 3, 'txt', 4, '']])
  table('VIEW', '6', [])
  table('UCS', '7', [])
  table('APPID', '9', [[100, 'AcDbRegAppTableRecord', 2, 'ACAD', 70, 0]])
  table('DIMSTYLE', 'A', [[100, 'AcDbDimStyleTableRecord', 2, 'Standard', 70, 0]])
  put(0, 'TABLE', 2, 'BLOCK_RECORD', 5, '1', 330, 0, 100, 'AcDbSymbolTable', 70, 2)
  for (const [name, id] of spaces) {
    put(0, 'BLOCK_RECORD', 5, id, 330, '1', 100, 'AcDbSymbolTableRecord', 100, 'AcDbBlockTableRecord', 2, name)
  }
  put(0, 'ENDTAB', 0, 'ENDSEC')
  put(0, 'SECTION', 2, 'BLOCKS')
  for (const [name, id, begin, end] of spaces) {
    put(0, 'BLOCK', 5, begin, 330, id, 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockBegin', 2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, 1, '')
    put(0, 'ENDBLK', 5, end, 330, id, 100, 'AcDbEntity', 8, '0', 100, 'AcDbBlockEnd')
  }
  put(0, 'ENDSEC')

  const n = (v: number) => +v.toFixed(6)
  const entity = (type: string, on: string) => put(0, type, 5, handle(), 330, '1F', 100, 'AcDbEntity', 8, on)
  put(0, 'SECTION', 2, 'ENTITIES')
  const draw = (loop: Loop, on: string) => {
    if (loop.every((s) => s.line) && on === 'BASE') {
      entity('LWPOLYLINE', on)
      put(100, 'AcDbPolyline', 90, loop.length, 70, 1)
      for (const { p: [[x, y]] } of loop) put(10, n(x), 20, n(y))
      return
    }
    for (const { line, p } of loop) {
      if (line) {
        entity('LINE', on)
        put(100, 'AcDbLine', 10, n(p[0][0]), 20, n(p[0][1]), 30, 0, 11, n(p[3][0]), 21, n(p[3][1]), 31, 0)
      } else {
        entity('SPLINE', on)
        put(100, 'AcDbSpline', 210, 0, 220, 0, 230, 1, 70, 8, 71, 3, 72, 8, 73, 4, 74, 0)
        for (const k of [0, 0, 0, 0, 1, 1, 1, 1]) put(40, k)
        for (const [x, y] of p) put(10, n(x), 20, n(y), 30, 0)
      }
    }
  }
  for (const loop of plate.edges) draw(loop, 'BASE')
  for (const i of usedLoops(plate)) draw(plate.loops[i], 'RELIEVE')
  put(0, 'ENDSEC')
  put(0, 'SECTION', 2, 'OBJECTS')
  put(0, 'DICTIONARY', 5, 'C', 330, 0, 100, 'AcDbDictionary', 281, 1, 3, 'ACAD_GROUP', 350, 'D')
  put(0, 'DICTIONARY', 5, 'D', 330, 'C', 100, 'AcDbDictionary', 281, 1)
  put(0, 'ENDSEC', 0, 'EOF')
  return out.join('\n') + '\n'
}
