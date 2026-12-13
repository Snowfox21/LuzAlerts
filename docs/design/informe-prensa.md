# Informe para prensa

Fuente de verdad para la página «Informe y datos abiertos»: los números de LuzAlerts al día y
datos para descargar, para prensa e investigadores. Diseño en el canvas de Claude Design,
página «App · Informe para prensa»; aprobado por el dueño el 13/12/2026. Capturas en
[`informe-prensa/`](informe-prensa/).

La página vive en la web, no adentro de la app: `https://luzalerts.lat/informe`
(`web/informe.html`). No pide cuenta. Mismo encabezado y pie que «Novedades», con fondo claro
como el resto del sitio (el boceto era oscuro).

## Arriba: los números de ahora

![](informe-prensa/01-arriba.png)

- Título «Cortes de luz en Paraguay, ahora» y «Actualizado {día, fecha, hora} · se renueva
  cada 10 min». La hora es la de Paraguay.
- Cuatro números (`GET /informe/resumen.json`, `backend/app/press.py`):
  - **cortes de ANDE activos**: cortes oficiales que están pasando ahora (mismo intervalo que
    distritos.md: de `scheduled_start` o `created_at` a `resolved_at`, `scheduled_end` o ahora).
  - **avisos de vecinos «sin luz» en 24 h**: creados en las últimas 24 h.
  - **% del tiempo con luz en 24 h, promedio de los distritos**: promedio simple del
    `pct_powered` de todos los distritos (los de «pocos datos» cuentan como 100 %).
  - **horas desde que empezó el temporal**: desde la nota más vieja de las zonas de medios que
    siguen en el mapa (como contador-temporal.md). Sin temporal: «No hay temporal en curso».
- Gráfico de barras: avisos de «sin luz» por hora, 48 h. La última barra (más oscura) es la hora
  en curso. Debajo, la hora de la primera barra, la del medio y «ahora».
- Tabla por departamento, 24 h: con luz (%), cortes, avisos (sin luz y hay luz). Primero los que
  estuvieron más tiempo sin luz. Colores: ≥ 95 % verde, ≥ 85 % ámbar, menos rojo; «pocos datos»
  en gris, igual que en la app.

## Abajo: descargar y citar

![](informe-prensa/02-datos.png)

Tres archivos, armados con lo de ahora (se reusan 2 min) y con `Access-Control-Allow-Origin: *`:

| Archivo | Ruta | Columnas |
|---|---|---|
| Cortes y avisos de las últimas 24 h | `/informe/eventos.csv` | tipo (`corte_ande`, `sin_luz`, `hay_luz`), estado, inicio_utc, fin_utc, latitud, longitud, distrito, departamento, barrio |
| Distritos | `/informe/distritos.csv` | id, distrito, departamento, con_luz_1h, con_luz_6h, con_luz_24h, cortes_24h, minutos_sin_luz_24h, avisos_24h, pocos_datos |
| Mapa de distritos | `/informe/distritos.geojson` | los bordes simplificados con las mismas columnas que distritos.csv |

- CSV en UTF-8 con BOM (Excel abre bien los acentos); `si`/`no` para los valores lógicos.
- Un texto que empieza con `=`, `+`, `-`, `@` o un tabulador sale con un apóstrofo adelante, para que Excel no lo tome como fórmula (el barrio lo escribe cualquiera).
- **Sin datos personales.** De los avisos de vecinos salen solo el tipo, las horas, el barrio y
  el distrito. Nunca el autor, la calle, el número de casa ni el comentario. Las coordenadas van
  en una grilla de 0,005° (unos 500 m), también las de los cortes de ANDE.
- «Cómo citarnos»: «Fuente: LuzAlerts (luzalerts.lat), con datos de ANDE y avisos de vecinos,
  {fecha y hora}.» con botón «Copiar». Debajo, que se pueden usar con esa línea, y el crédito de
  los bordes: © colaboradores de OpenStreetMap (ODbL) e INE.
- «Qué mide cada número»: las reglas de arriba en palabras simples.

## Cómo se llega

![](informe-prensa/03-ajustes.png)

- App: Ajustes → Información → «Informe y datos abiertos» / «Para prensa e investigadores»
  (`settings.openData`), abre la página en el navegador.
- Sitio: pie de la landing, Novedades, Privacidad y Términos («Informe y datos»).
- Páginas para compartir `/r/` y `/o/`: enlace «Informe y datos» en el pie.

## Servidor

- `backend/app/routers/press.py`, prefijo `/informe`. Caddy manda `/informe/*` al backend;
  `/informe` (sin barra) es la página estática.
- Límite: 120 pedidos por minuto para el resumen, 30 para los archivos, por IP.

## Lo que quedó afuera del diseño

- «Insertar el gráfico en tu sitio» (código para incrustar): más adelante.
- Elegir otro período que no sea 24 h y bajar la historia por hora (`district_hourly_stats`).
