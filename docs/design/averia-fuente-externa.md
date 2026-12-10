# Averías y zonas afectadas de fuentes externas

Fuente de verdad para lo que el scraper marca en el mapa a partir de notas de medios
(ABC Color, La Nación, Hoy, IP Paraguay, ADN, Unicanal, RDN). Diseño: canvas
«LuzAlerts Screens», sección «Datos de fuentes externas (medios)»; aprobado por el dueño
el 2026-12-10. Complementa [averia.md](averia.md) y [moderacion.md](moderacion.md).

## Qué se marca

Hay dos tipos.

| Tipo | Cuándo | En el mapa |
| --- | --- | --- |
| **Avería** (`kind=point`) | La nota nombra una avería **y** un lugar concreto: calle (con cruce, si está) o barrio, en una ciudad conocida | El mismo cuadrado naranja con rayo de las averías con foto |
| **Zona afectada** (`kind=zone`) | Evento masivo: temporal, tormenta, vendaval… **con** impacto amplio (sin luz, miles de usuarios, «80 % de los clientes», apagón) **y** la nota tiene que hablar de la luz (ANDE, sin luz, energía eléctrica…) | Círculo rojo casi transparente, borde punteado, con el marcador de avería al centro |

- Tipos de avería que cuentan: cable caído, poste caído o inclinado, transformador que
  explotó o se incendió, árbol sobre los cables, árbol caído en la calle.
- **Solo con ciudad no se marca una avería.** La zona sí va por ciudad; los
  departamentos («Central», «Alto Paraná») no cuentan. «La capital», «Gran Asunción» y
  «Área Metropolitana» son Asunción.
- Radio de la zona por ciudad: Asunción 6 km, Ciudad del Este 5 km, Encarnación y Luque
  4,5 km, el resto 2,5–4 km (`CITY_RADIUS_M` en `scraper/media_hazards.py`).

## Publicación y vida

- **Se publica sola, sin moderación** (decisión del dueño): `source=media`,
  `status=published`, sin foto ni autor.
- Vive **24 h desde la nota más nueva** que la menciona (`HAZARD_MEDIA_HOURS`). Otra
  nota sobre lo mismo suma la fuente y extiende la vida; la misma nota leída otra vez no.
- «Lo mismo»: una zona a menos de 2 km del centro de otra zona visible; una avería de la
  misma categoría a menos de 300 m. Si ahí ya hay una avería con foto de un vecino, la
  nota no agrega nada.
- Solo cuentan notas de las últimas 24 h. El geocodificador tiene que poner la avería a
  menos de 15 km del centro de su ciudad; si no, se descarta.
- Las denuncias la ocultan igual que a las demás (3 abiertas). La moderación la quita
  con «Quitar del mapa» (`POST /moderation/hazards/{id}/remove`).
- Lo quitado o lo ocultado no vuelve: una nota ya leída no crea nada, y otra nota sobre lo
  mismo en el mismo lugar (2 km para zonas, 300 m para averías) tampoco.

## Mapa con zonas afectadas

![Zonas en el mapa](averia-fuente-externa/01-zonas-en-el-mapa.png)

- Círculo `#EF4444` con relleno al 10 %, borde 1,5 px al 45 % punteado 6/5; al centro, el
  marcador de avería de 26 px. Se dibuja debajo de los demás marcadores.
- Franja roja debajo de «Cerca tuyo» mientras haya alguna zona: marcador de avería,
  «Temporal: problemas en N zonas» y «Según medios. Tocá un círculo para ver más.». Al
  tocarla, el mapa se aleja para mostrar todas las zonas.
- La leyenda suma la fila **Zona afectada** (círculo punteado chico) solo mientras haya
  alguna en el mapa.
- Las zonas no cuentan en «Cerca tuyo» (no son un punto); las averías de medios sí.

## Tarjeta de la zona

![Tarjeta de la zona](averia-fuente-externa/02-tarjeta-zona.png)

- Chip `ZONA AFECTADA` (rojo) y «Desde hoy HH:MM» (la primera nota).
- Título: el de la nota más nueva. Debajo: «Ciudad · la zona es aproximada».
- Línea de fuente (abajo) con «y N más» si hay varias notas.
- Aviso: «No toques ni te acerques a cables caídos. Si ves uno, llamá al 160.»
- Botones `Llamar al 160` y `Compartir`.

## Avería de una fuente externa

![Avería sin foto](averia-fuente-externa/03-averia-sin-foto.png)

- En el lugar de la foto, un cuadrado de 72 px con el ícono de la categoría sobre fondo
  naranja al 14 %.
- En lugar de «Revisado · N vecinos lo vieron», la **línea de fuente**: ícono de diario,
  «Por datos de una fuente externa · **Medio**, hace N min» y `Ver la nota ↗` (abre la
  nota en el navegador).
- `Yo también lo veo` y `Llamar al 160` como en las averías con foto.
- Abajo, «Ya no está / es un error» (denuncia con motivo, igual que «Reportar esta
  foto»).

## Moderación

![Moderación: publicadas](averia-fuente-externa/04-moderacion-publicadas.png)

- No hay pendientes de medios. En **Publicadas** aparecen con su ícono en lugar de la
  foto, la línea `FUENTE EXTERNA · medios` y dos botones: `Ver la nota` y
  `Quitar del mapa`.
- Arriba: «Lo de los medios se publica solo. Si algo está mal, quitalo acá.»
- En el detalle no hay herramientas de foto («Ver original», «Tapar otra zona»).

## API

`GET /hazards/` y `GET /hazards/{id}` suman:

- `source`: `user` | `media`;
- `kind`: `point` | `zone`, y `radius_m` para las zonas;
- `sources`: `[{outlet, url, title}]`, la más nueva primero por fecha de publicación;
- `photo_url`: `null` cuando no hay foto (`/media/hazards/{id}.jpg` responde 404).

## Para verificar

- [ ] Una nota de temporal con «sin luz» y «Asunción» crea una zona de 6 km; otra nota
  del mismo temporal la extiende y suma la fuente.
- [ ] Una nota de árbol sobre cables con calle y ciudad crea una avería sin foto; una con
  solo la ciudad no crea nada.
- [ ] A las 24 h de la última nota, la zona y la avería desaparecen.
- [ ] «Quitar del mapa» la saca en el momento.
