# Contador del temporal

Fuente de verdad para el contador del temporal: cuánto dura un temporal y cuánto duró un corte
de ANDE. Diseño en el canvas de Claude Design, página «App · Contador del temporal»; aprobado
por el dueño el 13/12/2026. Capturas en [`contador-temporal/`](contador-temporal/).

## Franja del temporal en el mapa

![](contador-temporal/01-franja.png)

- Es la franja roja que ya existe cuando hay zonas afectadas del temporal (`isZone`, notas de
  medios). Solo cambia el texto (`mobile/app/(tabs)/index.tsx`).
- Título: «{evento} · desde hace {tiempo}», por ejemplo «Temporal · desde hace 31 h». El evento
  sale de las notas como antes (Tormenta, Vendaval, Temporal; si no, «Atención»).
- El tiempo cuenta desde la nota más vieja (`published_at`) de las zonas que siguen en el mapa.
  Formato de `formatDuration`: «43 min», «2 h 10 min», «31 h». Si ninguna zona trae fecha,
  queda el título de antes: «Temporal: problemas en 2 zonas».
- Texto: «Quedan {N zonas} con problemas.» y, si hay zonas con luz de vuelta, «Ya volvió la luz
  en {N barrios}, según medios.»; si no, «Según medios. Tocá un círculo para ver más.»
- Cuando solo quedan zonas con luz de vuelta, la franja sigue como antes («Temporal: volvió la
  luz en…»), sin contador.
- Tocar la franja hace lo mismo que antes: muestra todas las zonas.
- Textos en `storm.since` y `storm.zonesLeft` de los tres idiomas.

## Aviso «volvió la luz» con la duración

![](contador-temporal/02-aviso.png)

- Cuando un corte de ANDE se cierra porque pasó su hora de fin
  (`scraper/processor.py`, `mark_resolved_outages`), el push dice cuánto duró:
  «Volvió la luz después de 9 h 40 min de corte.» El título no cambia: «✅ Luz restaurada en
  tu zona».
- La duración es el horario de ANDE: de `scheduled_start` a `scheduled_end` (las dos en hora
  local). Sin inicio, con fin antes del inicio o con más de 3 días, el push sale con el texto
  de antes: «La energía ha sido restaurada en tu área.»
- Texto `push.restored.body_duration` en `backend/app/i18n.py`, en el idioma de cada
  dispositivo. `format_duration` del servidor escribe igual que la app.

## Por ahora, no

- La fila de números bajo la franja (horas de temporal, avisos frente a ayer, barrios con luz)
  y la hoja «Detalle del temporal» con el gráfico de avisos por hora: hace falta guardar el
  comienzo de cada temporal en el servidor. Quedan en el canvas como pantalla 2.
- «Sin luz hace… / Con luz hace…» en Mis lugares (pantalla 3 del canvas).
- El aviso diario «Capiatá lleva 31 h sin luz» para lugares seguidos.
