# Definición del proyecto

Aplicación web que convierte imágenes en matrices de estampación en relieve para imprimir en 3D, similares a las de linograbado.

**Estado:** aprobada el 25 de diciembre de 2026, con cambio de estilo visual.

## 1. Uso

- **Público:** general, sin conocimientos previos de 3D.
- **Estampación:** a mano, sobre papel y tela.
- **Impresora de referencia:** Bambu Lab P2S, de filamento. Configurable para otras.
- **Tintas:** una sola en la primera versión.
- **Dispositivos:** sobre todo ordenador; adaptada a tableta y móvil.

## 2. Imagen

- **Formatos:** JPG, PNG, SVG, PSD y AI.
  - PSD y AI se leen como imagen final, sin capas editables.
  - Los AI deben estar guardados con compatibilidad PDF. Falta comprobarlo en el navegador.
- **Resultado:** blanco y negro por umbral, sin grises. Lo negro queda en relieve y entinta.
- **Ajustes:** umbral, brillo, contraste, suavizado, eliminar motas, invertir, recortar y girar.
- **Efecto espejo:** automático, con opción de desactivarlo.
- **Detalles demasiado finos:** la aplicación avisa y ofrece engrosarlos. Nunca modifica el dibujo sin consentimiento.
- **Imagen con poca resolución para el tamaño elegido:** la aplicación avisa.

## 3. Generación del relieve

- Se aceptan imágenes de píxeles y vectoriales.
- En las de píxeles, la aplicación traza el contorno automáticamente. En los SVG se aprovechan los contornos existentes cuando sea posible.
- Un control de **fidelidad del contorno** va de «fiel al píxel» a «suave», con vista previa.
- Las paredes del relieve son verticales.

## 4. Matriz

- **Tamaño:** ampliable o reducible manteniendo las proporciones, aunque supere la cama de impresión.
- **Base:** 3 mm por defecto, editable.
- **Relieve:** 2 mm por defecto, editable. Se suma a la base: 5 mm en total.
- **Extras opcionales:** marco, marcas de registro, esquinas redondeadas, asa y texto en el reverso.

## 5. Cama y división en piezas

- **Cama:** lista de impresoras y medidas libres, con margen de seguridad.
- **División:** automática cuando la matriz no cabe, sin cambiar sus dimensiones totales.
- **Giro:** las piezas pueden girarse si así se reduce su número.
- **Tipos de corte, a elección del usuario:**
  1. Cuadrícula regular.
  2. Cortes rectos que se pueden mover a mano.
  3. Cortes que siguen los blancos del dibujo.
- **Unión:** pasadores por el canto.
  - Trozos de filamento de 1,75 mm, con holgura ajustable.
  - Al dividir, avisar si la base es demasiado fina y sugerir 5 mm.
  - Los cortes que siguen los blancos encajan por su forma, sin pasadores.
- **Identificación:** código (A1, A2...) y flecha de orientación en el reverso.

## 6. Vistas

1. Imagen procesada.
2. Matriz en 3D.
3. Despiece, con la posición de cada pieza.
4. Simulación de la estampa final.

## 7. Descarga

- **STEP:** formato CAD 3D principal. Puede ser lento con imágenes muy detalladas; se probará al principio.
- **DXF:** contornos 2D para CAD, láser o CNC.
- **STL:** alternativa compatible con cualquier programa de impresión.
- Archivos sueltos o en un ZIP, con un plano de montaje en PDF.
- **Proyecto:** archivo descargable que permite continuar más tarde. Sin cuentas de usuario.

## 8. Técnica

- React, TypeScript y Three.js.
- Todo se procesa en el navegador: las imágenes no salen del dispositivo.
- La carpeta permanece en iCloud Drive. Se intentará que las dependencias no se sincronicen.
- Repositorio público en GitHub desde el 26 de diciembre de 2026.
- Web publicada en GitHub Pages. Se actualiza sola con cada cambio que se sube a `main`, si pasan las pruebas.
- Licencia MIT.

## 9. Diseño

- **Carácter:** mezcla de scrapbooking, fanzine de los ochenta y sketchbook.
- **Estilo elegido:** «Mesa de corte». Papeles rasgados y pegados sobre una base de corte verde, rótulos a máquina, avisos escritos a mano y título con letras recortadas.
  - Desde el 26 de diciembre de 2026, este estilo queda en la portada y el logotipo. La zona de trabajo es oscura y neutra (apartado 19).
