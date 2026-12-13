# Distritos: la luz en tu distrito, capa de distritos y ranking

Fuente de verdad para la estadística de luz por distrito: la tarjeta de arriba del
mapa, la capa de distritos y departamentos, la tarjeta del distrito tocado, la pantalla
de estadísticas y el ranking. Diseño en el canvas de Claude Design, página
«App · Distritos»; el dueño eligió la opción A (deslizar entre lugares) el 13/12/2026.
Capturas en [`distritos/`](distritos/).

Motivo: mostrar no solo dónde no hay luz, también dónde la hay, y poder comparar zonas.
Decisiones del dueño (13/12/2026):

- La estadística se guarda **siempre**; en la app se muestran solo las últimas
  **1, 3, 6, 12 y 24 horas**.
- El mapa queda como está: la tarjeta de arriba pasa a mostrar **tu distrito**.
- Si seguís lugares en otros distritos, la tarjeta **se desliza** entre ellos (opción A).

## 1. Datos

### Bordes

- **Fuente: OpenStreetMap**, `boundary=administrative` en Paraguay:
  `admin_level=4` (17 departamentos + Asunción) y `admin_level=8` (distritos).
  Licencia ODbL: la app muestra «© colaboradores de OpenStreetMap» (ver 3.3 y 4) y el
  archivo de bordes que sirve la API queda bajo ODbL.
- Antes de cargar se revisa la cobertura: Paraguay tiene **263 distritos** (2026). Si en
  OSM falta alguno o hay huecos grandes, se completa con los bordes oficiales del
  INE/DGEEC (geoBoundaries `PRY` ADM2, CC BY 4.0, datos de 2012, 247 distritos) y se
  anota en el script qué distrito salió de dónde.
- La carga la hace `python -m app.districts_import` en el servidor (no se versiona
  un archivo de bordes): baja OSM por Overpass, arma los polígonos en PostGIS
  (`ST_BuildArea`, `ST_MakeValid`), completa los distritos que falten con
  geoBoundaries y guarda dos versiones: completa (para ubicar puntos) y simplificada
  (~50 m de tolerancia, para dibujar). `source` dice de dónde salió cada distrito.
  Volver a correrla actualiza por nombre: los `id` y el historial se conservan.
  Si al volver a correrla geoBoundaries no responde y ya hay distritos de esa fuente,
  se corta sin tocar nada (borrarlos se llevaría su historia).
  También acepta archivos: `python -m app.districts_import file DEP.geojson DIST.geojson`.

### Tablas nuevas (migración `0016_distritos`)

- `departments`: `id`, `name`, `osm_id`, `geom` (MultiPolygon 4326), `geom_simple`.
- `districts`: `id`, `department_id`, `name`, `osm_id` (o código DGEEC), `source`
  (`osm` / `dgeec`), `geom`, `geom_simple`, índice GiST en `geom`.
- Los cortes y reportes **no** guardan `district_id`: el distrito se calcula al
  consultar con `ST_Contains(districts.geom, punto)` (índice GiST). Así, si se
  vuelven a cargar los bordes, no hay que recalcular nada. Un punto fuera de todo
  polígono no cuenta.
- `district_hourly_stats` — **el historial que no se borra**:
  `district_id`, `hour` (inicio de la hora, UTC), `outage_minutes`,
  `outages_started`, `reports_hay_luz`, `reports_sin_luz`. Clave
  `(district_id, hour)`. Un trabajo del scraper corre a los 5 minutos de cada hora y
  reescribe las últimas 6 horas (un corte puede cerrarse tarde); si estuvo parado,
  rellena desde la última hora escrita, y la primera vez, los 30 días que hay. `cleanup_old_data` **no** la
  toca; los cortes y reportes sueltos se siguen borrando a los 30 días como hoy.

### Cómo se cuenta

Ventana = las últimas *N* horas hasta ahora, *N* ∈ {1, 3, 6, 12, 24}.

