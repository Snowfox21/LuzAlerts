# Landing — pantallas de la app

Fuente de verdad para las pantallas de la app que muestra `web/index.html`. Diseño en el
canvas de Claude Design (página `index`). Capturas en [`landing-capturas/`](landing-capturas/).

Las pantallas no son fotos: se dibujan con los mismos componentes del canvas
(`web/luzscreens*.jsx`) y `scripts/render-landing-screens.cjs` las deja como HTML estático
entre los marcadores `<!-- preview:… -->`. Después de cambiar un `.jsx`, correr el script.

## Qué se muestra

| Lugar | Pantalla (componente) | Texto debajo |
|---|---|---|
| Hero | Mapa en modo temporal: zona afectada, zonas verdes, «Hay luz» y «Sin luz» (`TemporalMap`) | — |
| Carrusel 1 | Mapa con la tarjeta de un corte (`ScreenMap showSheet`) | Mapa en tiempo real |
| Carrusel 2 | Avería con foto en el mapa (`AveriaOnMap`) | Averías con foto |
| Carrusel 3 | Tarjeta «Acá hay luz» de un vecino (`TemporalPointCard`) | Dónde hay luz |
| Carrusel 4 | Zona afectada según medios (`ExtZoneSheet`) | Zonas afectadas por el temporal |

- La foto de la avería es `web/assets/averia-cable-1.jpg` (ilustración, 480 px). El script fija
  `Math.random` para que siempre salga la misma y el HTML no cambie entre corridas.

## Capturas

| Estado | Captura |
|---|---|
| Hero, escritorio (1280 px) | [01](landing-capturas/01-hero-escritorio.png) |
| Carrusel, escritorio | [02](landing-capturas/02-capturas-escritorio.png) |
| Hero, celular (375 px) | [03](landing-capturas/03-hero-celular.png) |

## Criterios de aceptación

- [ ] El hero muestra el mapa en modo temporal; el carrusel, las cuatro pantallas en este orden.
- [ ] La foto de la avería carga desde `/assets/averia-cable-1.jpg`.
- [ ] A 375 px no hay scroll horizontal.
