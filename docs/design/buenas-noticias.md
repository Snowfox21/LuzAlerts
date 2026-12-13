# Buenas noticias

Fuente de verdad para «Buenas noticias»: dónde volvió la luz, para que la app no muestre solo
lo malo. Diseño en el canvas de Claude Design, página «App · Buenas noticias»; aprobado por el
dueño el 13/12/2026. Capturas en [`buenas-noticias/`](buenas-noticias/).

## Franja verde en la Lista

![](buenas-noticias/01-franja-lista.png)

- Arriba de la Lista, entre los filtros y las tarjetas (`mobile/app/(tabs)/list.tsx`).
- Texto: «Volvió la luz en {N} lugares» y debajo «En la última hora». N cuenta lugares
  distintos de `GET /good-news?hours=1` (`placesCount`).
- Sale solo si N > 0. Si no hay nada bueno o el pedido falla, no ocupa lugar.
- Se pide junto con la lista (al abrir, cada 5 min y al volver a la app) sin frenarla.
- Tocarla abre la pantalla «Buenas noticias».

## Pantalla «Buenas noticias»

![](buenas-noticias/02-pantalla.png)

- Ruta `/buenas` (`mobile/app/buenas.tsx`). Dos pestañas: «Última hora» (hours=1) y «Hoy»
  (hours=24).
- Arriba, un resumen: «Volvió la luz en {N} lugares en la última hora / hoy».
- Filas, lo más nuevo arriba, hasta 50:
  - **restored** (rayo): «Volvió la luz en {barrio}» · «ANDE cerró el corte, duró {tiempo}».
    Es un corte de ANDE con `resolved_at` dentro del período. La duración va del inicio
    programado (o la creación) al fin programado (o el cierre); sin datos, solo «ANDE cerró el
    corte».
  - **hay_luz** (personas): «{N} vecinos dicen que hay luz en {barrio}» · «Avisos «Hay luz» de
    los vecinos». Agrupa los avisos «Hay luz» del período por barrio (o ciudad).
  - **power_zone** (sol): «Hay luz en {lugar}» · «Zona marcada con luz después del temporal».
    Son las zonas «power» publicadas y no ocultas del temporal.
- La hora va a la derecha («Hace 12 min»). Tocar una fila con coordenadas abre el mapa centrado
  ahí (`focusLat`/`focusLon`, igual que «Ver en el mapa» de un reporte).
- Vacío: «Todavía no hay buenas noticias en la última hora / hoy» y una línea que explica de
  dónde salen. Error: mensaje y «Reintentar».
- Al pie, de dónde sale todo.

## Bloque «Lo bueno» en un distrito

![](buenas-noticias/03-distrito.png)

- En la pantalla del distrito (`mobile/app/district/[id].tsx`), entre el gráfico y «Barrios con
  más cortes». Título «Lo bueno en {distrito}», con una línea por cosa buena:
  - «Volvió la luz en {barrios}.»: hasta 3 barrios cuyos cortes terminaron en el período
    (`good.restored_barrios`, lo más nuevo primero).
  - «Mejoró {N} puntos frente al período anterior.»: si el % con luz subió 1 punto o más
    frente a la ventana anterior del mismo largo (`good.pct_change`).
  - «{N} vecinos avisaron que hay luz.»: los avisos «Hay luz» del período.
- Si no hay ninguna, el bloque no aparece. Un servidor viejo sin `good` solo muestra la línea
  de vecinos.

## Servidor

- `GET /good-news?hours=1|24` (`backend/app/good_news.py`, `backend/app/routers/good_news.py`):
  `{"hours", "items": [{kind, place, city, count, minutes, at, latitude, longitude}]}`. Otro
  valor de `hours` da 422. Sin datos personales: barrio, ciudad, conteo y la coordenada que ya
  muestra el mapa.
- `GET /districts/{id}/stats` suma `good: {restored_barrios, pct_change}`.
- Caddy: `handle /good-news*` hacia el backend (hay que recrear caddy al desplegar).

## Textos

Claves `good.*` en `mobile/src/i18n/{es,en,pt-BR}.json`.

## Lo que quedó afuera del diseño

- La pestaña «Desde el temporal» y el botón de compartir: quedan para después.
- Las filas «el que más mejoró» y «N h sin cortes» entre distritos, y las averías cerradas:
  hacen falta datos nuevos.
- Ordenar primero tus lugares y lo que está cerca: por ahora el orden es solo por hora.
