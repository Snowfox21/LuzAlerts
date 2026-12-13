# Agrupar marcadores

Fuente de verdad para juntar en una burbuja los marcadores que se pisan. Diseño en el canvas de
Claude Design, página «App · Agrupar marcadores»; aprobado por el dueño el 13/12/2026. Capturas
en [`agrupar-marcadores/`](agrupar-marcadores/).

## Desde lejos

![](agrupar-marcadores/01-lejos.png)

- Cuando dos o más marcadores quedan a menos de un marcador de distancia en pantalla (radio
  `MARKER_SQUARE × 1,1`), van juntos en una burbuja (`src/map/cluster.ts`, sin dependencias).
- Entran: cortes de ANDE (activos, programados, resueltos si están a la vista), reportes de
  vecinos, «Hay luz» y averías. **Nunca** se agrupan las zonas del temporal (círculos rojos y
  verdes y su marcador), tu punto azul ni el marcador elegido.
- La burbuja (`src/map/ClusterBubble.tsx`): el total en el centro y un anillo de cuatro
  cuartos repartido por tipo, con los colores de los marcadores sueltos: rojo activo, ámbar
  programado, violeta vecinos, naranja avería, verde «Hay luz» o resuelto. Los cuartos se
  reparten por mayor resto; un tipo con muy pocos puede no tener cuarto.
- La burbuja mide lo mismo que la caja de un marcador (`MARKER_BOX`), así el bitmap nativo no
  se corta.
- Se recalcula cuando termina de moverse el mapa (`onRegionChangeComplete`).

## Tocar una burbuja

![](agrupar-marcadores/02-tocar.png)

- Acerca el mapa a la caja de sus marcadores (con margen, al menos 4 veces más cerca), hasta
  que se separan (`zoomRegion`).

## Desde cerca

![](agrupar-marcadores/03-cerca.png)

- Por debajo de unas pocas cuadras de ancho (`longitudeDelta` < 0,006) no se agrupa nada: todo
  suelto como antes. Más arriba, solo quedan juntos los que todavía se pisan.

## Mapa girado o inclinado

Con el mapa girado, la distancia en pantalla entre dos marcadores no cambia: se agrupa igual que con el norte arriba. Con el mapa inclinado (más de 10°) no se agrupa nada y todo queda suelto, porque la pantalla deja de ser plana.

## Textos

`cluster.a11y` (lector de pantalla: «N avisos juntos. Tocá para acercar.») en los tres idiomas.

## Lo que quedó afuera del diseño

- La hoja «108 en esta zona» con los chips por tipo y «Ver en lista»: tocar solo acerca.
- La leyenda «Cada anillo cuenta».
- Burbujas de distinto tamaño según la cantidad, y el anillo proporcional exacto: el anillo
  es de cuartos y todas las burbujas miden igual.
