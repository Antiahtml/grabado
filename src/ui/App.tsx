import { useCallback, useRef, useState, type DragEvent } from 'react'
import { addCut, bedScale, divide, gridCuts, moveCut, pinHole, placeCut, pinLength, thinForPins } from '../core/division.ts'
import { PRINTERS } from '../core/printers.ts'
import { HEAVY_STEP, slug, FORMATS, type Format } from '../core/files.ts'
import { packProject, PROJECT_EXTENSION, ProjectError, unpackProject } from '../core/project.ts'
import { DEFAULTS, FULL, LIMITS, jointHeight, placement, plateSize, thickness, type Settings } from '../core/settings.ts'
import { Casilla, Deslizador, Grupo, Medida, SelectorIdioma, Titulo } from './controles.tsx'
import { decode } from './decode.ts'
import { cambiarIdioma, idiomaInicial, t, type Idioma } from './textos/index.ts'
import type { Job } from '../worker.ts'
import { useMatriz } from './useMatriz.ts'
import { VistaDespiece, type Axis, type Bar, type Tool } from './VistaDespiece.tsx'
import { VistaEstampa } from './VistaEstampa.tsx'
import { VistaMatriz } from './VistaMatriz.tsx'
import { VistaRecorte } from './VistaRecorte.tsx'

