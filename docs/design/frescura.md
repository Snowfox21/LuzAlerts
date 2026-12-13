# Frescura en el mapa

Fuente de verdad para mostrar qué tan reciente es lo que se ve en el mapa: los avisos de vecinos
se apagan con la edad, y los distritos sin datos no se pintan de verde. Diseño en el canvas de
Claude Design, página «App · Frescura en el mapa»; aprobado por el dueño el 13/12/2026.
Capturas en [`frescura/`](frescura/).

## Marcadores de vecinos

![](frescura/01-marcadores.png)

- Vale para los avisos «sin luz» de vecinos (marcador violeta) y los «hay luz» del modo
  temporal (verde). Los cortes de ANDE y las averías no cambian.
- La edad cuenta desde la última confirmación (`last_confirmed_at`) o, si nadie confirmó,
  desde que se creó (`created_at`). Código en `mobile/src/map/freshness.ts`.

| Edad | Marcador |
|---|---|
| Menos de 1 h | Entero |
| 1 a 6 h | Opacidad 0,7 |
| 6 h o más (se quita a las 12 h) | Opacidad 0,38 y borde punteado del mismo color |

- El marcador elegido se ve siempre entero y sin borde punteado, como cualquier elegido.
- Todo entra en el cuadro de 100 px del marcador (ver el comentario de `MARKER_BOX`).

## Tarjeta del aviso

![](frescura/02-tarjeta.png)

- En la hoja del mapa, la tarjeta de un aviso de vecinos (`OutageCard` con `showFreshness`)
  suma un recuadro: «Último aviso · hace 9 h», una barra violeta con el tiempo que ya pasó de
  las 12 h, y «Se quita en 3 h si nadie más lo confirma.» Con 6 h o más agrega «Puede que ya
  haya vuelto la luz.»
- Usa `expires_at` del servidor; sin ese dato, el recuadro no aparece. La Lista no lo muestra.
- Textos en `freshness.*` de los tres idiomas.

## Distritos con pocos datos

![](frescura/03-pocos-datos.png)

- `GET /districts/stats` suma por zona `reports` (avisos de vecinos en el período, sin luz y
  hay luz) y `low_data`: verdadero si no hubo cortes de ANDE y hubo menos de 3 avisos
  (`LOW_DATA_REPORTS` en `backend/app/districts.py`).
- La capa pinta esas zonas de gris (`LOW_DATA_FILL`) en vez de verde, y la leyenda suma
  «Pocos datos». En la captura, los nombres y porcentajes sobre el mapa son solo de ejemplo:
  la capa no los escribe.

## Por ahora, no

- La etiqueta con la edad debajo de cada marcador («2 h») y una leyenda propia de los avisos de
  vecinos: con muchos marcadores tapaban el mapa.
- Botones «Sigo sin luz» y «Acá ya hay luz» en la tarjeta del mapa: siguen en el detalle del
  aviso, como hoy.
- La tarjeta de tu distrito, la pantalla del distrito y el ranking siguen mostrando el %
  aunque haya pocos datos.
