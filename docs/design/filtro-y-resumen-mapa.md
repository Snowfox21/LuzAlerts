# Mapa: filtro de resueltos y resumen «Cerca tuyo»

Fuente de verdad para el filtro de cortes resueltos (mapa y lista) y el resumen
«Cerca tuyo» arriba del mapa. Diseño en el canvas de Claude Design, página
«LuzAlerts Screens», secciones «Mapa (Home tab)» y «Lista de cortes»; aprobado por el
dueño el 10/12/2026. Capturas en [`filtro-y-resumen-mapa/`](filtro-y-resumen-mapa/).

Motivo: después de un temporal los cortes resueltos (visibles 7 días) llenan el mapa
de puntos verdes y tapan lo que todavía está sin luz.

## 1. Filtro de resueltos

Una sola preferencia, **«mostrar resueltos»**, guardada en el teléfono
(`@luzalerts_show_resolved`), **apagada por defecto**. La usan el mapa y la lista; un
cambio en una pantalla se ve enseguida en la otra.

### Mapa: la leyenda es el filtro

![Resueltos ocultos](filtro-y-resumen-mapa/01-mapa-resueltos-ocultos.png)
![Resueltos visibles](filtro-y-resumen-mapa/02-mapa-resueltos-visibles.png)

- La leyenda sigue donde estaba (abajo a la izquierda, fondo `rgba(13,22,38,0.85)`,
  radio 10), en este orden: Activo, Programado, **Resuelto**, Vecinal (y Avería, cuando
  exista: ver [`averia.md`](averia.md)).
- Cada fila lleva **el mismo marcador del mapa en chico** (cuadrado de 13 px, radio 3,
  con el triángulo de 8 px en `--ink`), en el color del estado. La avería usa su
  propio marcador (cuadrado naranja `#FB923C` con rayo).
- «Resuelto» es tocable (rol `switch`), con borde 1 px y radio 6:
  - **Apagado** (por defecto): marcador verde al 40 % de opacidad, texto
    `--text-muted`, ícono ojo tachado 12 px, borde `#475569`. Los marcadores resueltos no
    se dibujan.
  - **Prendido**: marcador verde opaco, texto `--text-mid`, ícono ojo verde, borde
    `rgba(74,222,128,0.45)`. Se ven todos los resueltos.
- Si se apaga con un resuelto abierto en la tarjeta de abajo, la tarjeta se cierra.

### Lista: «Todos» sin resueltos

![Lista](filtro-y-resumen-mapa/05-lista-sin-resueltos.png)

- Con la preferencia apagada, «Todos» no muestra los resueltos. El chip «Resueltos»
  sigue mostrando solo los resueltos, como antes.
- Al final de «Todos», una línea centrada de 12 px con ícono de check verde:
  - apagado: `{n} cortes resueltos ocultos · Ver resueltos` (`1 corte resuelto oculto`
    en singular); solo si hay alguno;
  - prendido: `Mostrando resueltos · Ocultar resueltos`.
  - La acción (ámbar, 600) cambia la preferencia, también para el mapa.

### Lista = mapa

- La lista muestra exactamente los cortes que tienen marcador en el mapa. Pedido del
  dueño, 13/12/2026: antes la lista tenía unas 50 filas y el mapa 2–3 marcadores.
- Fuera de los dos: los cortes sin coordenadas y los que caen fuera de Paraguay
  (geocodificación errada).
- Las notas de medios (`source = twitter`, ver `averia-fuente-externa.md`) que caen en el
  mismo punto (por ejemplo, el centro de Asunción) son un solo marcador y una sola fila:
  queda la más nueva de ese punto y ese estado. Los cortes de la ANDE y los reportes de
  vecinos no se juntan.
- Lo de los medios sigue en el mapa y sigue alimentando el modo temporal
  (`modo-temporal.md`): el scraper no cambia. Código: `mobile/src/map/mapOutages.ts`.
- La lista sale apenas llegan cortes y reportes; `/status` (la línea de estado de la
  fuente) se carga aparte y no frena el spinner. El mapa pide sus cuatro listas en
  paralelo.

## 2. Resumen «Cerca tuyo»