- **Organización:** una sola pantalla con controles y vista previa.
- Idiomas: castellano, catalán, gallego, euskera y aranés. Convendría una revisión por hablantes nativos.
- Nombre provisional: «Grabado».

## 10. Fases

Primera versión:

1. **Prueba técnica (hecha):** de imagen a contorno, y de contorno a STEP, DXF y STL. Incluye medir el límite de detalle del STEP.
2. **Imagen y matriz (hecha):** subida, ajustes, avisos, medidas y vista 3D.
3. **División (hecha):** cama, cuadrícula, cortes móviles, pasadores y despiece.
4. **Descarga (hecha):** archivos, plano de montaje y proyecto guardable.
5. **Acabado (hecha):** diseño, idiomas, tableta y móvil.

Segunda versión: cortes que siguen los blancos.

Más adelante, si interesa: tramas para simular grises y varias tintas.

## 11. Resultados de la prueba técnica (25 de diciembre de 2026)

Tres dibujos sintéticos de 1600 × 1200 píxeles, en una matriz de 300 × 225 mm:

| | Simple | Medio | Denso |
|---|---|---|---|
| Contornos | 18 | 377 | 1383 |
| Diferencia con el original | 0,07 % | 0,84 % | 2,93 % |
| STEP | 0,4 MB | 23,6 MB | 73,8 MB |
| DXF | 0,1 MB | 2,9 MB | 9,1 MB |
| STL | 0,4 MB | 10 MB | 32,6 MB |
| Apertura del STEP en FreeCAD | 0,2 s | 12 s | No terminó de validarse en 240 s |

- Los tres formatos se generan con curvas reales a partir de píxeles; solo el STL las convierte en segmentos, con un error máximo de 0,01 mm.
- STEP simple y medio: sólidos válidos y cerrados en FreeCAD.
- DXF: los tres sin errores en ezdxf.
- STL: los tres sin aristas abiertas. El medio también se comprobó en Bambu Studio.
- **Límite:** el STEP pesa demasiado con dibujos muy densos. La aplicación debería avisar y recomendar STL.
- **Pendiente:** probar con dibujos reales, en el navegador y con una impresión física.

## 12. Estado de la fase 2 (25 de diciembre de 2026)

- Hecho: subida de JPG, PNG, SVG, PSD y AI, ajustes, giro y recorte, medidas proporcionales, avisos, engrosado opcional, vista de la estampa y vista 3D.
- Los SVG se convierten en píxeles (3000 de lado mayor) y se vuelven a trazar. No se aprovechan todavía sus contornos originales.
- El trazo mínimo imprimible es de 0,5 mm por defecto, editable.
- **Sin fase asignada:** los extras opcionales de la matriz (marco, marcas de registro, esquinas, asa y texto en el reverso).
- **Pendiente de probar:** AI y PSD creados con Illustrator y Photoshop, dibujos reales, y Safari y Firefox.
- El aspecto actual es provisional.

## 13. Estado de la fase 3 (26 de diciembre de 2026)

- **Cama:** lista de impresoras, medidas libres, margen de 5 mm por lado y giro de piezas de 90°.
- **Cuadrícula:** piezas iguales, las menos posibles.
- **Cortes a mano:** se arrastran, se mueven con el teclado o se escriben en milímetros. Se pueden añadir y quitar. Van de lado a lado de la matriz y dejan al menos 20 mm entre ellos. Si una pieza no cabe, la aplicación la marca y avisa, sin mover los cortes.
  - Desde el 26 de diciembre de 2026, los cortes a mano empiezan con los de la cuadrícula, para seguir desde ahí (antes, con la matriz entera). Si ya había cortes a mano y se vuelve a «Cuadrícula», al pasar otra vez a mano se parte de la cuadrícula; «Deshacer» recupera los anteriores. En la vista Matriz, una línea sigue al ratón con su distancia al borde y el clic la deja fija. Con el dedo se desliza y se suelta. «Deshacer» quita los últimos cambios.