- **Corte en el distrito:** un corte de la ANDE con punto dentro del distrito. Su
  intervalo sin luz va de `created_at` (o `scheduled_start`, si es programado y ya
  empezó) hasta `resolved_at`, o hasta ahora si sigue activo. Un programado que todavía
  no empezó no cuenta como tiempo sin luz.
- **% del tiempo con luz:** `100 × (1 − unión de los intervalos de cortes del distrito
  dentro de la ventana / largo de la ventana)`. La unión evita contar dos veces dos
  cortes al mismo tiempo. Se redondea a entero; si queda entre 99 y 100 sin ser 100,
  un decimal (`99,6 %`).
- **Cortes:** cortes cuyo intervalo toca la ventana.
- **Dura un corte:** promedio de `resolved_at − inicio` de los cortes ya resueltos que
  tocan la ventana; sin ninguno resuelto, `—`.
- **Vecinos con · sin luz:** reportes `hay_luz` y `sin_luz` creados en la ventana
  (abiertos o ya cerrados).
- **Ahora:** cortes activos, programados, reportes abiertos y averías dentro del
  polígono del distrito.
- **Barrios con más cortes:** `outages.barrio` de los cortes de la ventana, los 3 más
  repetidos; si la ANDE no manda barrio, no se muestra la sección.

Límite honesto: la ANDE publica cortes como puntos, no como zonas, así que el número es
«parte del tiempo **sin cortes en el distrito**», no «qué parte del distrito tiene luz».
El scraper lee la ANDE cada `POLL_INTERVAL_MINUTES` (hoy 60): un corte puede empezar o
terminar hasta una lectura antes de que lo veamos, y eso pesa más en la ventana de 1 h.

### Escala de color

| % con luz | Relleno | Texto |
|---|---|---|
| 99 % o más | `#22C55E` al 50 % | `--green-light` `#4ADE80` |
| 95–99 % | `#22C55E` al 22 % | `#4ADE80` |
| 85–95 % | `#FBBF24` al 34 % | `--amber` |
| menos de 85 % | `#EF4444` al 55 % | `--red-light` `#F87171` |

El verde es el mismo del botón «Hay luz». El número va siempre escrito al lado del
color, así no depende solo del color.

## 2. API (backend)

- `GET /districts/at?lat&lon` → `{id, name, department}` o 404 fuera de todo distrito.
- `GET /districts/{id}/stats?hours=24` → `{pct_powered, outages, outage_minutes,
  avg_outage_minutes, reports_hay_luz, reports_sin_luz, now: {active, planned, reports,
  hazards}, buckets: [{start, outage_minutes}], top_barrios: [{name, outages, outage_minutes}]}`.
  `buckets`: 12 de 5 min (1 h), 12 de 15 min (3 h), 12 de 30 min (6 h), 12 de 1 h
  (12 h), 24 de 1 h (24 h).
- `GET /districts/stats?hours=24&level=district|department` → todos con
  `{id, name, department, pct_powered, outages}` (para pintar el mapa y el ranking).
  Caché en memoria de 5 minutos por `(hours, level)`.
- `GET /districts/geo?level=district|department` → GeoJSON simplificado con `id` y
  `name`, `ETag`; la app lo guarda y solo lo vuelve a bajar si cambió.
- `hours` fuera de {1, 3, 6, 12, 24} → 422.

## 3. App

### 3.1 Tarjeta de arriba: tu distrito

![Tu distrito](distritos/01-tu-distrito.png)
![Deslizás a otro lugar](distritos/02-deslizar-lugar.png)

Reemplaza el contenido de «Cerca tuyo» ([`filtro-y-resumen-mapa.md`](filtro-y-resumen-mapa.md), 2);
mismo lugar, mismo estilo (fondo `rgba(15,23,42,0.92)`, borde `--border`, radio 14,
padding 10/12, separación 8).

- **Punto:** el mismo que hoy (GPS si estás en Paraguay, si no «Mi zona»). Con él se
  pide `/districts/at`; el distrito se vuelve a pedir solo si el punto cambia de
  distrito (con la ubicación en vivo, al moverte más de 500 m como hoy).
