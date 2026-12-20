# Moderación (teléfono y web)

Fuente de verdad para revisar las averías antes de publicarlas y atender denuncias de
fotos. Diseño en el canvas de Claude Design, página «LuzAlerts Screens», sección «Admin —
Moderación»; aprobado por el dueño el 10/12/2026. Capturas en
[`moderacion/`](moderacion/). Las averías: [`averia.md`](averia.md).

## Acceso

- **Quién:** solo correos de la lista de moderadores (al principio, el del dueño), guardada
  en el servidor (`MODERATOR_EMAILS`).
- **Cómo:** correo + **código de 6 dígitos** por correo, válido 10 min, 5 intentos.
  Sesión de **30 días** por dispositivo, que se puede cerrar desde Moderación.
- **Teléfono:** entrada oculta: **7 toques seguidos en la versión** al pie de Ajustes
  («LuzAlerts v1.2.x»). Sin pista, sin contador, sin aviso. Abre «Acceso de moderación».
  Con sesión abierta, Ajustes muestra arriba la sección **«Moderación»** con la fila
  `Moderación · N pendientes · M denuncias` y el número en ámbar.
- **Compu:** la misma pantalla de la PWA, en `luzalerts.lat/app/moderacion` (`luzalerts.lat/admin` redirige ahí), con el mismo acceso.
- La entrada oculta **no es la seguridad**: todo lo protege el servidor. Un código o una
  sesión inválida devuelve 401 sin decir si el correo existe.

![](moderacion/01-entrada-oculta.png) ![](moderacion/02-acceso.png) ![](moderacion/03-ajustes-con-sesion.png)

### «Acceso de moderación»

Escudo ámbar, título, «Te mandamos un código al correo. Solo funciona con un correo
autorizado.», campo Correo, seis casillas de Código (la activa con borde ámbar), «Vence en
10 min · Mandar otro», botón `Entrar`, nota «La sesión dura 30 días en este teléfono.
Podés cerrarla desde Moderación.»

## Teléfono

### Pendientes

![](moderacion/04-pendientes.png)

Chips `Pendientes N` (activo), `Denuncias N` (número en rojo), `Publicadas`. Tarjetas
con miniatura, categoría, dirección, «hace N min» y, si hay, una línea verde de
contexto («3 reportes «sin luz» a 300 m»). **Las más viejas primero.**

### Revisar

![](moderacion/05-revisar.png)

- Título «N de M», chip `AVERÍA`, categoría y `Cambiar`.
- Foto tapada; botones `Ver original`, `Tapar otra zona`, `Ver en el mapa`.
- La foto se ve **entera**, en un marco con su misma proporción (una vertical no se recorta):
  así lo que se toca para tapar es exactamente la zona de la foto que se guarda.
- `Cambiar` (categoría) y «Reportar esta foto» abren una hoja con la lista de opciones
  (no un diálogo del sistema: en Android entran 3 botones como mucho).
- Datos: Ubicación (precisión y barrio), Foto (hora y «cámara de la app», en verde),
  Cerca (reportes «sin luz» en 300 m, verde si hay), ANDE (corte oficial cercano), Quien
  lo mandó (`#A1B2 · N publicadas, M rechazadas`).
- Comentario del usuario.
- Barra fija abajo: `Rechazar` (rojo tenue) y `Publicar` (verde, más ancho). Al terminar
  pasa sola a la siguiente.

### Motivo del rechazo

![](moderacion/06-motivo-rechazo.png)

Hoja «¿Por qué no se publica?»:
- En la foto no se ve una avería
- La foto no se entiende
- La ubicación no coincide
- Ya está publicada
- Contenido inapropiado

El motivo va en el aviso al autor. **«Contenido inapropiado»** no avisa y bloquea al
dispositivo para mandar averías.

### Mensajes

Pestaña `Mensajes N` después de `Publicadas`: los mensajes de «Reportar un problema» y sus
respuestas. Detalle en [`respuestas.md`](respuestas.md).

## Web (`/app/moderacion`)

![](moderacion/07-web-pendientes.png)

Misma información en tres columnas (1280 px): cola a la izquierda, foto grande al centro,
mapa chico + datos + acciones a la derecha. Pestañas: Pendientes, Denuncias, Publicadas,
Rechazadas, Estadísticas (vacía por ahora; ahí irá la estadística de cortes). Atajos:
`P` publicar, `R` rechazar, `↓` siguiente.

### Denuncias

![](moderacion/08-web-denuncias.png)

Una foto publicada que recibió denuncias: motivo y cantidad, datos de la avería, y
acciones `Mantener`, `Tapar una zona y mantener`, `Quitar la foto`, `Quitar la avería`.
Mientras hay denuncias abiertas la foto sigue publicada; con **3 denuncias** se oculta
sola hasta la revisión.

## Para el código

- `POST /moderation/login` (correo) → manda el código; `POST /moderation/verify` (correo,
  código) → token de sesión. Todas las rutas `/moderation/*` piden `Authorization: Bearer`.
- `GET /moderation/me` (pendientes y denuncias), `GET /moderation/hazards?status=pending|flagged|published|rejected`,
  `GET /moderation/hazards/{id}/photo?variant=public|original`, `POST /moderation/hazards/{id}/publish`,
  `POST /moderation/hazards/{id}/reject` (motivo), `PATCH /moderation/hazards/{id}` (categoría, zonas a tapar),
  `POST /moderation/hazards/{id}/flags/resolve` (`keep` | `remove_photo` | `remove`).
- Cada acción queda en un registro (quién, qué, cuándo).
- Push al autor al publicar o rechazar ([`averia.md`](averia.md)).
- El correo con el código sale de `luzalertspy@gmail.com` (o el remitente que se configure).

## Criterios de aceptación

- [ ] Sin sesión, ninguna ruta `/moderation/*` (salvo login y verify) responde datos.
- [ ] 7 toques en la versión abren el acceso; menos de 7, nada visible.
- [ ] Con sesión, Ajustes muestra «Moderación» con los números de pendientes y denuncias.
- [ ] Publicar y rechazar funcionan desde el teléfono y desde `/app/moderacion`, y avisan al autor.
- [ ] Con 3 denuncias la foto se oculta hasta revisarla.
