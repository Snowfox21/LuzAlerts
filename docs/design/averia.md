# Avería con foto

Fuente de verdad para avisar de una avería en la vía pública (cable caído, poste,
chispas, árbol) con una foto, y para el aviso a la Municipalidad cuando cae un árbol.
Diseño en el canvas de Claude Design, página «LuzAlerts Screens», sección «Avería con
foto»; aprobado por el dueño el 10/12/2026. Capturas en [`averia/`](averia/). La
moderación está en [`moderacion.md`](moderacion.md).

Las fotos de las capturas son **ilustraciones de ejemplo**; en la app va la foto que
saca el usuario. En el canvas hay dos ilustraciones por escena y se elige una al azar.
Lo mismo en la app (`mobile/src/hazards/examples.ts`): una de dos por escena en cada
arranque. Cada ilustración tiene un **foco** (la chispa del cable en el piso, el tronco)
y se recorta alrededor de él, nunca desde abajo: en el canvas con `object-position`; en la
app, con archivos ya recortados en 3:2 (miniaturas, cámara) y 3:1 (franjas del onboarding
y de novedades).

## Reglas

| Regla | Valor |
|---|---|
| Quién | Cualquier usuario, sin cuenta |
| Foto | Obligatoria, **solo con la cámara de la app** (no hay galería): la ubicación y la hora son las del momento |
| Ubicación | GPS del momento de la foto, con su precisión (`±12 m`). Sin GPS no se puede mandar |
| Publicación | **Después de la revisión manual** ([`moderacion.md`](moderacion.md)). Antes, nadie más la ve |
| Privacidad | Caras y patentes se tapan antes de publicar. No se muestra quién la mandó. Al guardar se borran los metadatos EXIF |
| Vida en el mapa | Como los reportes: se cierra cuando la marcan resuelta, o sola a las 96 h |

### Categorías

| Id | Texto | Subtexto |
|---|---|---|
| `cable` | Cable caído | En el suelo, colgando o sobre un auto |
| `poste` | Poste caído o inclinado | — |
| `chispas` | Chispas, fuego o explosión | En un transformador o en los cables |
| `arbol_cables` | Árbol o rama sobre los cables | — |
| `arbol_calle` | Árbol caído en la calle | Tronco o ramas que cortan el paso. Te ayudamos a avisar a la Municipalidad |
| `otra` | Otra avería | — |

## Marcador

Cuadrado como los de los cortes, **naranja `#FB923C`** con un **rayo** `#0F172A` adentro
(peligro eléctrico en general, sirve para todas las categorías). Elegido: borde blanco
de 2 px, como los demás. En la leyenda va al final, «Avería». En el resumen «Cerca tuyo»
suma la píldora naranja `N avería(s)`, solo si hay alguna
([`filtro-y-resumen-mapa.md`](filtro-y-resumen-mapa.md)).

## Flujo

### 1. «¿Qué pasa?»

![](averia/01-que-pasa.png)

El botón amarillo del mapa abre una hoja con dos opciones:
- `Se cortó la luz` — «Avisá a tus vecinos que no tenés luz.» → el reporte de siempre.
- `Veo una avería` — «Cable caído, poste, chispas o un árbol sobre los cables. Con foto.»
  Ícono: rayo naranja en círculo `rgba(251,146,60,0.14)`.

### 2. «¿Qué ves?»

![](averia/02-que-ves.png) ![](averia/03-que-ves-arbol.png)

- Arriba, el aviso de peligro (borde izquierdo rojo 4 px, fondo `rgba(239,68,68,0.10)`):
  **«No te acerques.** Un cable caído puede tener corriente aunque no haya luz. Si hay
  peligro, llamá al **160**.»
- Lista de categorías con radio; la elegida con fondo naranja tenue y radio naranja.
- Tarjeta **«Así sirve la foto»** con una ilustración de ejemplo (etiqueta `EJEMPLO`) que
  cambia con la categoría:
  - cable, poste, chispas, otra: «Desde lejos, que se vea el poste o el cable y la calle.»
  - árboles: «Desde la vereda, que se vea el árbol entero y la calle.»
- Botón `Sacar foto` y, debajo, «La foto se saca con la cámara de la app: así sabemos que
  es de acá y de ahora.»

### 3. Cámara

> **PWA:** se usa la cámara del sistema (`<input type="file" capture="environment">`;
> en iPhone abre directo la cámara) con el aviso «Sacala desde lejos», el ejemplo, el
> estado de la ubicación y el botón `Abrir la cámara`. Se acepta solo una foto de menos
> de 2 minutos («Usá la cámara: la foto tiene que ser de recién.»). En la web no se usa
> `expo-camera`, que al cargarse baja un script de cdn.jsdelivr.net.


![](averia/04-camara.png)

Cámara a pantalla completa, con:
- arriba: cerrar y la categoría elegida;
- consejo en rojo «Sacala desde lejos»;
- **la primera vez**, una tarjeta chica de ejemplo en la esquina («Ejemplo: desde lejos,
  con la calle»);
- abajo: `Ubicación lista · ±12 m` (verde; mientras busca, «Buscando ubicación…» y el
  disparador deshabilitado) y el disparador.

### 4. «Revisá tu aviso»

![](averia/05-revisar.png)

Foto con la marca «Caras y patentes tapadas», categoría (con `Cambiar`), dirección y
precisión, «Foto de hace N min», campo «Agregá un detalle (opcional)» (máx. 280
caracteres) y la nota «Lo revisamos antes de publicarlo. Tapamos caras y patentes, y no
mostramos quién lo mandó.» Botones: `Enviar para revisión` y `Sacar otra`.

