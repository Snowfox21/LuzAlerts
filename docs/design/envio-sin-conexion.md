# Envío sin conexión

Fuente de verdad para guardar avisos sin señal y mandarlos solos cuando vuelve. Diseño en el
canvas de Claude Design, página «App · Envío sin conexión»; aprobado por el dueño el
13/12/2026. Capturas en [`envio-sin-conexion/`](envio-sin-conexion/).

## Cuándo se guarda

- Solo cuando no hubo respuesta del servidor (sin señal, DNS, tiempo agotado:
  `isNetworkError`, error de axios sin `response`). Un 4xx o 5xx sigue mostrando el error de
  siempre.
- «Sin luz» desde Reportar (`app/(tabs)/reports.tsx`): en vez del error, la pantalla «Guardamos
  tu aviso» (reloj violeta) con «No hay señal. Tu aviso… lo mandamos solo apenas vuelva la
  conexión». «Listo» vuelve al mapa.
- «Hay luz» desde el mapa (`src/temporal/HayLuzMarkSheet.tsx`): se cierra la hoja y sale un
  aviso «Guardamos tu aviso».
- Se guarda el mismo cuerpo de `POST /reports/` (con `device_id`), el lugar para mostrar y la
  hora (`src/offline/queue.ts`, AsyncStorage `luz.offlineQueue.v1`).

## En el mapa: «Esperando señal»

![](envio-sin-conexion/01-esperando.png)

- Mientras haya algo guardado, una franja arriba del mapa (debajo de la del temporal si la
  hay): reloj violeta, «Esperando señal · N avisos guardados» (`src/offline/OfflineQueue.tsx`).
- Tocarla abre la hoja de abajo.

## Hoja «Esperando señal»

![](envio-sin-conexion/02-cola.png)

- Un renglón por aviso: tipo («Sin luz» / «Hay luz»), lugar · hora y «Probamos cada vez que
  hay señal». La papelera lo borra sin preguntar (no se mandó nada).
- «Probar ahora» prueba enseguida. Si sigue sin señal, aparece «Todavía no hay conexión.».

## Cuándo se manda

- Al abrir el mapa, al volver a la app y cada minuto mientras haya algo guardado.
- Uno por uno, en orden. Si uno falla por señal, se corta y se prueba después.
- Si el servidor lo rechaza con un 4xx (que no sea 429), se borra: no va a pasar nunca. 429 o
  5xx: queda, y se vuelve a probar cada vez más espaciado (2, 4, 8… hasta 30 min). Mientras
  espera no se pregunta nada; si la persona ya dijo «Sí, mandarlo», sale solo cuando le toca.
- El dispositivo se registra (`POST /users/`) solo si `/reports/` contesta 404 porque no lo
  conoce; así un aviso que espera no gasta el límite de `/users/` en cada intento.
- Al mandarse un «Sin luz», queda como reporte propio (`addMyReportId`), igual que siempre.
- Después de mandar, el mapa se recarga y la franja pasa a verde un rato: «Tu aviso guardado
  de las 21:18 ya se envió.» (o «Ya se enviaron N avisos guardados.»).

## Más de 2 h y 12 h

![](envio-sin-conexion/03-pregunta.png)

- Un aviso dura 12 h en el mapa; guardado dura lo mismo. Pasadas 12 h se borra solo.
- Con más de 2 h no se manda solo: cuando hay señal sale «Volvió la señal. Tenés un aviso de
  «Sin luz» guardado de las 21:12, hace 3 h. ¿Seguís sin luz?» con «Sí, mandarlo» y «Ya volvió,
  borrarlo» (para «Hay luz»: «¿Sigue habiendo luz?» / «Ya no, borrarlo»).
- Atrás no borra: no se vuelve a preguntar hasta volver a abrir la app.

## Textos

Claves `offline.*` en `mobile/src/i18n/{es,en,pt-BR}.json`.

## Lo que quedó afuera del diseño

- El marcador violeta punteado del aviso pendiente en el mapa.
- La franja «Sin internet. El mapa es de hace N min.».
- Averías con foto sin señal (la foto pesa; queda para después). Por ahora una avería sin señal
  muestra el error de siempre.
- El aviso flotante con «Ver» en el mapa: en su lugar, la pantalla «Guardamos tu aviso» en
  Reportar y el aviso en la hoja de «Hay luz».

## Que un reintento no duplique el aviso

- Cada envío lleva `client_ref`, un id que arma el teléfono antes del primer intento. Si el servidor creó el reporte pero la respuesta no llegó (se cortó la señal, pasaron los 10 s), el aviso va a la cola con el mismo `client_ref`.
- El servidor guarda `client_ref` en `user_reports` (migración 0017, índice único por usuario). Si llega otra vez, devuelve el reporte que ya existe en vez de crear otro.
- Si el teléfono no puede guardar el aviso (memoria llena), no decimos «Guardamos tu aviso»: sale «No pudimos guardar tu aviso» y la persona puede probar de nuevo.
