import { contains, flatten, sub, unit, type Point } from './geometry.ts'
import { curve, edgeWalls, type Plate, type Region } from './plate.ts'

type Ring = { edge: string; forward: boolean }[]

/** Escribe un sólido CAD exacto (STEP AP214): caras planas y paredes curvas, sin triángulos. */
export function toStep(plate: Plate, name = 'matriz'): string {
  const lines: string[] = []
  const ent = (body: string) => { lines.push(`#${lines.length + 1}=${body};`); return `#${lines.length}` }
  const num = (v: number) => {
    const s = String(+v.toFixed(6))
    return s.includes('.') ? s : s + '.'
  }
  const point = (p: Point, z: number) => ent(`CARTESIAN_POINT('',(${num(p[0])},${num(p[1])},${num(z)}))`)
  const dir = (x: number, y: number, z: number) => ent(`DIRECTION('',(${num(x)},${num(y)},${num(z)}))`)
  const vertex = (p: Point, z: number) => ent(`VERTEX_POINT('',${point(p, z)})`)
  const up = dir(0, 0, 1), down = dir(0, 0, -1), xAxis = dir(1, 0, 0)
  const upVector = ent(`VECTOR('',${up},1.)`)
  const axes = (p: Point, z: number, normal: string, ref: string) => ent(`AXIS2_PLACEMENT_3D('',${point(p, z)},${normal},${ref})`)
  const plane = (p: Point, z: number, normal: string, ref: string) => ent(`PLANE('',${axes(p, z, normal, ref)})`)
  const bound = (ring: Ring, outer: boolean) => {
    const refs = ring.map((e) => ent(`ORIENTED_EDGE('',*,*,${e.edge},${e.forward ? '.T.' : '.F.'})`))
    const loop = ent(`EDGE_LOOP('',(${refs.join(',')}))`)
    return ent(`${outer ? 'FACE_OUTER_BOUND' : 'FACE_BOUND'}('',${loop},.T.)`)
  }
  let faces: string[] = []
  const face = (surface: string, rings: Ring[], same = true) =>
    faces.push(ent(`ADVANCED_FACE('',(${rings.map((r, i) => bound(r, i === 0)).join(',')}),${surface},${same ? '.T.' : '.F.'})`))
  const reversed = (ring: Ring): Ring => [...ring].reverse().map((e) => ({ ...e, forward: !e.forward }))

  /** Levanta las paredes de un contorno y devuelve sus bordes inferior y superior. */
  const walls = (segments: { line: boolean; p: Point[] }[], z0: number, z1: number, holes: Ring[][] = []) => {
    const n = segments.length
    const low = segments.map((s) => vertex(s.p[0], z0))
    const high = segments.map((s) => vertex(s.p[0], z1))
    const posts = segments.map((s, i) =>
      ent(`EDGE_CURVE('',${low[i]},${high[i]},${ent(`LINE('',${point(s.p[0], z0)},${upVector})`)},.T.)`))
    const bottom: Ring = [], top: Ring = []
    segments.forEach((s, i) => {
      const j = (i + 1) % n
      const end = s.p[s.p.length - 1]
      const d = unit(sub(end, s.p[0]))
      const curve = (z: number) => s.line
        ? ent(`LINE('',${point(s.p[0], z)},${ent(`VECTOR('',${dir(d[0], d[1], 0)},1.)`)})`)
        : ent(`B_SPLINE_CURVE_WITH_KNOTS('',3,(${s.p.map((q) => point(q, z)).join(',')}),.UNSPECIFIED.,.F.,.F.,(4,4),(0.,1.),.UNSPECIFIED.)`)
      const c0 = curve(z0)
      const e0 = ent(`EDGE_CURVE('',${low[i]},${low[j]},${c0},.T.)`)
      const e1 = ent(`EDGE_CURVE('',${high[i]},${high[j]},${curve(z1)},.T.)`)
      const surface = s.line
        ? plane(s.p[0], z0, dir(d[1], -d[0], 0), dir(d[0], d[1], 0))
        : ent(`SURFACE_OF_LINEAR_EXTRUSION('',${c0},${upVector})`)
      face(surface, [[
        { edge: e0, forward: true }, { edge: posts[j], forward: true },
        { edge: e1, forward: false }, { edge: posts[i], forward: false },
      ], ...(holes[i] ?? [])])
      bottom.push({ edge: e0, forward: true })
      top.push({ edge: e1, forward: true })
    })
    return { bottom, top }
  }

  const { base, relief } = plate
  /** Agujeros de un canto: paredes cilíndricas y fondo plano. Devuelve sus bocas. */
  const bores = ({ a, dir: [dx, dy], holes }: ReturnType<typeof edgeWalls>[number]): Ring[] => holes.map((s) => {
    const along = dir(dx, dy, 0), out = dir(dy, -dx, 0)
    const inVector = ent(`VECTOR('',${dir(-dy, dx, 0)},1.)`)
    const spot = (u: number, deep: number): Point => [a[0] + dx * u - dy * deep, a[1] + dy * u + dx * deep]
    const ends = [s.at + s.radius, s.at - s.radius]
    const [mouth, end] = [0, s.depth].map((deep) => {
      const v = ends.map((u) => vertex(spot(u, deep), s.z))
      const circle = ent(`CIRCLE('',${axes(spot(s.at, deep), s.z, out, along)},${num(s.radius)})`)
      return { v, arcs: [0, 1].map((i) => ent(`EDGE_CURVE('',${v[i]},${v[1 - i]},${circle},.T.)`)) }
    })
    const lines = ends.map((u, i) =>
      ent(`EDGE_CURVE('',${mouth.v[i]},${end.v[i]},${ent(`LINE('',${point(spot(u, 0), s.z)},${inVector})`)},.T.)`))
    const cylinder = ent(`CYLINDRICAL_SURFACE('',${axes(spot(s.at, 0), s.z, out, along)},${num(s.radius)})`)
    for (const i of [0, 1]) {
      face(cylinder, [[
        { edge: mouth.arcs[i], forward: true }, { edge: lines[1 - i], forward: true },
        { edge: end.arcs[i], forward: false }, { edge: lines[i], forward: false },
      ]], false)
    }
    face(plane(spot(s.at, s.depth), s.z, out, along), [end.arcs.map((edge) => ({ edge, forward: true }))])
    return reversed(mouth.arcs.map((edge) => ({ edge, forward: true })))
  })
  const { shapes = [], depth = 0 } = plate.engraving ?? {}
  const solids = plate.bodies.map(({ ground, raised, floor }) => {
    faces = []
    const all = (list: Region[]) => list.flatMap((r) => [r.outer, ...r.inner])
    const sides = new Map(all(ground ? [ground] : []).map((i) => [i, walls(curve(plate, i), 0, base, edgeWalls(plate, curve(plate, i)).map(bores))]))
    const rings = new Map(all(raised).map((i) => [i, walls(plate.loops[i], base, base + relief)]))
    if (ground) {
      const outline = flatten(curve(plate, ground.outer), 0.02)
      const pockets = shapes.filter((s) => contains(outline, s[0]))
        .map((s) => walls(s.map((p, i) => ({ line: true, p: [p, s[(i + 1) % s.length]] })), 0, depth))
      face(plane([0, 0], 0, down, xAxis), [...all([ground]).map((i) => sides.get(i)!), ...pockets].map((p) => reversed(p.bottom)))
      for (const p of pockets) face(plane([0, 0], depth, down, xAxis), [p.top])
    } else {
      for (const r of raised) face(plane([0, 0], 0, down, xAxis), all([r]).map((i) => reversed(rings.get(i)!.bottom)))
    }
    for (const r of raised) face(plane([0, 0], base + relief, up, xAxis), all([r]).map((i) => rings.get(i)!.top))
    for (const r of floor) {
      face(plane([0, 0], base, up, xAxis), all([r]).map((i) => (i < 0 ? sides.get(i)!.top : reversed(rings.get(i)!.bottom))))
    }
    return ent(`MANIFOLD_SOLID_BREP('${name}',${ent(`CLOSED_SHELL('',(${faces.join(',')}))`)})`)
  })

  const mm = ent('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))')
  const rad = ent('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))')
  const sr = ent('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())')
  const accuracy = ent(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-5),${mm},'distance_accuracy_value','')`)
  const context = ent(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${accuracy}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr}))REPRESENTATION_CONTEXT('',''))`)
  const origin = ent(`AXIS2_PLACEMENT_3D('',${point([0, 0], 0)},${up},${xAxis})`)
  const shape = ent(`ADVANCED_BREP_SHAPE_REPRESENTATION('${name}',(${[origin, ...solids].join(',')}),${context})`)
  const app = ent(`APPLICATION_CONTEXT('automotive design')`)
  ent(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`)
  const product = ent(`PRODUCT('${name}','${name}','',(${ent(`PRODUCT_CONTEXT('',${app},'mechanical')`)}))`)
  ent(`PRODUCT_RELATED_PRODUCT_CATEGORY('part','',(${product}))`)
  const formation = ent(`PRODUCT_DEFINITION_FORMATION('','',${product})`)
  const definition = ent(`PRODUCT_DEFINITION('design','',${formation},${ent(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`)})`)
  ent(`SHAPE_DEFINITION_REPRESENTATION(${ent(`PRODUCT_DEFINITION_SHAPE('','',${definition})`)},${shape})`)

  return `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('Matriz de estampacion en relieve'),'2;1');
FILE_NAME('${name}.step','${new Date().toISOString().slice(0, 19)}',(''),(''),'Grabado','Grabado','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));
ENDSEC;
DATA;
${lines.join('\n')}
ENDSEC;
END-ISO-10303-21;
`
}