- **Encabezado:** pin ámbar + etiqueta del lugar (`MI ZONA` / `ESTÁS EN` si es el GPS /
  el nombre que le diste al lugar seguido, 11 px 600 `--text-muted` en mayúsculas) +
  `Distrito, Departamento` (13 px 700) + flecha.
- **Ahora:** las mismas píldoras de hoy (activos, programados, reportes, averías), pero
  contadas **dentro del distrito** en vez de a 2 km. Sin nada: `Sin cortes ni reportes
  ahora` en verde.
- Línea divisoria 1 px `--border`.
- **Período:** chips `1 h · 3 h · 6 h · 12 h · 24 h` (26 px de alto, 12 px; elegido en
  ámbar). Por defecto **24 h**. La elección se guarda en el teléfono
  (`@luzalerts_district_hours`) y vale también para la capa, la tarjeta del distrito,
  las estadísticas y el ranking.
- **Tres cifras** separadas por líneas de 1 px:
  `91 %` (22 px 700, color de la escala) / `con luz en 24 h`;
  `3` / `cortes` (`corte` en singular);
  `9 · 4` (verde · rojo) / `vecinos con · sin luz`.
- **Lugares seguidos (opción A):** las páginas son, en orden, el punto de arriba, y
  después cada lugar seguido prendido (hasta 2). Se pasa de una a otra deslizando la
  tarjeta en horizontal. Abajo, puntos de 6 px (el actual, 16 × 6 px ámbar). Con una
  sola página no hay puntos ni deslizamiento. Dos lugares en el mismo distrito son
  **una sola página**, con las etiquetas juntas (`MI ZONA · TRABAJO`). Al volver al
  mapa la tarjeta vuelve a la primera página.
- **Al tocarla:** abre las estadísticas del distrito de esa página (3.4).
- **Sin distrito** (punto fuera de todo polígono, o la API falla): la tarjeta queda
  como hoy, con «Cerca tuyo» a 2 km y sin período ni cifras.
- Con «Hay luz» y «Sin luz» abajo a la derecha, como hoy; la tarjeta no los tapa.

### 3.2 Capa de distritos

![Capa de distritos](distritos/03-capa-distritos.png)
![Departamentos](distritos/04-departamentos.png)

- Botón redondo de 48 px **arriba de «Centrar en mí»**, ícono de capas. Apagado: ícono
  `--text`; prendido: ícono ámbar y borde `rgba(251,191,36,0.55)`. Se guarda
  (`@luzalerts_district_layer`), **apagada por defecto**.
- Prendida, el mapa pinta cada zona con la escala de color del período elegido y
  muestra en la leyenda a qué `%` corresponde cada color; nombre y `%` de cada zona
  salen al tocarla (3.3). Los rótulos sobre el mapa quedan para otra versión. Con zoom lejano
  (menos de 9) se ven **departamentos**; más cerca, **distritos**. En Android se
  dibujan solo los polígonos que entran en la pantalla.
- Los marcadores de cortes, reportes y averías siguen arriba de la capa.
- La leyenda de abajo a la izquierda cambia por la de la escala: título
  `Con luz en 24 h` y las cuatro filas de 1.
- La tarjeta de arriba sigue igual.

### 3.3 Tocaste un distrito

![Distrito tocado](distritos/05-distrito-tocado.png)

Con la capa prendida, tocar un distrito (fuera de un marcador) lo marca con borde
blanco de 2,5 px y abre la hoja de abajo, con barra, manija y X como en
[`hojas-y-gestos.md`](hojas-y-gestos.md):

- `Distrito` (19 px 700) + `Departamento` (14 px `--text-mid`) y, si es uno de tus
  lugares, su etiqueta en ámbar (`Mamá`).
- Píldoras de «ahora», chips de período y las tres cifras, como en la tarjeta de arriba.
- Botón ámbar `Ver estadísticas` (44 px) → 3.4, y debajo el enlace `Ver ranking` → 3.5.

