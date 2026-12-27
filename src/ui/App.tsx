import { useEffect, useRef, useState, type DragEvent } from 'react'
import { addCut, bedScale, divide, gridCuts, manualCuts, moveCut, pinHole, placeCut, pinLength, thinForPins } from '../core/division.ts'
import { PRINTERS } from '../core/printers.ts'
import { HEAVY_STEP, slug, FORMATS, type Format } from '../core/files.ts'
import { packProject, PROJECT_EXTENSION, ProjectError, unpackProject } from '../core/project.ts'
import { DEFAULTS, FULL, LIMITS, jointHeight, placement, plateSize, thickness, type Settings } from '../core/settings.ts'
import { ATAJOS, CTRL, tecla, useAtajos, type Atajo } from './atajos.ts'
import { acercar, ENCAJADA, PASO, ZOOM, type Camara } from './camara.ts'
import { CAPAS, CAPAS_INICIALES, PanelCapas, capasDesplegadas, MOVIL, tieneCapa, type Capa } from './capas.tsx'
import { Casilla, Deslizador, Medida, SelectorIdioma, Titulo } from './controles.tsx'
import { decode } from './decode.ts'
import { Icono } from './iconos.tsx'
import { cambiarIdioma, IDIOMAS, idiomaInicial, t, type Idioma } from './textos/index.ts'
import type { Job } from '../worker.ts'
import type { Encuadre } from './Lienzo.tsx'
import { useAjustes } from './useAjustes.ts'
import { useMatriz } from './useMatriz.ts'
import { VistaDespiece, type Axis, type Bar, type Tool } from './VistaDespiece.tsx'
import { VistaEstampa } from './VistaEstampa.tsx'
import { VistaMatriz } from './VistaMatriz.tsx'
import { VistaRecorte } from './VistaRecorte.tsx'
import { BarraMenus, Emergente, Ventana, type Menu } from './ventanas.tsx'

type View = keyof typeof t.views
/** Vistas que se eligen sobre el lienzo. La del recorte se abre con su herramienta. */
const VIEWS = ['pieces', 'image', 'plate'] as const
/** Pestañas del panel. Con `tool` se ven las opciones de la herramienta elegida. */
const PANELS = ['image', 'plate', 'division'] as const
type Panel = (typeof PANELS)[number] | 'tool'
const TACTIL = matchMedia('(pointer: coarse)').matches
const TOOLS = ['size', 'crop', 'cut', 'join', 'hand', 'zoom'] as const
/** Por encima de este tamaño de píxel, la falta de resolución empieza a notarse en la estampa. */
const COARSE_PIXEL = 0.25
/** Por debajo de este grosor, en milímetros, una línea sin base se rompe con facilidad. */
const BARE_WIDTH = 1
/** Uniones más largas que esto, en milímetros, pueden descolgarse si se imprimen en el aire. */
const LONG_JOINT = 10
/** Con más uniones que estas compensa la base recortada. */
const MANY_JOINTS = 100
const LONG_SIDE = LIMITS.longSide
/** Lo que ocupa cada tramo del relieve en un STEP, en MB. */
const STEP_MB = 1.5e-3

