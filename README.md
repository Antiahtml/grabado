# Grabado

Aplicación web que convierte un dibujo en una matriz de estampación en relieve, lista para imprimir en 3D. Funciona como el linóleo: las zonas oscuras quedan en relieve y reciben la tinta.

**Úsala aquí: [antiahtml.github.io/grabado](https://antiahtml.github.io/grabado/)**

![Un dibujo dividido en seis piezas, con los cortes y los pasadores](docs/captura.jpg)

## Qué hace

- Abre JPG, PNG, SVG, PSD y AI. La imagen se procesa en el navegador y no sale del dispositivo.
- Permite girar, recortar y ajustar el umbral, el contraste y el contorno.
- Avisa de los trazos y blancos demasiado finos para imprimirse.
- Permite elegir la base: completa, recortada alrededor del dibujo o sin base, solo con las líneas. Sin base, puede unir los trozos sueltos por detrás, reforzar zonas con uniones dibujadas a mano y preparar la impresión boca abajo.
- Divide las matrices grandes en piezas que caben en la impresora, con pasadores de filamento de 1,75 mm y un código en el reverso.
- Descarga STEP, STL y DXF, y un plano de montaje en PDF.
- Guarda el proyecto en un archivo para continuar otro día.
- Está en castellano, catalán, gallego, euskera y aranés.

## Usarla en tu ordenador

Necesitas [Node.js](https://nodejs.org) en una versión reciente.

```bash
npm install
npm run dev
```

Después, abre la dirección que aparece en la terminal, normalmente `http://localhost:5173`.

Para pasar las pruebas usa `npm test`, y para compilar, `npm run build`.

## Estado

Primera versión, en pruebas. Falta comprobar:

- la impresión física: encaje de los pasadores, legibilidad del código y resistencia de las matrices sin base;
- Safari, Firefox, y móviles y tabletas reales;
- las traducciones, que no han revisado hablantes nativos. Se agradecen correcciones, sobre todo en euskera y aranés. Los textos están en `src/ui/textos/`.

Las decisiones del proyecto están en [DEFINICION.md](DEFINICION.md).

## Licencia

[MIT](LICENSE). Las tipografías tienen sus propias licencias, en [public/licencias-fuentes.txt](public/licencias-fuentes.txt).