### 3.4 Estadísticas del distrito

![Estadísticas](distritos/06-estadisticas.png)

Pantalla nueva `/district/[id]`, título = nombre del distrito, volver y compartir
(comparte el texto «Luque: 91 % del tiempo con luz en las últimas 24 h · LuzAlerts» y
el enlace de la app).

- Bloque «Ahora»: píldoras y, a la derecha, etiqueta del lugar y departamento.
- Chips de período (30 px).
- Cuatro cifras en 2 × 2: `% del tiempo con luz` (con «h y min con cortes» abajo),
  `cortes de ANDE` (con cuántos siguen activos), `dura un corte` (promedio), `vecinos
  con · sin luz`.
- Barras «Minutos con algún corte» por tramo (`buckets`): verde atenuado sin cortes,
  ámbar hasta la mitad del tramo, rojo más. Debajo, `hace 24 h` … `ahora`.
- «Barrios con más cortes» (hasta 3).
- Nota al pie (11,5 px `--text-muted`): de dónde salen los datos, cómo se cuenta un
  corte y «Bordes © colaboradores de OpenStreetMap».

### 3.5 Ranking

![Ranking](distritos/07-ranking.png)

Se abre desde la hoja del distrito y desde las estadísticas (`Ver ranking`).

- Chips `Con más luz` / `Con más cortes`, `Todo el país ▾` (filtro por departamento) y
  los chips de período.
- Línea `Parte del tiempo con luz en 24 h · 263 distritos`.
- Filas: posición, nombre, departamento, barra del % (color de la escala) y `%`.
  Empates: mismo número, orden alfabético.
- Tus lugares van con borde ámbar y su etiqueta. Si no entran en los primeros 5, se
  muestran los 5 primeros, `···`, y tus lugares en su posición.
- Tocar una fila abre sus estadísticas.

## 4. Textos

Nuevos en `mobile/src/i18n/{es,en,pt-BR}.json`, sección `districts`, con voseo en
español: períodos, `con luz en {h}`, `corte/cortes`, `vecinos con · sin luz`,
`Ver estadísticas`, `Ver ranking`, `Con más luz`, `Con más cortes`, `Todo el país`,
leyenda, nota al pie y atribución de OSM.

## Capturas

| Estado | Captura |
|---|---|
| Tu distrito arriba (24 h) | [01](distritos/01-tu-distrito.png) |
| Deslizaste a otro lugar | [02](distritos/02-deslizar-lugar.png) |
| Capa de distritos prendida | [03](distritos/03-capa-distritos.png) |
| De lejos: departamentos | [04](distritos/04-departamentos.png) |
| Tocaste un distrito | [05](distritos/05-distrito-tocado.png) |
| Estadísticas del distrito | [06](distritos/06-estadisticas.png) |
| Ranking | [07](distritos/07-ranking.png) |

Los bordes de las capturas son de la DGEEC 2019 y los números, de ejemplo.

## Criterios de aceptación

- [ ] Con GPS o «Mi zona», la tarjeta de arriba muestra el distrito, las píldoras de
      ahora dentro del distrito y las tres cifras de 24 h.
- [ ] Cambiar el período cambia las cifras, la capa, la hoja, las estadísticas y el
      ranking, y se mantiene al cerrar la app.
- [ ] Con lugares seguidos en otros distritos se desliza entre páginas; dos lugares del
      mismo distrito son una página.
- [ ] Sin distrito o sin API, la tarjeta se ve como hoy.
- [ ] La capa está apagada al instalar; prendida pinta departamentos de lejos y
      distritos de cerca, con su leyenda.
- [ ] `district_hourly_stats` se llena cada hora y no se borra con la limpieza de 30 días.
- [ ] El % de un distrito con dos cortes al mismo tiempo no cuenta dos veces el mismo rato.
- [ ] Se ve «© colaboradores de OpenStreetMap».
