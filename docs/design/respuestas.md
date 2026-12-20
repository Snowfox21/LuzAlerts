# Respuestas en la app

Fuente de verdad para responder los mensajes de «Reportar un problema» ([`soporte.md`](soporte.md))
dentro de la app. Diseño en el canvas de Claude Design, página **«App · Respuestas en la app»**;
aprobado por el dueño el 20/12/2026 (sin el aviso opcional «solo Paraguay»). Las capturas de
los estados están en esa página del canvas; todavía no se copiaron a `respuestas/`.

## Por qué

Antes la única forma de responder era el correo, y casi nadie deja el suyo: un mensaje sin
correo quedaba sin respuesta posible. Ahora el equipo responde y la respuesta llega **solo al
teléfono que mandó el mensaje**, sin cuenta y sin pedir datos.

## Usuario

### Aviso

- Al responder, el teléfono que escribió recibe un push: título «Te respondimos»
  (`push.feedback_reply.title`, en el idioma del dispositivo), cuerpo = el comienzo de la
  respuesta (hasta 140 caracteres).
- El texto va en el push para que lo lea también quien tiene una versión sin «Mis mensajes».
- Tocarlo abre la conversación (`/mensajes/{id}`); en la PWA, `luzalerts.lat/app/mensajes/{id}`.
- Sin permiso de avisos, la respuesta se ve igual en Ajustes → Mis mensajes.

### Ajustes → «Mis mensajes»

- Fila en **Información**, debajo de «Reportar un problema», ícono de globo en ámbar.
  Aparece recién cuando el dispositivo mandó al menos un mensaje.
- Subtexto: «Tus conversaciones con el equipo», o «N respuesta(s) nueva(s)» con un número
  ámbar a la derecha mientras haya respuestas sin leer.
- La pestaña **Ajustes** muestra un punto ámbar mientras haya alguna sin leer.
- La subfila de «Reportar un problema» pasa a «O mandanos una idea. Te respondemos acá».

### Lista

- Título «Mis mensajes». Una fila por mensaje, lo más reciente arriba: tipo (chip ámbar),
  hace cuánto, las dos primeras líneas del último mensaje y el estado: **Respuesta nueva**
  (ámbar, con punto), **Respondido** o **Esperando respuesta**.
- Pie: «Se guardan 30 días desde el último mensaje.»
- Sin conexión al abrir (lista o conversación): «No pudimos cargar tus mensajes. Revisá la
  conexión.» y el botón `Reintentar`.

### Conversación

- Título «Mensaje #N» y el tipo.
- Burbujas: lo de la persona a la derecha (gris); lo del equipo a la izquierda, con borde
  ámbar y «Equipo LuzAlerts» arriba. Fecha y hora debajo de cada una.
- Sin respuesta todavía: «Todavía no respondimos. Te avisamos acá.»
- Abajo, campo «Escribí tu respuesta…» y botón de enviar (ámbar cuando hay texto). La persona
  puede contestar las veces que quiera, con un tope por día (`FEEDBACK_REPLIES_PER_DAY`, 10).
- Al abrirla, las respuestas del equipo quedan leídas.
- Con la conversación abierta se vuelve a pedir cada minuto, al volver a la app y al deslizar
  hacia abajo: así una respuesta aparece aunque no haya llegado el push (PWA, avisos apagados).

### Formulario y «Enviado»

- Bajada: «…Lo leemos todo y te respondemos acá en la app.»
- Correo: placeholder `nombre@correo.com` y debajo «Te respondemos en la app. Si dejás tu
  correo, también te escribimos ahí.»
- Enviado: «Recibimos tu mensaje. Cuando te respondamos, te llega un aviso y lo ves en
  Ajustes → Mis mensajes.»

## Moderación

- Nueva pestaña **«Mensajes N»** (N = los que esperan respuesta), en el teléfono y en
  `luzalerts.lat/app/moderacion`, con el mismo acceso por código
  ([`moderacion.md`](moderacion.md)). La fila «Moderación» de Ajustes suma «· N mensajes».
- Lista: primero los que esperan respuesta (la persona escribió lo último y nadie lo
  cerró), del más viejo al más nuevo; después el resto, lo más reciente arriba.
  Cada tarjeta: `#N · Tipo`, estado (Sin responder / Respondido / Cerrado), el texto, fecha,
  versión de la app y por dónde llega la respuesta.
- Mensaje: la conversación, los datos técnicos (app, modelo, sistema, idioma, correo si lo
  dejó) y una línea sobre cómo le llega: con avisos («le llega al instante»), sin avisos
  («la ve al abrir Mis mensajes»), solo correo, o «no hay a dónde responder».
- Botones: `Cerrar sin responder` (lo saca de la cola; vuelve si la persona escribe de nuevo)
  y `Responder` (ámbar).
- El correo de cada mensaje trae `Responder en la app: luzalerts.lat/app/moderacion?mensaje=N`,
  que abre ese mensaje. Si la persona contesta en la app, llega otro correo
  «Re: [LuzAlerts] {Tipo} · #N» con su respuesta y el mismo enlace.
- La moderación no se traduce: queda en español.

## Privacidad

- El servidor guarda a qué dispositivo responder (`feedback_messages.user_id`). La moderación
  y los correos **nunca** muestran el `device_id` ni nada que identifique el teléfono.
- Las rutas de la persona se protegen con su `device_id`, como el resto de sus datos: un
  dispositivo no puede leer ni contestar mensajes de otro (404, sin confirmar que existen).
- Si dejó correo, la respuesta del equipo también le llega ahí (`Responder a` del equipo).
- «Eliminar mis datos» borra los mensajes y sus conversaciones.
- Una conversación se borra a los **30 días del último mensaje** (antes: de creada).

## Mensajes anteriores

Los mensajes mandados antes de esto también reciben respuesta: la migración `0018` los
enlaza a su dispositivo con el mismo hash que ya guardaban
(`sha256("feedback:" + device_id)`). Si un mensaje no encontró dispositivo (se mandó antes de
registrarse), se enlaza cuando ese dispositivo abre «Mis mensajes».

## Para el código

- Tablas: `feedback_messages` + `user_id`, `closed_at`, `last_activity_at`, `last_author`;
  nueva `feedback_replies` (`author` = `team` | `user`, `read_at` para lo leído).
- Dispositivo: `GET /feedback/mine/{device_id}` → `{unread, threads}`;
  `POST /feedback/{id}/replies` `{device_id, text}`; `POST /feedback/{id}/read` `{device_id, up_to_id}`
  (solo hasta la última respuesta que la app mostró).
- Moderación: `GET /moderation/feedback`, `GET /moderation/feedback/{id}`,
  `POST /moderation/feedback/{id}/reply` `{text}`, `POST /moderation/feedback/{id}/close`;
  `/moderation/me` suma `messages`.
- Push: `data = {type: "feedback_reply", feedback_id}`; Expo y Web Push, solo al
  `user_id` del mensaje.

## Criterios de aceptación

- [ ] Una respuesta del equipo llega como aviso solo al teléfono que mandó el mensaje.
- [ ] Ajustes muestra «Mis mensajes» con el número de respuestas sin leer; al abrir la
      conversación el número baja.
- [ ] La persona puede contestar y el equipo recibe el correo «Re: …» y lo ve en Mensajes.
- [ ] Un mensaje viejo (de antes de esta versión) se puede responder y le llega a su teléfono.
- [ ] Otro dispositivo no ve ni puede contestar una conversación ajena.
- [ ] «Cerrar sin responder» lo saca de la cola; si la persona escribe, vuelve.
- [ ] Con correo, la respuesta también llega por correo.