![Con cortes](filtro-y-resumen-mapa/01-mapa-resueltos-ocultos.png)
![Sin cortes](filtro-y-resumen-mapa/03-mapa-barrio-sin-cortes.png)

Tarjeta arriba del mapa, debajo de la barra con el logo, ancho completo con 12 px a
los lados (en horizontal, 360 px a la izquierda).

- **Qué cuenta:** lo abierto a **menos de 2 km** del punto (`NEARBY_RADIUS_M`):
  - cortes de la ANDE **activos**;
  - cortes de la ANDE **programados**;
  - **reportes de vecinos** abiertos;
  - **averías** publicadas (cuando exista la función; la píldora naranja `1 avería` solo
    aparece si hay alguna).
  Los resueltos no cuentan, estén visibles o no.
- **Por qué por radio:** la ANDE no siempre manda el barrio, o lo escribe distinto que
  el geocodificador; contar por nombre daría números falsos.
- **De dónde salen los números:** de pedidos al backend con el mismo radio
  (`/outages/?lat&lon&radius_m=2000`, `/reports/?latitude&longitude&radius_m=2000`), no de
  las listas del mapa, que traen solo las 200 filas más nuevas de todo el país. Se
  recuentan con cada actualización del mapa.
- **Punto sin GPS:** si el punto es «Mi zona», al volver al mapa se relee, así un cambio en
  Ajustes se ve enseguida.
- **Punto:** el GPS si el teléfono está en Paraguay; si no, «Mi zona» de Ajustes. Sin
  ninguno de los dos, la tarjeta no aparece. «Centrar en mí» actualiza el punto.
  Con la ubicación en vivo ([`ubicacion-en-vivo.md`](ubicacion-en-vivo.md)), el punto del
  GPS se actualiza solo cuando te moviste más de 500 m desde el último punto contado.
- **Etiqueta:** `CERCA TUYO` (11 px, 600, `--text-muted`) + barrio y ciudad del
  geocodificador (`Villa Morra, Asunción`; fuera de Asunción muchas veces solo la
  ciudad, `Luque`). Si el geocodificador falla, queda solo `CERCA TUYO`.
- **Contenido:**
  - con algo: tres píldoras (26 px de alto, 12 px 700) `1 activo` rojo, `2 programados`
    ámbar, `1 reporte` violeta, con singular y plural;
  - sin nada: `Sin cortes ni reportes ahora` en verde con ícono de rayo.
- **Al tocarla:** abre la lista. (El chip «Cerca tuyo» de la lista todavía está
  deshabilitado; cuando funcione, la tarjeta abrirá la lista con ese chip.)
- Estilo: fondo `rgba(15,23,42,0.92)`, borde 1 px `--border`, radio 14, padding
  10/12, separación 8.

## Capturas

| Estado | Captura |
|---|---|
| Mapa, resueltos ocultos (por defecto) | [01](filtro-y-resumen-mapa/01-mapa-resueltos-ocultos.png) |
| Mapa, «Resuelto» prendido | [02](filtro-y-resumen-mapa/02-mapa-resueltos-visibles.png) |
| Sin cortes ni reportes cerca | [03](filtro-y-resumen-mapa/03-mapa-barrio-sin-cortes.png) |
| Marcador elegido con tarjeta | [04](filtro-y-resumen-mapa/04-mapa-con-detalle.png) |
| Lista, «Todos» sin resueltos | [05](filtro-y-resumen-mapa/05-lista-sin-resueltos.png) |

En las capturas del canvas la leyenda queda tapada por la tarjeta del marcador (04);
en la app la tarjeta también la tapa.

## Criterios de aceptación

- [ ] Con la app recién instalada, el mapa no muestra resueltos y «Todos» tampoco.
- [ ] Tocar «Resuelto» en la leyenda muestra u oculta los resueltos en el mapa y en «Todos».
- [ ] La preferencia sobrevive a cerrar la app.
- [ ] El resumen cuenta solo lo abierto a menos de 2 km y se actualiza con los datos.
- [ ] Sin GPS ni «Mi zona» no hay resumen; fuera de Paraguay usa «Mi zona».
