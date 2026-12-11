# Hojas y gestos

Fuente de verdad para cerrar la tarjeta del marcador y las hojas inferiores del mapa.
Diseño en el canvas de Claude Design, página «App · Hojas y gestos». Capturas en
[`hojas-y-gestos/`](hojas-y-gestos/).

## Barra de arriba (28 px)

La tarjeta del marcador elegido y las hojas que suben desde abajo (por ejemplo «¿Qué pasa?»,
del botón «Sin luz») llevan arriba una barra propia de 28 px de alto:

- **Manija** al centro: 36 × 4 px, radio 2, color `#475569`.
- **Cerrar** a la derecha, en la misma barra: X de 18 px en `--text-muted`, dentro de un botón
  de 32 × 32 px sin fondo (`accessibilityLabel` «Cerrar»), a 8 px del borde derecho.

El contenido debajo de la barra no cambia: en la tarjeta, el chip de estado y la hora
(«REPORTADO» · «Hace 8 h») siguen en la misma fila.

## Cerrar

- Tocar la X cierra la tarjeta o la hoja.
- Arrastrar la barra hacia abajo mueve la tarjeta o la hoja con el dedo. Al soltar, si bajó
  más de un tercio de su alto (o se soltó con velocidad hacia abajo), se cierra; si no, vuelve
  a su lugar.
- Mientras se arrastra la tarjeta, los botones «Hay luz» y «Sin luz» y el de ubicación quedan
  donde estaban.
- En una hoja, el fondo oscuro se mantiene como siempre mientras se arrastra.

## Capturas

| Estado | Captura |
|---|---|
| Tarjeta con cruz | [01](hojas-y-gestos/01-tarjeta-con-cruz.png) |
| Tarjeta arrastrando (≈ un tercio abajo) | [02](hojas-y-gestos/02-tarjeta-arrastrando.png) |
| Hoja «¿Qué pasa?» arrastrando | [03](hojas-y-gestos/03-hoja-arrastrando.png) |

## Criterios de aceptación

- [ ] La tarjeta del marcador y las hojas inferiores muestran la barra de 28 px con la manija y la X.
- [ ] La X cierra; su área táctil es de 32 × 32 px y lee «Cerrar» con el lector de pantalla.
- [ ] Arrastrar más de un tercio hacia abajo cierra; menos, vuelve a su lugar.
- [ ] Los botones flotantes no se mueven mientras se arrastra la tarjeta.
