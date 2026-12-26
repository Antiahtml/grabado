/** Números y plurales según el idioma. */
export function formato(locale: string) {
  const n = (v: number, d = 1) => v.toLocaleString(locale, { maximumFractionDigits: d })
  return { n, plural: (c: number, one: string, many: string) => `${n(c)} ${c === 1 ? one : many}` }
}
export const lista = (codes: string[]) => codes.slice(0, 8).join(', ') + (codes.length > 8 ? '…' : '')
