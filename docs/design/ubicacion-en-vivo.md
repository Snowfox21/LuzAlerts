# Mapa: tu ubicación en vivo

Fuente de verdad para el punto azul de tu ubicación en el mapa y el botón de
centrar. Descripción aprobada por el dueño el 11/12/2026. Las capturas son una
maqueta dibujada sobre la pantalla actual del mapa (no están en el canvas de Claude
Design); están en [`ubicacion-en-vivo/`](ubicacion-en-vivo/).

Motivo: un usuario pidió ver dónde está en el mapa. Hoy el mapa no muestra tu
ubicación: el botón de centrar pide el GPS una vez, mueve el mapa y no deja ninguna
marca.

## 1. El punto

![Punto preciso](ubicacion-en-vivo/01-punto-preciso.png)
![Punto con círculo de precisión](ubicacion-en-vivo/02-punto-impreciso.png)

- Punto azul estándar: círculo de **16 px** en `--blue` (`#0A84FF`), borde blanco de
  **3 px**, sombra suave (`rgba(0,0,0,0.35)`, 4 px). Igual en Android y en la PWA: es
  un marcador propio, no el punto de Google (que en la PWA no existe).
- **Círculo de precisión**, solo si la precisión es peor que 30 m: relleno `--blue` al
  15 %, borde 1 px `--blue` al 35 %, con el radio que informa el GPS. Con la ubicación
  aproximada de Android (permiso «aproximada») el círculo puede ser de varios
  cientos de metros; se dibuja igual.
- Orden: encima de las zonas afectadas y los círculos de «Volvió la luz», **debajo**
  de los marcadores de cortes, reportes y averías (que siguen siendo tocables).
- El punto no abre nada al tocarlo.
- No hay flecha de dirección.
- **Posición vieja:** si pasan 60 s sin una lectura nueva (por ejemplo, sin señal
  adentro de un edificio), el punto pasa a gris `--text-muted` (`#94A3B8`), sin el
  círculo. Vuelve a azul con la próxima lectura.

![Posición vieja](ubicacion-en-vivo/03-punto-viejo.png)

## 2. Cuándo se sigue la ubicación

- Solo mientras la pestaña **Mapa** está a la vista y la app está abierta. Al pasar a
  otra pestaña o a segundo plano, el GPS se apaga; al volver, se prende y el punto
  muestra la última posición conocida hasta que llegue una nueva.
- Precisión «equilibrada»; una lectura nueva cada 10 m de movimiento o cada 5 s,
  lo que pase después. Quieto, el GPS no manda nada: si pasan 30 s sin lectura, se
  pide una posición a mano, así el punto no pasa a gris sin motivo.
- Al volver se muestra la última posición conocida con su hora real: si tiene más de
  60 s, sale gris hasta la primera lectura nueva.
- Solo ubicación con la app abierta. **No** se pide ubicación en segundo plano.
- Si en el onboarding dijo «Ahora no», no se pregunta: el punto aparece solo si ya
  hay permiso. Tocar el botón de centrar sí pregunta, como hoy. Si da el permiso
  en otra pantalla (por ejemplo Reportes), el punto aparece al volver al mapa.
- Sin permiso, o fuera de Paraguay, no hay punto (fuera de Paraguay el mapa ni
  siquiera llega hasta ahí).

![Sin permiso](ubicacion-en-vivo/04-sin-permiso.png)

## 3. Botón de centrar

![Botón activo](ubicacion-en-vivo/01-punto-preciso.png)
![Botón normal](ubicacion-en-vivo/02-punto-impreciso.png)

- Mismo lugar y tamaño que hoy (arriba de «Sin luz», fondo `--surface`).
- **Tocar** mueve el mapa a la última posición conocida enseguida, sin esperar al
  GPS (zoom como hoy, `latitudeDelta 0.06`, animación 650 ms). Si todavía no hay
  ninguna lectura, se comporta como hoy: pide permiso y una posición.
- **Activo:** mientras el mapa está centrado en vos, el ícono `LocateFixed` va en
  `--amber`. Cualquier gesto que mueva el mapa lo vuelve a `--text`.
- El mapa **no** sigue al punto solo: si caminás, el punto se mueve y el mapa queda
  quieto.
- Fuera de Paraguay: igual que hoy (aviso «Estás fuera de Paraguay» y te lleva a «Mi
  zona»).

## 4. «Cerca tuyo»

El punto de «Cerca tuyo» (ver [`filtro-y-resumen-mapa.md`](filtro-y-resumen-mapa.md))
sigue al GPS, pero se actualiza solo cuando te moviste **más de 500 m** desde el
último punto contado, para no volver a pedir los números ni el nombre del barrio a
cada paso.

## 5. Plataformas

- **Android (Google Play y APK):** el permiso de ubicación con la app abierta ya
  existe; no hace falta declaración de ubicación en segundo plano en Play.
- **PWA en iPhone:** Safari pide el permiso; en la PWA instalada puede volver a
  pedirlo en otra sesión. Con la PWA en segundo plano el seguimiento se corta y se
  retoma al volver. Para probar el movimiento en el simulador de Xcode: Features →
  Location → City Run.