- **Cama y tamaño en el dibujo** (26 de diciembre de 2026): el despiece muestra la cama de la impresora elegida a la misma escala que la matriz. Con «Tamaño», la imagen se agranda o reduce arrastrando una esquina, siempre en proporción, y se ajusta sola al llegar al máximo que cabe sin dividir. «Deshacer» también recupera el tamaño anterior. La aplicación se abre en esta vista.
- **Pasadores:** agujeros de 8 mm de profundidad en cada canto, a un máximo de 80 mm entre sí. Holgura de 0,2 mm por defecto. La aplicación indica cuántos trozos de filamento hacen falta y de qué largo.
  - Con una base de menos de unos 3,6 mm avisa y ofrece cambiarla a 5 mm. Por debajo de unos 2,6 mm no los pone.
- **Reverso:** código y flecha hundidos 0,4 mm. Las letras son filas y los números, columnas, empezando arriba a la izquierda por la cara que entinta.
- **Vistas:** despiece con medidas, y 3D con las piezas juntas o separadas, también por debajo.
- En cada corte, el relieve se retira 0,01 mm por lado para que los archivos sean válidos. Las medidas totales no cambian.
- **Comprobado:** STEP de piezas simples y medias válido en FreeCAD, y dos STL correctos en Bambu Studio. Los STL del dibujo denso cierran sin aristas abiertas.
- **Pendiente de probar:** encaje real de los pasadores, legibilidad del código impreso, y Safari y Firefox.
- Los extras de la matriz (marco, marcas de registro, esquinas, asa y texto en el reverso) siguen sin fase asignada.

## 14. Estado de la fase 4 (26 de diciembre de 2026)

- **Archivos:** STEP, STL y DXF, a elegir. STEP y STL vienen marcados. Se descargan juntos en un ZIP o pieza a pieza.
- **DXF:** solo el contorno de la pieza y el relieve, sin agujeros ni códigos.
- **Plano de montaje:** PDF en A4 con el conjunto por las dos caras, material, pasos y lista de piezas. Va en el ZIP cuando la matriz está dividida y también se descarga aparte.
- **Proyecto:** archivo `.grabado` con la imagen original, los ajustes y los formatos elegidos. Se abre como una imagen más. Si está dañado, la aplicación avisa y conserva lo que había abierto.
- **Aviso de STEP pesado:** a partir de unos 30 MB por pieza, recomienda STL.
- Bibliotecas añadidas: fflate (ZIP) y pdf-lib (PDF), ambas con licencia MIT.
- **Comprobado:** ZIP íntegros, DXF sin errores en ezdxf y las descargas en la versión compilada, con los archivos interceptados en la página. El ZIP más pesado (dibujo denso, tres formatos) ocupa 26 MB y tarda unos 3 segundos.
- **Pendiente de probar:** guardar en disco desde Safari, Firefox y móvil, e impresión real.
- Los extras de la matriz siguen sin fase asignada.

## 15. Estado de la fase 5 (26 de diciembre de 2026)

- **Diseño:** estilo «Mesa de corte» en toda la aplicación. Las tipografías van dentro de la web, sin pedir nada a otros servidores. Sus licencias (OFL-1.1 y Apache-2.0) están en `public/licencias-fuentes.txt`.
- **Idiomas:** castellano, catalán, gallego, euskera y aranés en la aplicación, los errores y el plano de montaje. Se elige el del navegador; si no está, castellano. El cambio a mano se recuerda en ese navegador.
- **Traducciones sin revisar por hablantes nativos.** Las de euskera y aranés son las que más lo necesitan.
- **Tableta y móvil:** en pantallas estrechas y con el móvil tumbado, la vista queda siempre visible y los controles se abren por secciones. En pantallas táctiles, los botones y campos son más grandes.
- **Comprobado:** 53 pruebas automáticas, la versión compilada, los cinco idiomas sin textos cortados en ordenador, tableta y móvil simulados, el plano en los cinco idiomas y el foco del teclado en la portada.
- **Pendiente de probar:** móvil y tableta reales, Safari y Firefox.
- Los extras de la matriz siguen sin fase asignada.

## 16. Tipo de base (26 de diciembre de 2026)