type View = keyof typeof t.views
const SECTIONS = ['notices', 'plate', 'division', 'image', 'frame', 'detail', 'download', 'project'] as const
type Step = Pick<Settings, 'cutMode' | 'cutsX' | 'cutsY' | 'longSide' | 'bars'>
type Section = (typeof SECTIONS)[number]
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
  const [settings, setSettings] = useState<Settings>(DEFAULTS)
  const [idioma, setIdioma] = useState<Idioma>(() => {
    const first = idiomaInicial()
    cambiarIdioma(first)
    return first
  })
  const [section, setSection] = useState<Section>('plate')
  const [tool, setTool] = useState<Tool>('size')
  /** Tamaños y cortes anteriores, para deshacer. */
  const [picked, setPicked] = useState<number>()
  const [past, setPast] = useState<Step[]>([])
  const [view, setView] = useState<View>('pieces')
  const [marks, setMarks] = useState(true)
  const [apart, setApart] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(0)
  const { result, failed, busy, prepare, progress } = useMatriz(bitmap, settings)
  const set = useCallback((change: Partial<Settings>) => setSettings((s) => ({ ...s, ...change })), [])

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
        setSettings(project.settings)
        setPast([])
        setTool('size')
        setFormats(project.formats)
        return
      }
      const next = await decode(file)
      if (turn !== latest.current) return
      setPast([])
      setTool('size')
      setBitmap(next)
      setSource(file)
      // El recorte, el giro y los cortes son de la imagen anterior; las medidas y los ajustes se conservan.
      set({ crop: FULL, rotation: 0, thicken: false, cutMode: 'grid', cutsX: [], cutsY: [], bars: [] })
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
  const language = (
    <SelectorIdioma
      label={t.language} value={idioma}
      onChange={(next) => {
        cambiarIdioma(next)
        setIdioma(next)
        setError('')
      }}
    />
  )
  const errorBox = error && <p className="error" role="alert">{error}</p>

  if (!bitmap || !source) {
    return (
      <main className={`inicio ${over ? 'encima' : ''}`} {...drop}>
        {picker}
        {language}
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
  const remember = () => setPast((p) => [...p.slice(-49), { cutMode: s.cutMode, cutsX: s.cutsX, cutsY: s.cutsY, longSide: s.longSide, bars: s.bars }])
  const same = (a: Step) => a.cutMode === s.cutMode && a.longSide === s.longSide && a.cutsX.join() === s.cutsX.join() && a.cutsY.join() === s.cutsY.join() && a.bars.join() === s.bars.join()
  const undoable = past.findLastIndex((p) => !same(p))
  const undo = () => {
    set(past[undoable])
    if (past[undoable].cutMode === 'grid' && tool !== 'join') setTool('size')
    setPast(past.slice(0, undoable))
  }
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
  const activeTool = joining || (manual && !bare && tool !== 'join') ? tool : 'size'
  /** Con el ratón se dibuja en la vista. Con el teclado aparece en el centro y se mueve con las flechas. */
  const chooseJoin = (keyboard: boolean) => {
    setTool('join')
    setPicked(undefined)
    setView('pieces')
    if (!keyboard) return
    remember()
    const x = size.width / 2, y = size.height / 2, half = Math.min(10, size.width / 4)
    setBar(s.bars.length, { a: [x - half, y], b: [x + half, y] })
  }
  const removeCut = (axis: Axis, i: number) => {
    remember()
    setCuts(axis, (axis === 'x' ? s.cutsX : s.cutsY).filter((_, j) => j !== i))
  }
  /** Con el ratón, el corte se coloca en la vista. Con el teclado, se añade en medio de la franja más ancha. */
  const chooseTool = (axis: Axis, keyboard: boolean) => {
    setMode('manual', axis)
    const added = keyboard && addCut(axis === 'x' ? s.cutsX : s.cutsY, side[axis])
    if (added) {
      remember()
      setCuts(axis, added)
    }
  }
  const setMode = (cutMode: Settings['cutMode'], axis: Axis = 'x') => {
    if (cutMode !== s.cutMode) remember()
    set({ cutMode })
    setTool(cutMode === 'manual' ? axis : 'size')
    if (cutMode === 'manual') setView('pieces')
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

  return (
    <div className={`taller ${over ? 'encima' : ''}`} {...drop}>
      {picker}
      <header>
        <Titulo text={t.title} />
        <span className="archivo" title={source.name}>{source.name}</span>
        {language}
        <button type="button" disabled={opening} onClick={() => input.current!.click()}>{opening ? t.opening : t.openProject}</button>
      </header>

      <main className="vista">
        <div className="pestanas" role="group" aria-label={t.viewsLabel}>
          {(Object.keys(t.views) as View[]).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{t.views[v]}</button>
          ))}
        </div>
        <div className="marco">
          {view === 'original' && <VistaRecorte bitmap={bitmap} settings={s} onCrop={(crop) => set({ crop })} />}
          {view === 'image' && result && <VistaEstampa result={result} mirror={s.mirror} marks={marks} />}
          {view === 'pieces' && result && (
            <VistaDespiece
              result={result} size={size} division={division} onMove={manual && !bare ? move : undefined}
              onGrab={remember} onRemove={removeCut} tool={activeTool} bars={bare ? bars : []} barWidth={s.barWidth} idle={fresh ? result.idle : []} onBar={setBar} picked={picked} onPick={setPicked}
              bed={{ width: s.bedWidth, height: s.bedDepth }} bedScale={bedScale(size, s)}
              onScale={(factor) => {
                const long = s.longSide * factor
                setSide(size.width >= size.height ? 'width' : 'height')(Math.abs(factor - bedScale(size, s)) < 1e-9 ? long : Math.round(long))
              }}
              onPlace={(axis, mm) => {
                remember()
                setCuts(axis, placeCut(axis === 'x' ? s.cutsX : s.cutsY, mm, side[axis]))
              }}
            />
          )}
          {view === 'plate' && result && <VistaMatriz result={result} apart={apart} />}
        </div>
        {view === 'pieces' && (
          <div className="camaras" role="group" aria-label={t.viewsTools}>
            <button type="button" aria-pressed={activeTool === 'size'} onClick={() => setTool('size')}>{t.toolSize}</button>
            {(['x', 'y'] as const).map((axis) => (
              <button key={axis} type="button" disabled={bare} aria-pressed={activeTool === axis} onClick={(e) => chooseTool(axis, !e.detail)}>
                {axis === 'x' ? t.addX : t.addY}
              </button>
            ))}
            <button type="button" disabled={!bare} aria-pressed={joining} onClick={(e) => chooseJoin(!e.detail)}>{t.addJoin}</button>
            {joining && picked !== undefined && picked < bars.length && (
              <button type="button" onClick={() => { remember(); setBar(picked) }}>{t.removeBar}</button>
            )}
            <button type="button" disabled={undoable < 0} onClick={undo}>{t.undo}</button>
            <span className="ayuda">{activeTool === 'size' ? t.sizeHint : joining ? t.barHint : t.cutHint}</span>
          </div>
        )}
        <div className="pie">
          <strong>{t.measures(size.width, size.height, thickness(s))}</strong>
          {view === 'image' && <Casilla label={t.marks} checked={marks} onChange={setMarks} />}
          {view === 'pieces' && <span>{t.piecesSide}</span>}
          {view === 'plate' && divided && <Casilla label={t.apart} checked={apart} onChange={setApart} />}
          <span role="status">{busy ? t.working : ''}</span>
        </div>
      </main>

      <nav className="secciones" aria-label={t.sections}>
        {SECTIONS.map((x) => (
          <button key={x} type="button" aria-pressed={section === x} onClick={() => {
            setSection(x)
            document.querySelector('aside')!.scrollTo(0, 0)
          }}>
            {x === 'notices' && warnings ? `${t.notices} (${warnings})` : t[x]}
          </button>
        ))}
      </nav>

      <aside>
        {errorBox}
        <Grupo id="notices" active={section} title={t.notices}>
          <ul className="avisos" aria-live="polite">
            {notices.map((x) => (
              <li key={x.key} className={x.kind}>
                {x.text}
                {x.action && <button type="button" onClick={x.action[1]}>{x.action[0]}</button>}
              </li>
            ))}
          </ul>
        </Grupo>
        <Grupo id="plate" active={section} title={t.plate}>
          <div className="par">
            <Medida label={t.width} value={size.width} {...limits('width')} step={0.1} unit="mm" onChange={setSide('width')} />
            <Medida label={t.height} value={size.height} {...limits('height')} step={0.1} unit="mm" onChange={setSide('height')} />
          </div>
          <p className="ayuda">{t.locked}</p>
          <div className="medida">
            <span id="tipo-base">{t.baseStyle}</span>
            <div className="trio" role="group" aria-labelledby="tipo-base">
              {(['full', 'outline', 'none'] as const).map((b) => (
                <button key={b} type="button" aria-pressed={s.baseStyle === b} onClick={() => set({ baseStyle: b })}>{t.baseStyles[b]}</button>
              ))}
            </div>
          </div>
          <p className="ayuda">{t.baseHints[s.baseStyle]}</p>
          {s.baseStyle === 'outline' && <Medida label={t.baseMargin} value={s.baseMargin} {...LIMITS.baseMargin} step={0.5} unit="mm" onChange={(baseMargin) => set({ baseMargin })} />}
          {bare && <Medida label={t.lineHeight} value={s.lineHeight} {...LIMITS.lineHeight} step={0.1} unit="mm" onChange={(lineHeight) => set({ lineHeight })} />}
          {bare && <>
            <Casilla label={t.joinLoose} checked={s.joinLoose} onChange={(joinLoose) => set({ joinLoose })} hint={t.joinHint} />
            {!joining && <button type="button" onClick={() => chooseJoin(false)}>{t.drawJoin}</button>}
            {(joining || bars.length > 0) && <>
              <p className="ayuda">{t.barsHint}</p>
              <Medida label={t.barWidth} value={s.barWidth} {...LIMITS.barWidth} step={0.5} unit="mm" onChange={(barWidth) => set({ barWidth })} />
              {bars.length > 0 && <p className="ayuda">{t.bars(bars.length)}</p>}
              {bars.length > 0 && <button type="button" onClick={() => { remember(); set({ bars: [] }) }}>{t.removeBars}</button>}
            </>}
            {(s.joinLoose || bars.length > 0) && <Medida label={t.joinHeight} value={s.joinHeight} {...LIMITS.joinHeight} step={0.1} unit="mm" onChange={(joinHeight) => set({ joinHeight })} />}
            {s.joinLoose && fresh && <p className="ayuda">{t.joints(result.joints.length, jointHeight(s), s.lineHeight - jointHeight(s))}</p>}
            <Casilla label={t.faceDown} checked={s.faceDown} onChange={(faceDown) => set({ faceDown })} hint={t.faceDownHint} />
          </>}
          {!bare && <div className="par">
            <Medida label={t.base} value={s.base} {...LIMITS.base} step={0.1} unit="mm" onChange={(base) => set({ base })} />
            <Medida label={t.relief} value={s.relief} {...LIMITS.relief} step={0.1} unit="mm" onChange={(relief) => set({ relief })} />
          </div>}
          {!bare && <p className="ayuda">{t.total(s.base + s.relief)}</p>}
          {fresh && !empty && <p className="ayuda">{t.usage(result.volume, Math.round(100 * (1 - result.volume / result.fullVolume)))}</p>}
          <Casilla label={t.mirror} checked={s.mirror} onChange={(mirror) => set({ mirror })} hint={t.mirrorHint} />
        </Grupo>
        <Grupo id="division" active={section} title={t.division}>
          <p role="status">{divided ? t.split(pieces.length, size.width, size.height) : pieces[0].fits ? t.whole : t.uncut}</p>
          <div className="medida">
            <label htmlFor="impresora">{t.printer}</label>
            <select
              id="impresora" value={printer}
              onChange={(e) => { const p = PRINTERS[+e.target.value]; if (p) set({ bedWidth: p.width, bedDepth: p.depth }) }}
            >
              {PRINTERS.map((p, i) => <option key={p.name} value={i}>{t.printerName(p.name, p.width, p.depth)}</option>)}
              {printer < 0 && <option value={-1}>{t.otherPrinter}</option>}
            </select>
          </div>
          <div className="par">
            <Medida label={t.bedWidth} value={s.bedWidth} {...LIMITS.bedWidth} step={1} unit="mm" onChange={(bedWidth) => set({ bedWidth })} />
            <Medida label={t.bedDepth} value={s.bedDepth} {...LIMITS.bedDepth} step={1} unit="mm" onChange={(bedDepth) => set({ bedDepth })} />
          </div>
          <Medida label={t.bedMargin} value={s.bedMargin} {...LIMITS.bedMargin} step={0.5} unit="mm" onChange={(bedMargin) => set({ bedMargin })} />
          <p className="ayuda">{t.bedMarginHint}</p>
          <Casilla label={t.allowTurn} checked={s.allowTurn} onChange={(allowTurn) => set({ allowTurn })} />
          {bare ? <p className="ayuda">{t.bareWhole}</p> : (
            <>
          <div className="par" role="group" aria-label={t.cutMode}>
            {(['grid', 'manual'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={s.cutMode === m} onClick={() => setMode(m)}>{t.cutModes[m]}</button>
            ))}
          </div>
          <p className="ayuda">{manual ? t.manualHint : t.gridHint}</p>
          {manual && (
            <>
              {cutRows('x')}
              {cutRows('y')}
              <button type="button" onClick={() => { remember(); set(gridCuts(size, s)) }}>{t.resetCuts}</button>
            </>
          )}
            </>
          )}
          {divided && (
            <>
              <Casilla label={t.pins} checked={s.pins} onChange={(pins) => set({ pins })} hint={t.pinsHint} />
              {s.pins && <Medida label={t.clearance} value={s.pinClearance} {...LIMITS.pinClearance} step={0.05} unit="mm" onChange={(pinClearance) => set({ pinClearance })} />}
              {division.pins.length > 0 && <p className="ayuda">{t.pinsNeeded(division.pins.length, pinLength(division.depth), pinHole(s))}</p>}
              <Casilla label={t.labels} checked={s.labels} onChange={(labels) => set({ labels })} hint={t.labelsHint} />
            </>
          )}
        </Grupo>
        <Grupo id="image" active={section} title={t.image}>
          <Deslizador label={t.threshold} value={s.threshold} {...LIMITS.threshold} step={1} hint={t.thresholdHint} onChange={(threshold) => set({ threshold })} />
          <Deslizador label={t.brightness} value={s.brightness} {...LIMITS.brightness} step={1} onChange={(brightness) => set({ brightness })} />
          <Deslizador label={t.contrast} value={s.contrast} {...LIMITS.contrast} step={1} onChange={(contrast) => set({ contrast })} />
          <Deslizador label={t.blur} value={s.blur} {...LIMITS.blur} step={0.1} unit="px" onChange={(blur) => set({ blur })} />
          <Deslizador label={t.tolerance} value={s.tolerance} {...LIMITS.tolerance} step={0.05} ends={t.toleranceEnds} onChange={(tolerance) => set({ tolerance })} />
          <Deslizador label={t.minArea} value={s.minArea} {...LIMITS.minArea} step={0.1} unit="mm²" onChange={(minArea) => set({ minArea })} />
          <Casilla label={t.invert} checked={s.invert} onChange={(invert) => set({ invert })} />
        </Grupo>
        <Grupo id="frame" active={section} title={t.frame}>
          <div className="par">
            <button type="button" onClick={() => turn(-90)}>{t.left}</button>
            <button type="button" onClick={() => turn(90)}>{t.right}</button>
          </div>
          <Deslizador label={t.angle} value={s.rotation - quarter} min={-44} max={44} step={0.5} unit="°" onChange={(a) => set({ rotation: quarter + a })} />
          <div className="cuatro">
            {t.crop.map((label, i) => (
              <Medida key={label} label={label} value={cuts[i] * 100} min={0} max={95} step={0.1} unit="%" onChange={setCut(i)} />
            ))}
          </div>
          <p className="ayuda">{t.cropHint}</p>
          {cropped && <button type="button" onClick={() => set({ crop: FULL })}>{t.noCrop}</button>}
        </Grupo>
        <Grupo id="detail" active={section} title={t.detail}>
          <Medida label={t.minWidth} value={s.minWidth} {...LIMITS.minWidth} step={0.05} unit="mm" onChange={(minWidth) => set({ minWidth })} />
          <p className="ayuda">{t.minWidthHint}</p>
        </Grupo>
        <Grupo id="download" active={section} title={t.download}>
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
        </Grupo>
        <Grupo id="project" active={section} title={t.project}>
          <p className="ayuda">{t.projectHint}</p>
          <button type="button" onClick={() => void saveProject()}>{t.save}</button>
          <button type="button" onClick={() => { remember(); set({ ...DEFAULTS, bedWidth: s.bedWidth, bedDepth: s.bedDepth, bedMargin: s.bedMargin }) }}>{t.reset}</button>
        </Grupo>
      </aside>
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
