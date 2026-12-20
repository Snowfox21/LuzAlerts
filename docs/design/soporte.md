# Reportar un problema

Fuente de verdad para el formulario de soporte: el usuario escribe en texto libre y el
mensaje llega por correo a **luzalertspy@gmail.com**. Anónimo. Diseño en el canvas de
Claude Design, página «LuzAlerts Screens», sección «Reportar un problema»; aprobado por el
dueño el 10/12/2026. Capturas en [`soporte/`](soporte/).

## Dónde

Ajustes → **Información** → fila **«Reportar un problema»** (ícono de enviar en ámbar,
subtexto «O mandanos una idea. Es anónimo»), después de «Sobre LuzAlerts» y «Novedades».

![](soporte/01-ajustes.png)

## Formulario

![](soporte/02-formulario.png) ![](soporte/03-texto-corto.png)

- Título «Reportar un problema» con flecha atrás.
- Bajada: «Contanos qué pasó o qué te gustaría que tenga la app. Lo leemos todo y te
  respondemos acá en la app.»
- **Tipo** (chips, uno elegido; por defecto el primero): `Algo no funciona`,
  `Datos que no coinciden`, `Una idea`, `Otro`.
- **Texto libre**, obligatorio: de 10 a 2000 caracteres, contador `N / 2000`. Debajo:
  «Sin nombre ni teléfono, por favor.» Con menos de 10 caracteres: borde rojo y
  «Escribí al menos 10 caracteres.», y `Enviar` deshabilitado.
- **Tu correo (opcional)**: placeholder `nombre@correo.com`; debajo «Te respondemos en la
  app. Si dejás tu correo, también te escribimos ahí.» ([`respuestas.md`](respuestas.md)).
  Si se escribe, tiene que ser un correo válido.
- **Incluir datos técnicos** (marcado por defecto): «Versión de la app, modelo y sistema
  del teléfono. Nada de tu ubicación ni de tu ID.»
- Botón `Enviar` (ámbar con ícono). Mientras manda, indicador de carga. Sin conexión o
  con error: «No pudimos mandarlo. Probá de nuevo en un rato.» y el texto queda escrito.

## Enviado

![](soporte/04-enviado.png)

«¡Gracias!» — «Recibimos tu mensaje. Cuando te respondamos, te llega un aviso y lo ves en
Ajustes → Mis mensajes.» `Listo` vuelve a Ajustes. (Desde [`respuestas.md`](respuestas.md);
la captura muestra el texto anterior.)

## El correo

![](soporte/05-correo.png)

- Lo manda el **servidor** (el teléfono no abre la app de correo y no se ve ninguna
  dirección del usuario).
- Asunto: `[LuzAlerts] {Tipo} · #{número}`.
- De y Para: `luzalertspy@gmail.com`. **Responder a**: el correo del usuario, si lo dejó.
- Cuerpo: el texto, y un bloque con Tipo, fecha y hora de Paraguay y, si se marcó, app y
  plataforma, modelo, sistema e idioma.

## Anonimato

- No se manda el `device_id`, la ubicación, el NIS ni los lugares de «Mis zonas».
- El servidor guarda lo necesario para limitar abusos (cuántos mensajes por dispositivo y
  por IP) y para responder en la app (a qué dispositivo avisar, sin mostrarlo nunca); lo
  borra a los 30 días del último mensaje ([`respuestas.md`](respuestas.md)).
- Límite: 5 mensajes por dispositivo por día.

## Para el código

- `POST /feedback` con `{ type, text, email?, tech? }`. Valida longitudes y correo.
- Envío por SMTP de Gmail con contraseña de aplicación en variables de entorno
  (`SMTP_USER`, `SMTP_PASSWORD`); los accesos van en `AI_HANDOFF.md`, no en el repo.
- Si el SMTP falla, el mensaje queda guardado y se reintenta; la app recibe «enviado»
  igual (el usuario no tiene que reintentar).
- Los mensajes se ven y se responden en la moderación, pestaña «Mensajes»; la respuesta
  llega a la app de quien escribió ([`respuestas.md`](respuestas.md)).

## Criterios de aceptación

- [ ] Ajustes muestra «Reportar un problema» en Información.
- [ ] Con 10 caracteres o más se puede mandar; con menos, no.
- [ ] El correo llega a luzalertspy@gmail.com con el tipo y el texto; «Responder a» solo si el usuario dejó su correo.
- [ ] El correo no trae el ID del dispositivo ni la ubicación.
- [ ] El sexto mensaje del día desde el mismo dispositivo se rechaza con un aviso amable.
