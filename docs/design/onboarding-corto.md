# Onboarding corto y novedades

Fuente de verdad para el onboarding de la primera ejecución (5 pantallas en lugar de 7)
y para contar las funciones nuevas a quien ya usa la app. Diseño en el canvas de Claude
Design, página «LuzAlerts Screens», secciones «Onboarding corto» y «Para quien ya usa la
app»; aprobado por el dueño el 10/12/2026. Capturas en
[`onboarding-corto/`](onboarding-corto/).

**Idea:** el onboarding cuenta solo lo necesario para empezar. Lo demás se explica en el
momento en que sirve: el NIS al armar el reclamo
([`reclamo-ande.md`](reclamo-ande.md)), la avería con un globo la primera vez que aparece
([`averia.md`](averia.md)).

## Qué cambia respecto del onboarding actual

| Antes (7) | Ahora (5) |
|---|---|
| 1 Bienvenida | 1 Bienvenida |
| 2 Mapa + 3 Leyenda | 2 Todo en un mapa |
| 5 Compartir por WhatsApp + 6 Reclamo y NIS | 3 Avisá lo que ves (suma la avería) |
| 4 Zonas de tu familia | 4 Cuidá también a los tuyos |
| 7 Notificaciones | 5 Permisos |

El NIS **ya no se pide en el onboarding**: se pide en la tarjeta del reclamo, que tiene
su propio campo. El slide «Reclamo a la ANDE y NIS» se quita.

## Pantallas

Todas: 5 puntos arriba (el activo ámbar de 20 px), título 28 px 700 centrado, bajada
15 px, botón principal ámbar de 56 px y acción secundaria debajo.

### 1. Bienvenida

![](onboarding-corto/01-bienvenida.png)

«Sabé dónde se cortó la luz» — «Los cortes que publica la ANDE y los que reportan tus
vecinos, en un solo mapa.» Logo grande. «Proyecto independiente. No afiliado a la ANDE.»
`Siguiente` / `Saltar`.

### 2. Todo en un mapa

![](onboarding-corto/02-todo-en-un-mapa.png)

«Cada marcador dice qué pasa. Tocalo para ver horario, zona y comentarios.» Tarjeta con
los cinco marcadores:
- Activo — Sin luz ahora, según la ANDE.
- Programado — Corte anunciado, con horario.
- Vecinal — Lo reportan vecinos; con 3 se confirma.
- Avería — Cable caído, poste o chispas, con foto.
- Resuelto — Ya volvió la luz. Ocultos; los mostrás en la leyenda.

### 3. Avisá lo que ves

![](onboarding-corto/03-avisa-lo-que-ves.png)

«Con el botón amarillo del mapa ayudás a que tus vecinos sepan qué pasa.» Ilustración
arriba y tres filas:
- Se cortó la luz — Reportalo y confirmá lo que reportan otros.
- Veo una avería — Sacale una foto desde lejos. La revisamos y la publicamos.
- Avisá por WhatsApp — Mandá el corte a tu familia, o armá el reclamo para la ANDE.

Debajo, en chico: «A un cable caído no te acerques: puede tener corriente. Si hay
peligro, llamá al 160.»

### 4. Cuidá también a los tuyos

![](onboarding-corto/04-los-tuyos.png)

Igual que el slide de zonas actual, más corto. `Agregar un lugar` / `Ahora no`.

### 5. Permisos

![](onboarding-corto/05-permisos.png)

«Te avisamos cuando hay un corte» — filas Ubicación y Notificaciones, y «Tu NIS de la
ANDE lo pedimos recién cuando armes un reclamo.» `Activar y empezar` / `Ahora no`.

`Ahora no` no pide nada, y el mapa tampoco pide la ubicación al abrir (solo la usa si
ya hay permiso). La ubicación se vuelve a pedir con «Centrar en mí»; las notificaciones,
con la fila «Activar notificaciones» de Ajustes, que aparece mientras no estén permitidas.

## Novedades para quien ya usa la app

![](onboarding-corto/06-novedades.png)

Hoja sobre el mapa **una sola vez después de actualizar** a la versión con la novedad
(clave `@luzalerts_news_seen` con la última versión vista; quien instala de cero no la
ve, porque ya hizo el onboarding):
- chip `NUEVO` (azul, como en la página de Novedades), título «Ahora podés avisar de una avería»;
- ilustración, marcador de avería y «¿Ves un cable caído, un poste o chispas? Sacale una
  foto desde lejos con el botón amarillo. La revisamos y la publicamos en el mapa.»;
- fila «Además, los cortes resueltos ahora están ocultos. Los mostrás tocando «Resuelto»
  en la leyenda.»;
- `Entendido` y «Ver todas las novedades» (abre `/novedades` del sitio).

El contenido de la hoja es por versión: cada actualización con algo que contar trae su
propia hoja; si no hay nada, no sale.

## Criterios de aceptación

- [ ] La primera ejecución muestra 5 pantallas en este orden y ninguna pide el NIS.
- [ ] La leyenda del onboarding coincide con la del mapa (mismos marcadores).
- [ ] Quien actualiza ve la hoja de novedades una sola vez; quien instala de cero no.