### 5. Enviado

![](averia/06-enviado.png)

«Recibimos tu aviso» — «Lo revisamos y, si está todo bien, lo publicamos en el mapa. Te
avisamos cuando salga.» Repite el aviso de peligro. Botones: `Listo` y `Llamar al 160`
(`tel:160`).

### 5b. Árbol caído en la calle: aviso a la Municipalidad

![](averia/07-enviado-arbol-municipalidad.png) ![](averia/08-whatsapp-municipalidad.png)

Si la categoría es `arbol_calle`, la pantalla de enviado suma la tarjeta **«Avisá a la
Municipalidad»** (servicio de limpieza, **WhatsApp 0985 853 144**):

- vista previa: la foto y el mensaje;
- `Mandar por WhatsApp con la foto` (verde WhatsApp);
- `Copiar mensaje` (→ `Copiado` 2,5 s, como en el reclamo a la ANDE);
- nota: «Lo mandás vos desde tu WhatsApp. LuzAlerts no está afiliado a la Municipalidad.»

Mensaje (como el de la ANDE, sin NIS):

```
Buenas. Quiero reportar un árbol caído en la vía pública.

📍 Dirección: {dirección}            ← si hay
🗺️ Ubicación: https://maps.google.com/?q={lat},{lon}
🕒 Lo vi {hoy a las HH:MM | ayer a las HH:MM | el DD/MM a las HH:MM}
📷 Les mando la foto.

¿Me confirman si pueden pasar a retirarlo? Gracias.
```

Cómo se manda la foto (wa.me no adjunta archivos):
- **Teléfono (Android):** dos pasos. `Mandar por WhatsApp` abre el chat del
  `595985853144` con el mensaje (y lo copia). `Compartir la foto` abre la hoja de
  compartir del sistema para mandar la foto en ese mismo chat. Debajo:
  «WhatsApp se abre con el mensaje; la foto la mandás con «Compartir la foto».»
- **PWA (iPhone):** Web Share con la foto y el texto juntos; el usuario elige el chat.
  Si el navegador no comparte archivos: copia el mensaje y abre
  `wa.me/595985853144?text=…`.
- La foto que se manda es la **original** (sin tapar), porque la manda el propio usuario.

**Dónde sale:** solo si la avería está **dentro de Asunción**. El 0985 853 144 es el
canal que la Municipalidad de Asunción habilitó para reportar árboles o ramas caídos en
la vía pública (Hoy, 08/10/2026; ABC, 02/05/2024); según el anuncio de la Municipalidad
que vio el dueño, recibe mensajes de WhatsApp. Para otras ciudades no hay números
confirmados: por ahora la tarjeta no sale fuera de Asunción.

### 6. Publicada en el mapa

![](averia/09-en-el-mapa.png)

Tarjeta inferior al tocar el marcador:
- miniatura de la foto (tapada), chip `AVERÍA`, «Hace N min», categoría, dirección;
- «Revisado · N vecinos lo vieron»;
- aviso de peligro;
- `Yo también lo veo` (naranja, suma 1 y no se puede repetir) y `Llamar al 160`;
- `Reportar esta foto` (bandera) → elegir motivo → va a **Denuncias** de la moderación.

### 7. Avisos al autor

![](averia/10-avisos-al-autor.png)

- Publicada: «Tu aviso está en el mapa» — «Publicamos el {categoría} en {calle}. ¡Gracias
  por avisar!»
- Rechazada: «No publicamos tu aviso» — {motivo}. «Si sigue ahí, podés mandar otra.»
  Con «Contenido inapropiado» no se manda aviso.

### 8. La primera avería cerca

![](averia/11-primera-averia-cerca.png)

La primera vez que hay una avería publicada a menos de 2 km del punto de «Cerca tuyo» (GPS o
«Mi zona»), un globo sobre el marcador:
«Una avería cerca tuyo» — «La mandó un vecino con foto y la revisamos. Tocala para verla.
No te acerques.» `Entendido`. Una sola vez por teléfono.

## Para el código

- **Modelo** `hazard_reports`: id, categoría, lat/lon, precisión, `taken_at`, `sent_at`,
  comentario, device_id (para la historia del remitente; no se publica), foto original y
  foto tapada (rutas), estado (`pending` → `published` | `rejected`), motivo, revisor,
  `published_at`, `resolved_at`, contador «lo vi», denuncias.
- **Fotos:** se guardan fuera de la base (volumen del VPS); la original solo la ve la
  moderación. El tapado automático de caras y patentes corre al recibir la foto; la
  moderación puede tapar más zonas a mano.
- **API:** `POST /hazards` (multipart), `GET /hazards` (solo publicadas y abiertas),
  `POST /hazards/{id}/seen`, `POST /hazards/{id}/flag`.
- **Límites:** 3 avisos de avería por dispositivo por hora; foto de 10 MB como máximo.
- Política de privacidad: agregar las fotos de averías (qué se guarda, quién lo ve,
  cuánto tiempo).

## Criterios de aceptación

- [ ] No se puede elegir una foto de la galería; sin GPS no se puede mandar.
- [ ] Nada se ve en el mapa hasta que la moderación lo publica.
- [ ] La foto publicada tiene caras y patentes tapadas y no tiene EXIF.
- [ ] «Árbol caído en la calle» ofrece el WhatsApp de la Municipalidad con la foto y el mensaje.
- [ ] El marcador naranja con rayo aparece en el mapa, en la leyenda y en «Cerca tuyo».
- [ ] El autor recibe el aviso de publicada o rechazada.
