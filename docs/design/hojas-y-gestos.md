# Hojas, tarjeta del mapa y gestos de cierre

Fuente de verdad para cómo se cierran la tarjeta de abajo del mapa y las hojas
inferiores, y para el gesto «atrás». Diseño en el canvas de Claude Design, en su
página propia «Hojas y gestos»; dibujada y aprobada por el dueño el 11/12/2026.
Capturas en [`hojas-y-gestos/`](hojas-y-gestos/).

Motivo: un usuario avisó que no funcionan los gestos de siempre. La barrita de arriba
de las hojas se dibuja pero no se puede arrastrar, la tarjeta del mapa no tiene cruz y
«atrás» en Android cierra la app en vez de la tarjeta.

## 1. Regla general

Todo lo que se abre encima de una pantalla se cierra de las mismas cuatro formas, y la
barrita solo se dibuja donde arrastrarla funciona:

| Forma | Tarjeta del mapa | Hojas inferiores |
| --- | --- | --- |
| Arrastrar hacia abajo (barrita o cabecera) | Sí | Sí |
| Cruz arriba a la derecha | Sí (nueva) | En todas, también junto a «Cancelar»; el formulario usa la cruz que ya tiene en el encabezado |
| «Atrás» del teléfono o del navegador | Sí (nuevo) | Sí |
| Tocar fuera | Tocar el mapa (como hoy) | Tocar el fondo oscuro (como hoy) |

«Atrás» cierra primero lo de más arriba: hoja → tarjeta → pantalla. En la pestaña
«Mapa» sin nada abierto, «atrás» sale de la app como hoy.

## 2. Tarjeta de abajo del mapa

Vale para las tres tarjetas: corte o reporte, avería o zona del temporal, «Acá hay luz».

![Tarjeta con cruz](hojas-y-gestos/01-tarjeta-con-cruz.png)
![Arrastrando](hojas-y-gestos/02-tarjeta-arrastrando.png)

- **Cabecera de arrastre:** franja propia de 28 px arriba de todo, con la barrita
  centrada (36 × 4, radio 2, `#475569`). La zona tocable es toda la franja de ancho
  completo, no solo la barrita.
- **Cruz:** en la misma franja, a la derecha, botón de 32 × 32, ícono `X` de 18 px en
  `--text-muted`, fondo transparente, área tocable de 44 × 44.
  `accessibilityLabel="Cerrar"`. El contenido de la tarjeta no cambia: «Hace 8 h»
  queda donde está, en la fila del chip, debajo de la franja.
- **Arrastre:** la tarjeta sigue al dedo solo hacia abajo (hacia arriba se frena con
  resistencia, 10 % del recorrido). Al soltar se cierra si bajó más del **30 % de su
  alto** o si el gesto iba rápido hacia abajo (más de 800 px/s); si no, vuelve a su
  lugar con un resorte. Los botones «Hay luz» y «Sin luz» se quedan en su lugar.
- El arrastre empieza solo en la cabecera: el contenido con scroll no mueve la tarjeta.
- **En horizontal** (tarjeta lateral) la cruz se mantiene; el arrastre es hacia la
  izquierda.

## 3. Hojas inferiores

«¿Qué querés reportar?», novedades, modo temporal, «Marcar que hay luz», formulario
«¿No hay luz en tu zona?», editores de lugares en Ajustes, hoja de opciones.

![Hoja arrastrando](hojas-y-gestos/03-hoja-arrastrando.png)

- Un solo componente `BottomSheet` con la misma cabecera de arrastre y las mismas
  reglas de soltar que la tarjeta del mapa.
- **Formulario con borrador:** arrastrar hacia abajo, «atrás», la cruz o tocar el fondo con datos
  cargados muestran la misma pregunta de hoy antes de cerrar (descartar o seguir). Si
  la pregunta se responde «seguir», la hoja vuelve a su lugar.
- Con el teclado abierto, el primer «atrás» solo cierra el teclado (como hoy).
- La actualización obligatoria del APK no se cierra con ningún gesto.

## 4. «Atrás» en Android

- La barra de navegación del sistema hoy se oculta en modo `overlay-swipe`. **A
  confirmar en un teléfono:** si en ese modo el primer deslizamiento desde el borde
  solo muestra la barra y «atrás» recién funciona con el segundo, se pasa a un modo en
  que el gesto «atrás» funciona a la primera, o la barra deja de ocultarse.

## 5. PWA

- Mientras haya una tarjeta o una hoja abierta hay una sola entrada propia en el
  historial del navegador: el botón o gesto «atrás» cierra solo la de más arriba en
  vez de cambiar de pantalla. Si quedan otras abiertas, o si la hoja pregunta y la
  persona sigue editando, la entrada se vuelve a poner. Cuando se cierra la última
  de otra forma, se saca esa entrada.
- `Esc` cierra la tarjeta o la hoja de más arriba.
- En la PWA de iPhone no hay gesto «atrás» del sistema: las pantallas ya tienen su
  botón «Volver» o flecha arriba a la izquierda, y se mantienen.

## Capturas

> Pendientes: se exportan desde la página «Hojas y gestos» del lienzo de Claude Design y se suben a `docs/design/hojas-y-gestos/` antes de fusionar.

| Estado | Captura |
|---|---|
| Tarjeta del mapa con cruz | [01](hojas-y-gestos/01-tarjeta-con-cruz.png) |
| Tarjeta arrastrada a la mitad | [02](hojas-y-gestos/02-tarjeta-arrastrando.png) |
| Hoja «¿Qué querés reportar?» arrastrada | [03](hojas-y-gestos/03-hoja-arrastrando.png) |

## Criterios de aceptación

- [ ] En el mapa, arrastrar la tarjeta hacia abajo, tocar la cruz o «atrás» la cierra.
- [ ] Con la tarjeta abierta, «atrás» en Android no cierra la app.
- [ ] Todas las hojas se cierran arrastrando hacia abajo, con «atrás» y tocando fuera.
- [ ] El formulario con borrador pregunta antes de cerrarse, también al arrastrar, con la cruz y al tocar el fondo.
- [ ] Un arrastre corto y lento devuelve la tarjeta o la hoja a su lugar.
- [ ] En la PWA, «atrás» del navegador y `Esc` cierran solo la tarjeta o la hoja de más arriba.
- [ ] En un teléfono con navegación por gestos, «atrás» funciona al primer deslizamiento.
