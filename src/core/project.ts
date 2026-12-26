import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { FORMATS, type Format } from './files.ts'
import { DEFAULTS, LIMITS, type Settings } from './settings.ts'

/** Un proyecto es un ZIP con la imagen original, sin tocar, y los ajustes. */
export const PROJECT_EXTENSION = 'grabado'
const VERSION = 1
const DATA = 'proyecto.json'
const IMAGE = /^imagen\.(jpg|jpeg|png|svg|psd|ai)$/
const MAX_SIZE = 1e9

export interface Project { name: string; image: Uint8Array; settings: Settings; formats: Format[] }
export class ProjectError extends Error {
  reason: 'invalid' | 'newer'
  constructor(reason: 'invalid' | 'newer') { super(reason); this.reason = reason }
}

export function packProject({ name, image, settings, formats }: Project): Uint8Array {
  const kind = name.split('.').pop()!.toLowerCase()
  const data = { app: 'grabado', version: VERSION, name, settings, formats }
  return zipSync({ [DATA]: strToU8(JSON.stringify(data, null, 2)), [`imagen.${kind}`]: [image, { level: 0 }] })
}

export function unpackProject(bytes: Uint8Array): Project {
  try {
    const files = unzipSync(bytes, { filter: (f) => (f.name === DATA || IMAGE.test(f.name)) && f.originalSize < MAX_SIZE })
    const data = JSON.parse(strFromU8(files[DATA]))
    const image = Object.keys(files).find((f) => IMAGE.test(f))
    if (data.app !== 'grabado' || !image) throw new ProjectError('invalid')
    if (!(data.version <= VERSION)) throw new ProjectError('newer')
    const kind = image.split('.').pop()!
    const name = typeof data.name === 'string' && data.name.toLowerCase().endsWith(`.${kind}`) ? data.name : image
    return {
      name, image: files[image], settings: readSettings(data.settings),
      formats: FORMATS.filter((f) => Array.isArray(data.formats) && data.formats.includes(f)),
    }
  } catch (e) {
    throw e instanceof ProjectError ? e : new ProjectError('invalid')
  }
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Toma solo los ajustes conocidos y con valores posibles; el resto queda por defecto. */
export function readSettings(raw: unknown): Settings {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out = { ...DEFAULTS } as Record<string, unknown>
  for (const [key, value] of Object.entries(DEFAULTS)) {
    const v = from[key]
    if (typeof value === 'boolean' && typeof v === 'boolean') out[key] = v
    if (typeof value === 'number' && isNumber(v)) {
      const { min, max } = LIMITS[key as keyof typeof LIMITS]
      out[key] = Math.min(max, Math.max(min, v))
    }
  }
  if (from.baseStyle === 'outline' || from.baseStyle === 'none') out.baseStyle = from.baseStyle
  if (Array.isArray(from.bars)) {
    out.bars = from.bars.filter((b) => Array.isArray(b) && b.length === 4 && b.every((v) => isNumber(v) && Math.abs(v) <= 1)).slice(0, 500)
  }
  if (from.cutMode === 'manual') out.cutMode = 'manual'
  for (const key of ['cutsX', 'cutsY']) {
    const cuts = from[key]
    if (Array.isArray(cuts)) out[key] = [...new Set(cuts.filter((c) => isNumber(c) && c > 0 && c < 1))].sort((a, b) => a - b)
  }
  const c = from.crop as Record<string, unknown> | undefined
  if (c && isNumber(c.x) && isNumber(c.y) && isNumber(c.w) && isNumber(c.h)
    && c.x >= 0 && c.y >= 0 && c.w > 0 && c.h > 0 && c.x + c.w < 1 + 1e-6 && c.y + c.h < 1 + 1e-6) {
    out.crop = { x: c.x, y: c.y, w: c.w, h: c.h }
  }
  return out as unknown as Settings
}
