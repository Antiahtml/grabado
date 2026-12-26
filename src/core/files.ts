import { Zip, ZipDeflate } from 'fflate'
import type { Piece } from './division.ts'
import { toDxf } from './export-dxf.ts'
import { toStep } from './export-step.ts'
import { toStl, toTriangles, turnOver } from './export-stl.ts'

export const FORMATS = ['step', 'stl', 'dxf'] as const
export type Format = (typeof FORMATS)[number]
export interface OutputFile { name: string; bytes: Uint8Array }

/** A partir de aquí, el STEP de una pieza pesa unos 30 MB y los programas CAD tardan mucho en abrirlo. */
export const HEAVY_STEP = 20000

/** Nombre sin extensión ni caracteres que den problemas en otros sistemas o dentro de un STEP. */
export function slug(fileName: string): string {
  const plain = fileName.replace(/\.[^.]*$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return plain.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'matriz'
}

/** `code` se añade al nombre solo si la matriz está dividida. */
export function pieceFile({ plate }: Piece, format: Format, name: string, code?: string): OutputFile {
  const title = code ? `${name}-${code}` : name
  const make = {
    step: () => new TextEncoder().encode(toStep(plate, title)),
    dxf: () => new TextEncoder().encode(toDxf(plate)),
    stl: () => toStl(plate.faceDown ? turnOver(toTriangles(plate), plate) : toTriangles(plate)),
  }
  return { name: `${title}.${format}`, bytes: make[format]() }
}

/** Comprime los archivos uno a uno, para no tenerlos todos en memoria a la vez. */
export async function zipFiles(files: Iterable<OutputFile> | AsyncIterable<OutputFile>): Promise<Blob> {
  const parts: BlobPart[] = []
  let failure: Error | null = null
  const zip = new Zip((error, chunk) => {
    failure ??= error
    if (chunk) parts.push(chunk as Uint8Array<ArrayBuffer>)
  })
  for await (const { name, bytes } of files) {
    const entry = new ZipDeflate(name, { level: 6 })
    zip.add(entry)
    entry.push(bytes, true)
  }
  zip.end()
  if (failure) throw failure
  return new Blob(parts, { type: 'application/zip' })
}