export function App() {
  const [bitmap, setBitmap] = useState<ImageBitmap>()
  const [source, setSource] = useState<File>()
  const [formats, setFormats] = useState<Format[]>(['step', 'stl'])
  const { settings, set, restart, undo: stepBack, redo: stepForward, canUndo, canRedo } = useAjustes()
  const [idioma, setIdioma] = useState<Idioma>(() => {
    const first = idiomaInicial()
    cambiarIdioma(first)
    return first
  })
  const [panel, choosePanel] = useState<Panel>('image')
  const [layersOpen, setLayersOpen] = useState(capasDesplegadas)
  const setPanel = (next: typeof panel) => {
    choosePanel(next)
    if (matchMedia(MOVIL).matches) setLayersOpen(false)
  }
  useEffect(() => {
    // Color de la barra del navegador en móviles: el de la portada o el del programa.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', source ? '#2b2b2d' : '#1c6156')
  }, [source])
  useEffect(() => {
    // Al girar el móvil o estrechar la ventana, vuelven los ajustes.
    const small = matchMedia(MOVIL), fold = () => { if (small.matches) setLayersOpen(false) }
    small.addEventListener('change', fold)
    return () => small.removeEventListener('change', fold)
  }, [])
  const [exporting, setExporting] = useState(false)
  const [tool, setTool] = useState<Tool | 'hand' | 'zoom'>('size')
  const [picked, setPicked] = useState<number>()
  const [view, setView] = useState<View>('pieces')
  /** Zoom y posición de cada vista plana. */
  const [cameras, setCameras] = useState<Partial<Record<View, Camara>>>({})
  const shortcuts = useAtajos()
  const [layers, setLayers] = useState(CAPAS_INICIALES)
  const [apart, setApart] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(0)
  const { result, failed, busy, prepare, progress } = useMatriz(bitmap, settings)

  const clean = () => {
    setTool('size')
    setPicked(undefined)
    setCameras({})
  }
  const open = async (file?: File) => {
    if (!file) return
    const turn = ++latest.current
    setOpening(true)
    setError('')
    try {
      if (file.name.toLowerCase().endsWith(`.${PROJECT_EXTENSION}`)) {
        const project = unpackProject(new Uint8Array(await file.arrayBuffer()))
        const image = new File([project.image as Uint8Array<ArrayBuffer>], project.name)
        const next = await decode(image)
        if (turn !== latest.current) return
        setBitmap(next)
        setSource(image)
        restart(project.settings)
        clean()
        setFormats(project.formats)
        return
      }
      const next = await decode(file)
      if (turn !== latest.current) return
      clean()
      setBitmap(next)
      setSource(file)
      // El recorte, el giro y los cortes son de la imagen anterior; las medidas y los ajustes se conservan.
      restart({ crop: FULL, rotation: 0, thicken: false, cutMode: 'grid', cutsX: [], cutsY: [], bars: [] })
    } catch (e) {
      if (turn !== latest.current) return
      setError(e instanceof ProjectError ? (e.reason === 'newer' ? t.errors.newer : t.errors.project) : (e as Error).message)
    } finally {
      if (turn === latest.current) setOpening(false)
    }
  }
  const drop = {
    onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(true) },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) },
    onDrop: (e: DragEvent) => { e.preventDefault(); setOver(false); void open(e.dataTransfer.files[0]) },
  }
  const picker = (
    <input
      ref={input} type="file" hidden accept={`.jpg,.jpeg,.png,.svg,.psd,.ai,.${PROJECT_EXTENSION}`}
      onChange={(e) => { void open(e.target.files?.[0]); e.target.value = '' }}
    />
  )
  const chooseLanguage = (next: Idioma) => {
    cambiarIdioma(next)
    setIdioma(next)
    setError('')
  }
  const errorBox = error && <p className="error" role="alert">{error}</p>

  shortcuts.current = undefined
  if (!bitmap || !source) {
    return (
      <main className={`inicio ${over ? 'encima' : ''}`} {...drop}>
        {picker}
        <SelectorIdioma label={t.language} value={idioma} onChange={chooseLanguage} />
        <Titulo text={t.title} />
        <div className="soltar">
          <p className="lema">{t.intro}</p>
          <button type="button" className="principal" disabled={opening} onClick={() => input.current!.click()}>
            {opening ? t.opening : t.choose}
          </button>
          <span>{t.drop}</span>
          <p className="ayuda">{t.formats}</p>
        </div>
        {errorBox}
      </main>
    )
  }

  const s = settings
  const download = async (what: Job['what'], chosen = formats) => {
    setError('')
    try {
      const { name, blob } = await prepare({ idioma, name: slug(source.name), settings: s, formats: chosen, what })
      saveFile(name, blob)
    } catch (e) {
      console.error(e)
      setError(t.errors.download)
    }
  }
  const saveProject = async () => {
    setError('')
    try {
      const image = new Uint8Array(await source.arrayBuffer())
      const bytes = packProject({ name: source.name, image, settings: s, formats })
      saveFile(`${slug(source.name)}.${PROJECT_EXTENSION}`, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }))
    } catch (e) {
      console.error(e)
      setError(t.errors.download)
    }
  }
  const size = plateSize(bitmap, s)
  const setSide = (side: 'width' | 'height') => (v: number) => {
    const long = (v * Math.max(size.width, size.height)) / size[side]
    set({ longSide: Math.min(LONG_SIDE.max, Math.max(LONG_SIDE.min, long)) })
  }
  const limits = (side: 'width' | 'height') => {
    const k = size[side] / Math.max(size.width, size.height)
    return { min: LONG_SIDE.min * k, max: LONG_SIDE.max * k }
  }
  const quarter = Math.round(s.rotation / 90) * 90
  const turn = (d: number) => set({ rotation: (((s.rotation + d) % 360) + 360) % 360, crop: FULL })
  const cuts = [s.crop.x, s.crop.y, 1 - s.crop.x - s.crop.w, 1 - s.crop.y - s.crop.h]
  const setCut = (i: number) => (v: number) => {
    const c = [...cuts]
    c[i] = Math.min(v / 100, 0.95 - c[(i + 2) % 4])
    set({ crop: { x: c[0], y: c[1], w: 1 - c[0] - c[2], h: 1 - c[1] - c[3] } })
  }
  const cropped = cuts.some((c) => c > 1e-6)
  const empty = result && !result.loops.length
  const full = result && !empty && result.loops.length === 1 && coversAll(result.loops[0], result.size)

  const bare = s.baseStyle === 'none'
  // Mientras se recalcula, la silueta puede ser de otro tamaño: entonces no se usa.
  const fresh = result?.baseStyle === s.baseStyle && Math.abs(result.size.width - size.width) < 1e-6 && Math.abs(result.size.height - size.height) < 1e-6
  const base = fresh ? result.base : undefined
  const division = divide(size, s, base)
  const { pieces } = division
  const divided = pieces.length > 1
  const manual = s.cutMode === 'manual'
  const printer = PRINTERS.findIndex((p) => p.width === s.bedWidth && p.depth === s.bedDepth)
  const side = { x: size.width, y: size.height }
  const setCuts = (axis: Axis, cuts: number[]) => set(axis === 'x' ? { cutsX: cuts } : { cutsY: cuts })
  const move = (axis: Axis, i: number, mm: number) => setCuts(axis, moveCut(axis === 'x' ? s.cutsX : s.cutsY, i, mm, side[axis]))
  const travel = (go: () => void) => {
    go()
    setPicked(undefined)
  }
  const undo = () => travel(stepBack), redo = () => travel(stepForward)
  const { toPlate, toImage } = placement(bitmap, s)
  const bars = s.bars.map(([x1, y1, x2, y2]): Bar => ({ a: toPlate([x1, y1]), b: toPlate([x2, y2]) }))
  const setBar = (index: number, bar?: Bar) => {
    const next = [...s.bars]
    if (bar) next[index] = [...toImage(bar.a), ...toImage(bar.b)]
    else {
      next.splice(index, 1)
      setPicked(undefined)
    }
    set({ bars: next })
  }
  /** Solo hay uniones sin base; los cortes, al revés. */
  const joining = tool === 'join' && bare
  const cutting = tool === 'x' || tool === 'y'
  /** Lo que se puede hacer sobre el dibujo. Nada, si la herramienta no sirve con esta base. */
  const activeTool = tool === 'size' || joining || (cutting && manual && !bare) ? tool : undefined
  const navigating = tool === 'hand' || tool === 'zoom' ? tool : undefined
  const shownTool = navigating ?? (view === 'original' ? 'crop' : cutting ? 'cut' : tool as 'size' | 'join')
  /** Con el ratón se dibuja en la vista. Con el teclado aparece en el centro y se mueve con las flechas. */
  const chooseJoin = (keyboard: boolean) => {
    setTool('join')
    setPicked(undefined)
    setView('pieces')
    setPanel('tool')
    if (!keyboard) return
    const x = size.width / 2, y = size.height / 2, half = Math.min(10, size.width / 4)
    setBar(s.bars.length, { a: [x - half, y], b: [x + half, y] })
  }
  const removeCut = (axis: Axis, i: number) => {
    setCuts(axis, (axis === 'x' ? s.cutsX : s.cutsY).filter((_, j) => j !== i))
  }
  /** Con el ratón, el corte se coloca en la vista. Con el teclado, se añade en medio de la franja más ancha. */
  const chooseTool = (axis: Axis, keyboard: boolean) => {
    setMode('manual', axis)
    const { cutsX, cutsY } = manualCuts(size, s)
    const added = keyboard && addCut(axis === 'x' ? cutsX : cutsY, side[axis])
    if (added) {
      setCuts(axis, added)
    }
  }
  const setLayer = (id: Capa, on: boolean) => {
    setLayers((l) => ({ ...l, [id]: on }))
    // No se corta sobre una capa oculta.
    if (id === 'cuts' && !on && cutting) setTool('size')
  }
  const setMode = (cutMode: Settings['cutMode'], axis: Axis = 'x') => {
    // Al pasar a mano se conserva la división que se ve.
    set(cutMode === 'manual' ? { cutMode, ...manualCuts(size, s) } : { cutMode })
    setTool(cutMode === 'manual' ? axis : 'size')
    setPanel(cutMode === 'manual' ? 'tool' : 'division')
    if (cutMode !== 'manual') return
    setView('pieces')
    setLayers((l) => ({ ...l, cuts: true }))
  }
  const pickTool = (next: (typeof TOOLS)[number]) => {
    setPanel('tool')
    if (next === 'hand' || next === 'zoom') {
      setTool(next)
      if (view === 'plate') setView('pieces')
      return
    }
    setView(next === 'crop' ? 'original' : 'pieces')
    if (next === 'size' || next === 'crop') setTool('size')
    else if (next === 'join') {
      setTool('join')
      setPicked(undefined)
    } else if (next === 'cut') {
      if (bare) setTool('x')
      else setMode('manual', tool === 'y' ? 'y' : 'x')
    }
  }
  /** Los horizontales se numeran y se miden desde arriba, como los códigos. */
  const cutRows = (axis: Axis) => {
    const cuts = axis === 'x' ? s.cutsX : s.cutsY, total = side[axis]
    const rows = cuts.map((c, i) => (
      <div className="corte-fila" key={axis + i}>
        <Medida
          label={`${t.cutName(axis, axis === 'x' ? i + 1 : cuts.length - i)}, ${t.cutFrom[axis]}`}
          value={(axis === 'x' ? c : 1 - c) * total} min={0} max={total} step={0.1} unit="mm"
          onChange={(v) => move(axis, i, axis === 'x' ? v : total - v)}
        />
        <button type="button" aria-label={`${t.removeCut}: ${t.cutName(axis, axis === 'x' ? i + 1 : cuts.length - i)}`} onClick={() => removeCut(axis, i)}>{t.removeCut}</button>
      </div>
    ))
    return axis === 'x' ? rows : rows.reverse()
  }

  const heaviest = Math.max(0, ...(result?.pieces ?? []).map((p) => p.segments))
  const ready = Boolean(result) && !empty && !failed && !progress

  const notices: { key: string; kind?: 'ok'; text: string; action?: [string, () => void] }[] = []
  if (failed) notices.push({ key: 'run', text: t.errors.run })
  if (result && !failed) {
    if (empty) notices.push({ key: 'empty', text: t.noInk })
    if (full) notices.push({ key: 'full', text: t.allInk })
    if (result.lines && !s.thicken) {
      notices.push({ key: 'lines', text: t.lines(result.lines, s.minWidth), action: [t.thicken, () => set({ thicken: true })] })
    }
    if (s.thicken) {
      notices.push({ key: 'thick', text: t.thickened(result.lines, s.minWidth), action: [t.undo, () => set({ thicken: false })] })
    }
    if (result.gaps) notices.push({ key: 'gaps', text: t.gaps(result.gaps, s.minWidth) })
    if (result.pixelMm > COARSE_PIXEL) notices.push({ key: 'res', text: t.lowRes(result.pixelMm) })
    const big = pieces.filter((p) => !p.fits).map((p) => p.code)
    if (big.length && bare) notices.push({ key: 'big', text: t.bareTooBig, action: [t.useOutline, () => set({ baseStyle: 'outline' })] })
    else if (big.length) notices.push({ key: 'big', text: t.tooBig(big) })
    if (fresh && result.loose.length) {
      const wider = Math.min(LIMITS.baseMargin.max, s.baseMargin + 2)
      notices.push(bare
        ? s.joinLoose || result.loose.length > MANY_JOINTS
          ? { key: 'loose', text: s.joinLoose ? t.joinFailed(result.loose.length) : t.looseLines(result.loose.length), action: [t.useOutline, () => set({ baseStyle: 'outline' })] }
          : { key: 'loose', text: t.looseLines(result.loose.length), action: [t.joinLoose, () => set({ joinLoose: true })] }
        : { key: 'loose', text: t.looseBase(result.loose.length), ...(wider > s.baseMargin && { action: [t.moreMargin(wider), () => set({ baseMargin: wider })] as [string, () => void] }) })
    }
    if (fresh && bare) {
      if (result.idle.length) notices.push({ key: 'idle', text: t.idleBars(result.idle.length) })
      if (result.unfused && !(s.joinLoose && result.loose.length)) notices.push({ key: 'unfused', text: t.barsFailed })
      const long = [...result.joints, ...result.spans].filter((mm) => mm > LONG_JOINT).length
      if (s.faceDown && long) notices.push({ key: 'air', text: t.longJoints(long, LONG_JOINT), action: [t.faceUp, () => set({ faceDown: false })] })
      if (result.joints.length > MANY_JOINTS) notices.push({ key: 'many', text: t.manyJoints(result.joints.length), action: [t.useOutline, () => set({ baseStyle: 'outline' })] })
    }
    if (bare && s.minWidth < BARE_WIDTH) notices.push({ key: 'bare', text: t.thinBare, action: [t.useBareWidth(BARE_WIDTH), () => set({ minWidth: BARE_WIDTH })] })
    if (divided && s.pins && thinForPins(s)) {
      notices.push({ key: 'base', text: s.base < pinHole(s) + 0.6 ? t.noPinsBase(s.base) : t.thinBase(s.base), action: [t.useBase, () => set({ base: 5 })] })
    } else if (division.pinsImpossible) notices.push({ key: 'pins', text: t.noPinsSize })
    const unlabelled = result.pieces.filter((p) => p.unlabelled).map((p) => p.layout.code)
    if (unlabelled.length) notices.push({ key: 'labels', text: t.unlabelled(unlabelled) })
    if (!s.mirror) notices.push({ key: 'mirror', text: t.mirrorOff })
    if (!notices.length) notices.push({ key: 'ok', kind: 'ok', text: t.fine })
  }

  const warnings = notices.filter((x) => x.kind !== 'ok').length
  /** Sin nada que imprimir, el aviso se ve también sobre el dibujo. */
  const grave = notices.find((x) => ['run', 'empty', 'full'].includes(x.key))

  const toolNames = { size: t.toolSize, crop: t.frame, cut: t.toolCut, join: t.addJoin, hand: t.toolHand, zoom: t.toolZoom }
  const panelNames = { image: t.image, plate: t.plate, division: t.pieces }
  const handHint = TACTIL ? t.handTouch : t.handHint, zoomHint = TACTIL ? t.zoomTouch : t.zoomHint(CTRL)
  const hint = navigating && view !== 'plate' ? (navigating === 'hand' ? handHint : zoomHint) : view === 'original' ? t.cropHint : view === 'plate' ? t.drag : view === 'image' || !activeTool ? ''
    : activeTool === 'size' ? t.sizeHint : joining ? t.barHint : t.cutHint
  const flat = view !== 'plate'
  const camera = cameras[view] ?? ENCAJADA
  const moveCamera = (change: (c: Camara) => Camara) => setCameras((all) => ({ ...all, [view]: change(all[view] ?? ENCAJADA) }))
  const encuadre: Encuadre = { camara: camera, onCamara: moveCamera, nav: navigating }
  const zoomIn = () => moveCamera((c) => acercar(c, PASO)), zoomOut = () => moveCamera((c) => acercar(c, 1 / PASO))
  const fitView = () => moveCamera(() => ENCAJADA)
  const pickFile = () => input.current!.click()
  const showExport = () => {
    setError('')
    setExporting(true)
  }
  const actions: Record<Atajo, () => void> = {
    open: () => { if (!opening) pickFile() }, save: () => void saveProject(), export: showExport, undo, redo,
    size: () => pickTool('size'), crop: () => pickTool('crop'), cut: () => pickTool('cut'), join: () => pickTool('join'),
    hand: () => pickTool('hand'), zoom: () => pickTool('zoom'),
    zoomIn: () => { if (flat) zoomIn() }, zoomOut: () => { if (flat) zoomOut() }, fit: () => { if (flat) fitView() },
  }
  shortcuts.current = (id) => actions[id]()
  const menus: Menu[] = [
    { id: 'file', label: t.menuFile, items: [
      { label: t.openProject, onClick: pickFile, disabled: opening, keys: tecla('open') },
      { label: t.save, onClick: () => void saveProject(), hint: t.projectHint, keys: tecla('save') },
      null,
      { label: t.export, onClick: showExport, keys: tecla('export') },
    ] },
    { id: 'edit', label: t.menuEdit, items: [
      { label: t.undo, onClick: undo, disabled: !canUndo, keys: tecla('undo') },
      { label: t.redo, onClick: redo, disabled: !canRedo, keys: tecla('redo') },
      null,
      { label: t.left, onClick: () => turn(-90) },
      { label: t.right, onClick: () => turn(90) },
      { label: t.noCrop, onClick: () => set({ crop: FULL }), disabled: !cropped },
      null,
      { label: t.reset, onClick: () => set({ ...DEFAULTS, bedWidth: s.bedWidth, bedDepth: s.bedDepth, bedMargin: s.bedMargin }) },
    ] },
    { id: 'view', label: t.menuView, items: [
      ...VIEWS.map((v) => ({ label: t.views[v], checked: view === v, onClick: () => setView(v) })),
      null,
      { label: t.zoomIn, onClick: zoomIn, disabled: !flat, keys: tecla('zoomIn') },
      { label: t.zoomOut, onClick: zoomOut, disabled: !flat, keys: tecla('zoomOut') },
      { label: t.fit, onClick: fitView, disabled: !flat, keys: tecla('fit') },
      null,
      ...CAPAS.map((id) => ({ label: t.layerNames[id], checked: layers[id], disabled: !tieneCapa(view, id), onClick: () => setLayer(id, !layers[id]) })),
      null,
      { label: t.apart, checked: apart, disabled: !divided, onClick: () => { setApart(!apart); setView('plate') } },
    ] },
    { id: 'language', label: t.language, items: (Object.keys(IDIOMAS) as Idioma[]).map((x) => (
      { label: IDIOMAS[x].nombre, lang: IDIOMAS[x].codigo, checked: idioma === x, onClick: () => chooseLanguage(x) }
    )) },
  ]

  const measures = (
    <>
      <Medida label={t.width} value={size.width} {...limits('width')} step={0.1} unit="mm" onChange={setSide('width')} />
      <Medida label={t.height} value={size.height} {...limits('height')} step={0.1} unit="mm" onChange={setSide('height')} />
    </>
  )
  const cutModes = (
    <div className="grupo-botones" role="group" aria-label={t.cutMode}>
      {(['grid', 'manual'] as const).map((m) => (
        <button key={m} type="button" aria-pressed={s.cutMode === m} onClick={() => setMode(m)}>{t.cutModes[m]}</button>
      ))}
    </div>
  )
  const state = <p role="status">{divided ? t.split(pieces.length, size.width, size.height) : pieces[0].fits ? t.whole : t.uncut}</p>

  const zoomField = (
    <Medida label={t.toolZoom} value={camera.zoom * 100} min={ZOOM.min * 100} max={ZOOM.max * 100} step={1} unit="%" onChange={(v) => moveCamera((c) => acercar(c, v / 100 / c.zoom))} />
  )
  const toolPanels = {
    hand: () => <p>{handHint}</p>,
    zoom: () => <>
      {flat && zoomField}
      <p className="ayuda">{zoomHint}</p>
      <button type="button" disabled={!flat} onClick={fitView}>{t.fit}</button>
    </>,
    size: () => <>
      {measures}
      <p className="ayuda">{t.locked}</p>
      {state}
    </>,
    crop: () => <>
      <div className="grupo-botones">
        <button type="button" onClick={() => turn(-90)}>{t.left}</button>
        <button type="button" onClick={() => turn(90)}>{t.right}</button>
      </div>
      <Deslizador label={t.angle} value={s.rotation - quarter} min={-44} max={44} step={0.5} unit="°" onChange={(a) => set({ rotation: quarter + a })} />
      {t.crop.map((label, i) => (
        <Medida key={label} label={label} value={cuts[i] * 100} min={0} max={95} step={0.1} unit="%" onChange={setCut(i)} />
      ))}
      <button type="button" disabled={!cropped} onClick={() => set({ crop: FULL })}>{t.noCrop}</button>
    </>,
    cut: () => (bare ? <>
      <p>{t.bareWhole}</p>
      <button type="button" onClick={() => { set({ baseStyle: 'outline' }); setMode('manual') }}>{t.useOutline}</button>
    </> : <>
      {cutModes}
      <div className="grupo-botones" role="group" aria-label={t.toolCut}>
        {(['x', 'y'] as const).map((axis) => (
          <button key={axis} type="button" aria-pressed={activeTool === axis} onClick={(e) => chooseTool(axis, !e.detail)}>{axis === 'x' ? t.addX : t.addY}</button>
        ))}
      </div>
      <p className="ayuda">{t.manualHint}</p>
      {manual && <>
        {cutRows('x')}
        {cutRows('y')}
        <button type="button" onClick={() => set(gridCuts(size, s))}>{t.resetCuts}</button>
      </>}
      {state}
    </>),
    join: () => (bare ? <>
      <p className="ayuda">{t.barsHint}</p>
      <Medida label={t.barWidth} value={s.barWidth} {...LIMITS.barWidth} step={0.5} unit="mm" onChange={(barWidth) => set({ barWidth })} />
      <Medida label={t.joinHeight} value={s.joinHeight} {...LIMITS.joinHeight} step={0.1} unit="mm" onChange={(joinHeight) => set({ joinHeight })} />
      {/* Sin ratón, la unión aparece en el centro y se mueve con las flechas. */}
      <button type="button" className="solo-teclado" onClick={() => chooseJoin(true)}>{t.drawJoin}</button>
      {bars.length > 0 && <>
        <p>{t.bars(bars.length)}</p>
        <button type="button" disabled={picked === undefined || picked >= bars.length} onClick={() => setBar(picked!)}>{t.removeBar}</button>
        <button type="button" onClick={() => set({ bars: [] })}>{t.removeBars}</button>
      </>}
    </> : <>
      <p>{t.onlyBare}</p>
      <button type="button" onClick={() => set({ baseStyle: 'none' })}>{t.useBare}</button>
    </>),
  }

  const panels = {
    image: () => <>
      <Deslizador label={t.threshold} value={s.threshold} {...LIMITS.threshold} step={1} hint={t.thresholdHint} onChange={(threshold) => set({ threshold })} />
      <Deslizador label={t.brightness} value={s.brightness} {...LIMITS.brightness} step={1} onChange={(brightness) => set({ brightness })} />
      <Deslizador label={t.contrast} value={s.contrast} {...LIMITS.contrast} step={1} onChange={(contrast) => set({ contrast })} />
      <Deslizador label={t.blur} value={s.blur} {...LIMITS.blur} step={0.1} unit="px" onChange={(blur) => set({ blur })} />
      <Deslizador label={t.tolerance} value={s.tolerance} {...LIMITS.tolerance} step={0.05} ends={t.toleranceEnds} onChange={(tolerance) => set({ tolerance })} />
      <Deslizador label={t.minArea} value={s.minArea} {...LIMITS.minArea} step={0.1} unit="mm²" onChange={(minArea) => set({ minArea })} />
      <Casilla label={t.invert} checked={s.invert} onChange={(invert) => set({ invert })} />
      <hr />
      <Medida label={t.minWidth} value={s.minWidth} {...LIMITS.minWidth} step={0.05} unit="mm" onChange={(minWidth) => set({ minWidth })} />
      <p className="ayuda">{t.minWidthHint}</p>
    </>,
    plate: () => <>
      {measures}
      <hr />
      <div className="grupo-botones" role="group" aria-label={t.baseStyle}>
        {(['full', 'outline', 'none'] as const).map((b) => (
          <button key={b} type="button" aria-pressed={s.baseStyle === b} onClick={() => set({ baseStyle: b })}>{t.baseStyles[b]}</button>
        ))}
      </div>
      <p className="ayuda">{t.baseHints[s.baseStyle]}</p>
      {s.baseStyle === 'outline' && <Medida label={t.baseMargin} value={s.baseMargin} {...LIMITS.baseMargin} step={0.5} unit="mm" onChange={(baseMargin) => set({ baseMargin })} />}
      {bare ? <>
        <Medida label={t.lineHeight} value={s.lineHeight} {...LIMITS.lineHeight} step={0.1} unit="mm" onChange={(lineHeight) => set({ lineHeight })} />
        <Casilla label={t.joinLoose} checked={s.joinLoose} onChange={(joinLoose) => set({ joinLoose })} hint={t.joinHint} />
        {(s.joinLoose || bars.length > 0) && <Medida label={t.joinHeight} value={s.joinHeight} {...LIMITS.joinHeight} step={0.1} unit="mm" onChange={(joinHeight) => set({ joinHeight })} />}
        {s.joinLoose && fresh && <p className="ayuda">{t.joints(result.joints.length, jointHeight(s), s.lineHeight - jointHeight(s))}</p>}
        <button type="button" onClick={() => chooseJoin(false)}>{t.drawJoin}</button>
        <Casilla label={t.faceDown} checked={s.faceDown} onChange={(faceDown) => set({ faceDown })} hint={t.faceDownHint} />
      </> : <>
        <Medida label={t.base} value={s.base} {...LIMITS.base} step={0.1} unit="mm" onChange={(base) => set({ base })} />
        <Medida label={t.relief} value={s.relief} {...LIMITS.relief} step={0.1} unit="mm" onChange={(relief) => set({ relief })} />
        <p className="ayuda">{t.total(s.base + s.relief)}</p>
      </>}
      <hr />
      <Casilla label={t.mirror} checked={s.mirror} onChange={(mirror) => set({ mirror })} hint={t.mirrorHint} />
      {fresh && !empty && <p className="ayuda">{t.usage(result.volume, Math.round(100 * (1 - result.volume / result.fullVolume)))}</p>}
    </>,
    division: () => <>
      {state}
      <div className="campo">
        <label htmlFor="impresora">{t.printer}</label>
        <select
          id="impresora" value={printer}
          onChange={(e) => { const p = PRINTERS[+e.target.value]; if (p) set({ bedWidth: p.width, bedDepth: p.depth }) }}
        >
          {PRINTERS.map((p, i) => <option key={p.name} value={i}>{t.printerName(p.name, p.width, p.depth)}</option>)}
          {printer < 0 && <option value={-1}>{t.otherPrinter}</option>}
        </select>
      </div>
      <Medida label={t.bedWidth} value={s.bedWidth} {...LIMITS.bedWidth} step={1} unit="mm" onChange={(bedWidth) => set({ bedWidth })} />
      <Medida label={t.bedDepth} value={s.bedDepth} {...LIMITS.bedDepth} step={1} unit="mm" onChange={(bedDepth) => set({ bedDepth })} />
      <Medida label={t.bedMargin} value={s.bedMargin} {...LIMITS.bedMargin} step={0.5} unit="mm" onChange={(bedMargin) => set({ bedMargin })} />
      <p className="ayuda">{t.bedMarginHint}</p>
      <Casilla label={t.allowTurn} checked={s.allowTurn} onChange={(allowTurn) => set({ allowTurn })} />
      <hr />
      {bare ? <p className="ayuda">{t.bareWhole}</p> : <>
        {cutModes}
        {!manual && <p className="ayuda">{t.gridHint}</p>}
      </>}
      {divided && <>
        <Casilla label={t.pins} checked={s.pins} onChange={(pins) => set({ pins })} hint={t.pinsHint} />
        {s.pins && <Medida label={t.clearance} value={s.pinClearance} {...LIMITS.pinClearance} step={0.05} unit="mm" onChange={(pinClearance) => set({ pinClearance })} />}
        {division.pins.length > 0 && <p className="ayuda">{t.pinsNeeded(division.pins.length, pinLength(division.depth), pinHole(s))}</p>}
        <Casilla label={t.labels} checked={s.labels} onChange={(labels) => set({ labels })} hint={t.labelsHint} />
      </>}
    </>,
  }

  return (
    <div className={`taller ${over ? 'encima' : ''}`} {...drop}>
      {picker}
      <header>
        <Titulo text={t.title} />
        <BarraMenus menus={menus} />
        <span className="archivo" title={source.name}>{opening ? t.opening : source.name}</span>
        <button type="button" className="solo-icono" aria-label={t.undo} title={`${t.undo} (${tecla('undo')})`} disabled={!canUndo} onClick={undo}><Icono name="undo" /></button>
        <button type="button" className="solo-icono" aria-label={t.redo} title={`${t.redo} (${tecla('redo')})`} disabled={!canRedo} onClick={redo}><Icono name="redo" /></button>
        <button type="button" className="principal" onClick={showExport}>{t.export}</button>
      </header>

      <div className="herramientas" role="group" aria-label={t.viewsTools}>
        {TOOLS.map((x) => (
          <button
            key={x} type="button" className="solo-icono" aria-label={toolNames[x]} title={`${toolNames[x]} (${tecla(x)})`} aria-keyshortcuts={ATAJOS[x]}
            aria-pressed={shownTool === x && (navigating ? flat : view === 'pieces' || view === 'original')} onClick={() => pickTool(x)}
          >
            <Icono name={x} />
          </button>
        ))}
      </div>

      <main className="vista">
        {view === 'original' && <VistaRecorte encuadre={encuadre} bitmap={bitmap} settings={s} onCrop={(crop) => set({ crop })} />}
        {view === 'image' && result && <VistaEstampa encuadre={encuadre} result={result} bitmap={bitmap} settings={s} layers={layers} />}
        {view === 'pieces' && result && (
          <VistaDespiece
            encuadre={encuadre} result={result} bitmap={bitmap} settings={s} layers={layers} size={size} division={division} onMove={manual && !bare ? move : undefined}
            onRemove={removeCut} tool={activeTool} bars={bare ? bars : []} barWidth={s.barWidth} idle={fresh ? result.idle : []} onBar={setBar} picked={picked} onPick={setPicked}
            bed={{ width: s.bedWidth, height: s.bedDepth }} bedScale={bedScale(size, s)}
            onScale={(factor) => {
              const long = s.longSide * factor
              setSide(size.width >= size.height ? 'width' : 'height')(Math.abs(factor - bedScale(size, s)) < 1e-9 ? long : Math.round(long))
            }}
            onPlace={(axis, mm) => {
              setCuts(axis, placeCut(axis === 'x' ? s.cutsX : s.cutsY, mm, side[axis]))
            }}
          />
        )}
        {view === 'plate' && result && (
          <VistaMatriz result={result} apart={apart}>
            {divided && <Casilla label={t.apart} checked={apart} onChange={setApart} />}
          </VistaMatriz>
        )}
        <div className="flotante arriba" role="group" aria-label={t.viewsLabel}>
          {VIEWS.map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{t.views[v]}</button>
          ))}
        </div>
        {(error || grave) && !exporting && (
          <div className="mensaje" role="alert">
            <p>{error || grave!.text}</p>
            {error && <button type="button" className="solo-icono" aria-label={t.close} title={t.close} onClick={() => setError('')}><Icono name="close" /></button>}
          </div>
        )}
      </main>

      <aside aria-label={t.sections}>
        <div className="pestanas" role="group" aria-label={t.sections}>
          {PANELS.map((x) => (
            <button key={x} type="button" aria-pressed={panel === x} onClick={() => setPanel(x)}>{panelNames[x]}</button>
          ))}
        </div>
        <section className="panel" key={panel === 'tool' ? shownTool : panel}>
          <h2 className={panel === 'tool' ? '' : 'oculto'}>{panel === 'tool' ? toolNames[shownTool] : panelNames[panel]}</h2>
          {panel === 'tool' ? toolPanels[shownTool]() : panels[panel]()}
        </section>
        <PanelCapas view={view} layers={layers} onLayer={setLayer} open={layersOpen} onOpen={setLayersOpen} />
      </aside>

      <footer>
        <strong>{t.measures(size.width, size.height, thickness(s))}</strong>
        <span className="pista">{view === 'pieces' ? `${t.piecesSide}. ${hint}` : hint}</span>
        <span role="status">{busy ? t.working : ''}</span>
        {flat && (
          <div className="zoom" role="group" aria-label={t.toolZoom}>
            <button type="button" aria-label={t.zoomOut} title={`${t.zoomOut} (${tecla('zoomOut')})`} onClick={zoomOut}>−</button>
            <button type="button" title={`${t.fit} (${tecla('fit')})`} onClick={fitView}>{t.percent(camera.zoom * 100)}</button>
            <button type="button" aria-label={t.zoomIn} title={`${t.zoomIn} (${tecla('zoomIn')})`} onClick={zoomIn}>+</button>
          </div>
        )}
        <Emergente
          title={t.notices} className={warnings ? 'con-avisos' : ''}
          label={<><Icono name={warnings ? 'warning' : 'ok'} /><span aria-live="polite">{t.noticeCount(warnings)}</span></>}
        >
          <ul className="avisos">
            {notices.map((x) => (
              <li key={x.key} className={x.kind}>
                {x.text}
                {x.action && <button type="button" onClick={x.action[1]}>{x.action[0]}</button>}
              </li>
            ))}
          </ul>
        </Emergente>
      </footer>

      <Ventana open={exporting} title={t.export} close={t.close} onClose={() => setExporting(false)}>
        {errorBox}
        {grave && <p className="nota">{grave.text}</p>}
        {FORMATS.map((f) => (
          <Casilla
            key={f} label={t.formatNames[f]} hint={t.formatHints[f]} checked={formats.includes(f)}
            onChange={(on) => setFormats(FORMATS.filter((x) => (x === f ? on : formats.includes(x))))}
          />
        ))}
        {formats.includes('step') && (heaviest > HEAVY_STEP || (fresh && result.joints.length > MANY_JOINTS)) && <p className="nota">{t.heavyStep(heaviest * STEP_MB)}</p>}
        <button type="button" className="principal" disabled={!ready || !formats.length} onClick={() => void download('all')}>
          {t.downloadAll(divided || formats.length > 1)}
        </button>
        {divided && (
          <>
            <p className="ayuda">{t.zipHint}</p>
            <button type="button" disabled={!ready} onClick={() => void download('plan')}>{t.planOnly}</button>
            <details>
              <summary>{t.loose}</summary>
              <ul className="sueltas">
                {pieces.map(({ code }) => (
                  <li key={code}>
                    <strong>{code}</strong>
                    {FORMATS.map((f) => (
                      <button key={f} type="button" disabled={!ready} aria-label={t.looseFile(code, t.formatNames[f])} onClick={() => void download({ code }, [f])}>{t.formatNames[f]}</button>
                    ))}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
        <p role="status" className="ayuda">{progress ? t.making(progress.done, progress.total) : ''}</p>
      </Ventana>
    </div>
  )
}

function saveFile(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // Safari necesita que la dirección siga viva un momento después del clic.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Verdadero si un único contorno recorre todo el borde de la matriz. */
function coversAll(loop: { p: [number, number][] }[], { width, height }: { width: number; height: number }) {
  const area = Math.abs(loop.reduce((sum, { p }) => sum + p[0][0] * p[3][1] - p[3][0] * p[0][1], 0)) / 2
  return area > width * height * 0.99
}
