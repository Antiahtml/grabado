import { t } from './textos/index.ts'

/** Lado mayor con el que se trabaja. Más píxeles no aportan detalle imprimible y frenan el cálculo. */
const MAX_SIDE = 3000

class DecodeError extends Error {}

function toBitmap(image: CanvasImageSource, width: number, height: number, target?: number): Promise<ImageBitmap> {
  if (!width || !height) throw new DecodeError(t.errors.open)
  const k = target ? target / Math.max(width, height) : Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * k))
  canvas.height = Math.max(1, Math.round(height * k))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return createImageBitmap(canvas)
}

async function decodeSvg(file: File): Promise<ImageBitmap> {
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml')
  const svg = doc.documentElement
  if (svg.nodeName !== 'svg') throw new DecodeError(t.errors.open)
  // Sin medidas explícitas algunos navegadores no saben a qué tamaño dibujarlo.
  const box = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const length = (name: string) => {
    const v = svg.getAttribute(name)
    return v && !v.includes('%') ? parseFloat(v) : 0
  }
  const w = box?.[2] || length('width') || 300, h = box?.[3] || length('height') || 150
  if (!box) svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
  const k = MAX_SIDE / Math.max(w, h)
  svg.setAttribute('width', String(w * k))
  svg.setAttribute('height', String(h * k))
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return await toBitmap(img, w * k, h * k, MAX_SIDE)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function decodePsd(file: File): Promise<ImageBitmap> {
  const { readPsd } = await import('ag-psd')
  try {
    const { canvas } = readPsd(await file.arrayBuffer(), { skipLayerImageData: true, skipThumbnail: true })
    if (!canvas) throw new Error('sin imagen combinada')
    return await toBitmap(canvas, canvas.width, canvas.height)
  } catch {
    throw new DecodeError(t.errors.psd)
  }
}

async function decodeAi(file: File): Promise<ImageBitmap> {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const page = await (await task.promise).getPage(1)
    const size = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(size.width, size.height) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport }).promise
    return await toBitmap(canvas, canvas.width, canvas.height)
  } catch {
    throw new DecodeError(t.errors.ai)
  } finally {
    void task.destroy()
  }
}

/** Abre un archivo y lo devuelve como mapa de píxeles listo para trabajar. */
export async function decode(file: File): Promise<ImageBitmap> {
  const kind = file.name.split('.').pop()?.toLowerCase()
  try {
    if (kind === 'svg') return await decodeSvg(file)
    if (kind === 'psd') return await decodePsd(file)
    if (kind === 'ai') return await decodeAi(file)
    if (!['jpg', 'jpeg', 'png'].includes(kind ?? '')) throw new DecodeError(t.errors.type)
    const bitmap = await createImageBitmap(file)
    const out = await toBitmap(bitmap, bitmap.width, bitmap.height)
    bitmap.close()
    return out
  } catch (e) {
    throw e instanceof DecodeError ? e : new DecodeError(t.errors.open)
  }
}