- **Completa:** el rectángulo de siempre. Es la opción por defecto.
- **Recortada:** sigue la silueta del dibujo con un margen editable, de 3 mm por defecto. Rellena los huecos de menos de 25 mm² y las ranuras de menos de unos 2 mm, y redondea los rincones. Se puede dividir: los pasadores solo se ponen donde hay material a los dos lados, y no se crean piezas vacías.
- **Sin base:** solo las líneas, con 5 mm de altura por defecto. No se divide, porque no hay dónde poner los pasadores. Para estampar hay que pegarla a un soporte rígido.
- **Trozos sueltos:** la aplicación los cuenta y los marca en naranja en el despiece. No cambia el dibujo: ofrece usar la base recortada o ampliar el margen.
- **Líneas finas sin base:** avisa si el trazo mínimo es menor de 1 mm. Ese valor es una estimación, pendiente de probar imprimiendo.
- **Material:** muestra el volumen en macizo y el ahorro frente a la base completa. El laminador gastará menos si usa relleno parcial, así que el ahorro real puede variar.
- **Pendiente de probar:** la impresión y la estampación de las dos opciones nuevas.

## 17. Uniones y boca abajo (26 de diciembre de 2026)

Dos casillas independientes, solo para «Sin base». Vienen desactivadas.

- **Unir los trozos sueltos:** añade material solo entre cada trozo y el que tiene más cerca, hasta que todo queda en una pieza. Las uniones van por detrás, con 2 mm de grosor por defecto y como mucho el 60 % de la altura, para que no se entinten. La cara que entinta no cambia.
- **Muchas uniones:** con más de 100, recomienda la base recortada, y STL en lugar de STEP. Con 334 uniones, FreeCAD no abrió el STEP en más de 6 minutos.
- **Si no se pueden calcular con seguridad,** las líneas quedan como estaban y la aplicación lo avisa. En las pruebas solo pasó con el dibujo más denso a 80 mm.
- **Imprimir boca abajo:** los archivos STEP y STL salen girados, no reflejados. El DXF y las vistas no cambian. Avisa de las uniones de más de 10 mm, que se imprimen en el aire. Ese valor es una estimación.
- **Comprobado:** sólidos únicos y válidos en FreeCAD con 9, 26 y 53 uniones; en Bambu Studio, también con 334 y 1035.
- **Pendiente de probar:** la resistencia de las uniones, el voladizo boca abajo y si la primera capa ensancha las líneas.

## 18. Uniones a mano (26 de diciembre de 2026)

- **Dibujar:** con «Sin base», la herramienta «Unión a mano» del despiece añade refuerzos arrastrando de un punto a otro. Van por detrás, como las uniones automáticas y con su mismo grosor. El ancho, de 6 mm por defecto, es común a todas.
- **Corregir:** cada unión se mueve entera o por un extremo, con el ratón, el dedo o las flechas del teclado. Se quita con el botón o con Supr. «Deshacer» también las recupera.
- **Siguen al dibujo** al cambiar el tamaño, el giro, el recorte o el espejo, y se guardan en el proyecto. Al abrir otra imagen se borran.
- **Con las automáticas:** si una unión a mano ya une dos trozos, la aplicación no añade otra entre ellos.
- **Avisos:** marca en rojo las que no tocan ninguna línea, que no se imprimen.
- **Pendiente de probar:** cuánto refuerzan de verdad, imprimiendo.

## 19. Programa de trabajo (26 de diciembre de 2026)

La aplicación pasa de una página con una columna larga de controles a un espacio de trabajo como el de Photopea, Photoshop web, Figma o xTool Creative Space. Se hace en cuatro fases, y cada una se aprueba antes de seguir.

1. **Estructura (hecha y aprobada):**
   - Una sola cabecera con los menús Archivo, Edición, Ver e Idioma, «Deshacer» y «Exportar».
   - Herramientas a la izquierda: tamaño, giro y recorte, cortar en piezas y unión a mano. Al elegir una, el panel muestra sus opciones.
   - Panel fijo a la derecha con tres pestañas: Imagen, Matriz y Piezas.
   - Vistas Matriz (antes Despiece), Estampa y 3D sobre el dibujo. El recorte se abre con su herramienta.
   - Los avisos se cuentan en la barra inferior y se abren desde ahí. Si no hay nada que imprimir, el aviso sale también sobre el dibujo.
   - La descarga está en la ventana «Exportar».
