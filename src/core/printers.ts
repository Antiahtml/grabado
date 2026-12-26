/** Superficies de impresión habituales, en milímetros. Los modelos con la misma cama van juntos. */
export const PRINTERS: { name: string; width: number; depth: number }[] = [
  { name: 'Bambu Lab P2S, P1S, X1C y A1', width: 256, depth: 256 },
  { name: 'Bambu Lab A1 mini', width: 180, depth: 180 },
  { name: 'Prusa MK4S', width: 250, depth: 210 },
  { name: 'Prusa CORE One', width: 250, depth: 220 },
  { name: 'Prusa XL', width: 360, depth: 360 },
  { name: 'Creality Ender-3 V3 SE', width: 220, depth: 220 },
  { name: 'Anycubic Kobra 3', width: 250, depth: 250 },
  { name: 'Elegoo Neptune 4 Plus', width: 320, depth: 320 },
  { name: 'Elegoo Neptune 4 Max', width: 420, depth: 420 },
]
