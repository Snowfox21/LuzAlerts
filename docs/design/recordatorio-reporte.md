# Recordatorio «¿Volvió la luz?» (24 h)

> **Cambió el 2026-12-10** ([modo-temporal.md](modo-temporal.md)): los reportes vecinales
> vencen 12 h después de su última confirmación, y el aviso sale a las 10 h («¿Sigue sin
> luz?»), uno por ciclo; «Todavía no» pasó a ser «Sigo sin luz» y renueva las 12 h. Lo
> que sigue describe la versión de 24 h; donde difiera, manda modo-temporal.md.

Fuente de verdad para el recordatorio al autor de un reporte que sigue abierto. Diseño
en el canvas de Claude Design, página «LuzAlerts Screens», sección «Recordatorio:
¿volvió la luz? (24 h)»; el dueño lo aprobó para pasar a código el 19/11/2026. Capturas en
[`recordatorio-reporte/`](recordatorio-reporte/).

Objetivo: que el mapa no quede con cortes que ya se resolvieron. Hoy un reporte que el
autor no cierra sigue en el mapa hasta que vence solo a las 96 h.

## Reglas

| Regla | Valor |
|---|---|
| A quién | Solo al autor del reporte |
| Cuándo | 24 h después de crear el reporte (`REPORT_REMINDER_HOURS`) |
| Condición | El reporte sigue abierto (sin `resolved_at` y sin vencer) |
| Cuántas veces | Una sola por reporte (`user_reports.reminder_sent_at`) |
| De noche | Entre las 22:00 y las 08:00 (hora de Paraguay) no sale; sale a partir de las 08:00 |
| Ventana | Un reporte con más de 36 h ya no recibe aviso (cubre la espera nocturna y evita mandárselo de golpe a todos los reportes abiertos al desplegar) |
| Ajustes | No tiene interruptor propio. No se manda si el usuario apagó **los dos** avisos de Ajustes («Alertas de cortes» y «Aviso cuando vuelve la luz») |
| Canal | Push nativo (Android) y Web Push (PWA en iPhone), el que tenga el dispositivo |

La tarea corre cada hora en un job propio del scraper, aparte del scrapeo (que en prod va cada 4 h, `POLL_INTERVAL_MINUTES`). Los reportes vencidos no reciben aviso aunque el cierre automático todavía no haya pasado: la consulta ya los excluye.
El reporte se marca antes de mandar el push: si el envío falla, no se reintenta.

## 1. Notificación push

![Push](recordatorio-reporte/01-push.png)

- **Título:** `¿Volvió la luz?`
- **Texto:** `Ayer reportaste un corte en {barrio}. Si ya volvió, cerrá el reporte.`
  - `{barrio}`: el barrio del reporte; si no hay, la ciudad; si tampoco, se omite
    `en {barrio}` («Ayer reportaste un corte. Si ya volvió, cerrá el reporte.»).
  - «Ayer» o «Anteayer» según la fecha de Paraguay del reporte (un reporte de las 23:00
    cuyo aviso espera a las 08:00 de dos días después es «de anteayer»).
- **Datos:** `{"type": "report_reminder", "report_id": <id>}`.
- **Al tocarlo:** abre el detalle del reporte (`/report/{id}`), con el banner. Funciona con
  la app abierta, en segundo plano y cerrada; en la PWA el service worker abre
  `/app/report/{id}`.

## 2. Banner en el reporte

![Banner](recordatorio-reporte/02-banner.png)

Primer elemento de las tarjetas del detalle, arriba de «Ubicación».

- Se muestra si: el reporte es del dispositivo, sigue abierto, tiene 24 h o más y el autor
  todavía no contestó «Todavía no» en ese reporte. Da igual si se llegó desde el push o
  desde la lista.
- **Título:** `¿Ya volvió la luz?` (16 px, 800, `--text`), con ícono de reloj ámbar de 20 px.
- **Texto:** `Reportaste este corte hace 24 h. Si ya tenés luz, cerralo así el mapa queda al día para tus vecinos.` (14/20 px, `--text-mid`).
- **Botones** en fila, mismo ancho, alto mínimo 44 px, radio 10 px:
  - `Sí, ya volvió`: fondo ámbar, texto `--ink` 14 px 800.
  - `Todavía no`: borde 1 px `--border`, texto `--text-mid` 14 px 700.
- Caja: radio 12 px, borde `rgba(251,191,36,0.35)`, fondo `rgba(251,191,36,0.08)`,
  padding 14 px, separación 12 px.

### «Sí, ya volvió»

![Cerrado](recordatorio-reporte/03-cerrado.png)

- Cierra el reporte enseguida, **sin el diálogo de confirmación** del botón «Ya volvió la
  luz» (la pregunta ya está en el banner). Mismo endpoint `POST /reports/{id}/resolve`.
- Mientras tanto el botón muestra un indicador de carga y los dos quedan deshabilitados.
- En lugar del banner aparece el aviso verde
  `Listo, cerramos tu reporte. ¡Gracias por avisar!` (mismo estilo que «Gracias. Tu
  confirmación ya está en el mapa.»).
- El resto de la pantalla pasa al estado de reporte cerrado que ya existe: insignia
  verde `CERRADO`, línea `La luz volvió el {fecha}`, sin la tarjeta «Vecinos», sin compartir
  ni reclamo a la ANDE. (En la captura del canvas la tarjeta «Vecinos» sigue: manda el
  código, que reutiliza el estado cerrado actual.)
- Si falla, los mismos mensajes de error que el cierre normal y el banner sigue.

### «Todavía no»

![Todavía no](recordatorio-reporte/04-todavia-no.png)

- El banner desaparece y no vuelve en ese reporte (se guarda en el teléfono,
  `@luzalerts_reminder_dismissed`).
- El reporte sigue abierto; el botón «Ya volvió la luz» de abajo sigue disponible.

## Capturas

| Estado | Captura |
|---|---|
| Push en la pantalla de bloqueo | [01-push](recordatorio-reporte/01-push.png) |
| Reporte abierto desde el aviso | [02-banner](recordatorio-reporte/02-banner.png) |
| Después de «Sí, ya volvió» | [03-cerrado](recordatorio-reporte/03-cerrado.png) |
| Después de «Todavía no» | [04-todavia-no](recordatorio-reporte/04-todavia-no.png) |

## Criterios de aceptación

- [ ] Un reporte abierto recibe un solo push a las 24 h; uno cerrado antes, ninguno.
- [ ] Entre las 22:00 y las 08:00 no sale ningún recordatorio; el pendiente sale a las 08:00.
- [ ] Tocar el push abre ese reporte con el banner (app abierta, en segundo plano y cerrada; Android y PWA).
- [ ] «Sí, ya volvió» cierra sin diálogo y muestra «Listo, cerramos tu reporte. ¡Gracias por avisar!».
- [ ] «Todavía no» oculta el banner para siempre en ese reporte, sin cerrarlo.
- [ ] El banner no aparece en reportes ajenos, cerrados o de menos de 24 h.