2. **Manejo (hecho y aprobado):**
   - **Zoom:** del 25 al 2000 %. El 100 % es el dibujo encajado en la ventana, no su tamaño real. Con la herramienta Zoom, pellizcando, con ⌘ o Ctrl y la rueda, o con los botones de abajo. Cada vista plana recuerda el suyo.
   - **Mover el lienzo:** con la herramienta Mano, la rueda, dos dedos, el botón central o arrastrando con la barra espaciadora pulsada.
   - **Deshacer y rehacer:** todos los ajustes, hasta 100 pasos. Un arrastre entero o un número escrito seguido cuentan como un paso. Al abrir otra imagen se empieza de cero.
   - **Atajos:** ⌘ o Ctrl con O (abrir), S (guardar), E (exportar) y Z (deshacer); rehacer con ⇧⌘Z o Ctrl+Y. Herramientas con V, C, K, U, H y Z. Zoom con +, − y 0, sin ⌘ para no quitarle el suyo al navegador. Se ven en los menús y al pasar por cada herramienta.
   - Con dibujos muy detallados, al navegar se estira lo ya pintado y se repinta al parar.
3. **Capas (hecha y aprobada):**
   - Panel plegable al pie de los ajustes, y también en el menú Ver: avisos, cortes y piezas, relieve, original y cama. Al empezar están todas a la vista menos el original.
   - En Matriz están las cinco; en Estampa, avisos, relieve y original; en Recorte y 3D, ninguna.
   - **Original** con el relieve encima: en verde, lo que debía entintar y no ha quedado en relieve. Sin el relieve, la imagen tal cual.
   - **Avisos:** los trazos finos (rojo), los blancos finos (azul) y los trozos sueltos (naranja) se ven ahora también en Matriz. Sustituye a la casilla «Señalar detalles finos».
   - Al elegir la herramienta de cortar, los cortes vuelven a mostrarse. Ocultar capas solo cambia lo que se ve: no afecta a los archivos, ni se guarda en el proyecto, ni cuenta para deshacer.
   - En ventanas bajas empieza plegado. En tableta vertical va al lado de los ajustes. En móvil es un icono junto a las pestañas y, abierto, ocupa su sitio hasta que se elige una pestaña o una herramienta.
4. **Remate (hecho y publicado):**
   - **Móvil:** más sitio para los ajustes, y cabe desde 320 px de ancho, en vertical y tumbado. Sin los botones + y − de abajo: se acerca pellizcando, con la herramienta Zoom o desde el menú Ver.
   - **Táctil:** botones más grandes, ayudas que hablan de dedos y no de ratón, y menús sin atajos de teclado. Se respetan la muesca y los bordes redondeados.
   - **Idiomas:** repaso de los textos nuevos. En euskera, los avisos se llaman «oharrak» en todas partes.
   - **README:** captura nueva, manejo y tabla de atajos.

- El cálculo de la matriz, los archivos descargados y los proyectos guardados no cambian.
- **Comprobado en la fase 1:** 83 pruebas automáticas, compilación, los cinco idiomas sin textos cortados en ordenador y móvil simulados, menús con el teclado, y exportación y guardado con los archivos interceptados. En ordenador, a partir de 1280 × 720, el panel se ve entero sin desplazarse.
- **Comprobado en la fase 2:** 94 pruebas automáticas (11 nuevas), ratón y teclado en Chromium, 60 imágenes por segundo con el dibujo denso, y los cinco idiomas sin textos cortados. El pellizco solo se ha probado simulado.
- **Comprobado en la fase 3:** 100 pruebas automáticas (6 nuevas), el original alineado con el relieve también girado, recortado y sin espejo, 60 imágenes por segundo con todas las capas y el dibujo denso, y los cinco idiomas en cuatro tamaños de pantalla.
- **Comprobado en la fase 4:** 100 pruebas automáticas y los cinco idiomas en 320 × 568, 390 × 664, 740 × 340, 768 × 1024 y 1024 × 768, con menús, ajustes, exportación y avisos. Los gestos con uno y dos dedos solo se han probado simulados.
- **Pendiente de probar:** Safari, Firefox, y móvil y tableta reales. Los textos nuevos tampoco los han revisado hablantes nativos.
