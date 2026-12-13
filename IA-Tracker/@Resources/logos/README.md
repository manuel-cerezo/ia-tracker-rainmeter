# Logos

El widget espera tres PNG cuadrados en esta carpeta:

- `claude.png`
- `codex.png`
- `opencode.png`

No se incluyen porque son marcas de sus dueños. Descarga el SVG oficial de cada
uno desde su kit de prensa o su repositorio y rasterízalo.

Rainmeter no dibuja SVG en un meter `Image`, así que hay que convertirlos a PNG.
Se muestran a 22 × 22 px; rasterizarlos a 96 × 96 y dejar que Rainmeter los
reduzca da bordes más limpios que exportarlos directamente a 22 px:

```sh
# ImageMagick 7
magick -background none -density 768 claude.svg -resize 96x96 -gravity center -extent 96x96 claude.png

# o Inkscape 1.x
inkscape claude.svg --export-type=png --export-width=96 --export-height=96 --export-filename=claude.png
```

Sin estos ficheros el widget funciona igual; solo falta el icono junto al nombre.
