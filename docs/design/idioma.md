# Idioma de la app

Fuente de verdad para los idiomas de la app: español (base), inglés y portugués de Brasil.
Diseño en el canvas de Claude Design, página «App · Idioma de la app».
El canvas está aprobado. Las capturas de la app en [`idioma/`](idioma/) se suman después de probarla en un teléfono.

**Idea:** quien no habla español también tiene que poder usar la app. Lo que escribe la app
se traduce; lo que publican otros (la ANDE, los medios, los vecinos) se muestra tal cual.

## Reglas

| Regla | Valor |
|---|---|
| Idiomas | `es` (base, con voseo paraguayo), `en`, `pt-BR` |
| Portugués | De Brasil: la mayoría de quienes hablan portugués en Paraguay son brasileños y brasiguayos de la frontera (Alto Paraná, Canindeyú, Amambay, Itapúa). Un teléfono en portugués de Portugal también recibe `pt-BR` |
| Al instalar | El idioma del teléfono: `pt-*` → Português, `en-*` → English, cualquier otro (español, guaraní, etc.) → Español |
| Dónde se cambia | Ajustes → Aplicación → **Idioma**, primera fila de la sección |
| Opciones | Tres botones con bandera y código: 🇵🇾 ES, 🇺🇸 EN, 🇧🇷 PT. Sin opción «Como el teléfono»: el idioma del teléfono vale solo hasta el primer cambio a mano |
| Al cambiar | Vale al instante, sin reiniciar. Se guarda en el teléfono y se manda al servidor |
| Fechas y horas | En el idioma elegido, siempre con la hora de Paraguay (`America/Asuncion`) y reloj de 24 h |
| Si falta una traducción | Se muestra el texto en español |

## Pantallas

### 1 · Fila «Idioma» en Ajustes

- Sección «Aplicación», arriba de «Buscar actualizaciones».
- Ícono de globo ámbar de 20 px y título «Idioma» / «Language» / «Idioma». Sin bajada ni flecha.
- Debajo del título, en la misma fila, tres botones iguales de 44 px de alto y esquinas de 12 px,
  alineados con el texto del título:
  - 🇵🇾 **ES**: Español (bandera de Paraguay)
  - 🇺🇸 **EN**: English (bandera de Estados Unidos)
  - 🇧🇷 **PT**: Português do Brasil (bandera de Brasil)
- Cada botón: bandera de 28×20 px dibujada con vistas de React Native, sin SVG ni imágenes (los emojis de banderas no se ven en Windows)
  y el código en 15 px 700. Para el lector de pantalla, el botón se llama con el nombre del idioma
  en ese idioma: «Español», «English», «Português».
- El elegido: borde ámbar de 1,5 px, fondo ámbar al 14 %, código en ámbar. Los otros: borde gris,
  fondo oscuro, código blanco.
- Un toque cambia el idioma al instante; no hay hoja ni confirmación.

### 2–3 · Ajustes traducido

Las mismas filas que en español. La pestaña «Reportes» es «Reports» / «Relatos».

### 4–5 · Textos largos del mapa

Lo más apretado en inglés y portugués: «CERCA TUYO» (`NEAR YOU` / `PERTO DE VOCÊ`), el banner
del temporal, los botones flotantes («Power on» / «No power», «Tem luz» / «Sem luz») y las
pestañas. Todo entra en una línea en 393 px; si en un teléfono chico no entra, el texto baja
a dos líneas y no se corta con «…».

## Qué no se traduce

| Texto | Por qué |
|---|---|
| Datos de la ANDE (zonas, descripciones), notas de los medios, comentarios de vecinos, nombres de barrios y ciudades | Los escribieron otros; se muestran como se publicaron |
| Mensaje del reclamo a la ANDE ([`reclamo-ande.md`](reclamo-ande.md)) y aviso a la Municipalidad ([`averia.md`](averia.md)) | Los lee gente que trabaja en español |
| Pantalla de moderación ([`moderacion.md`](moderacion.md)) | La usan solo los moderadores |
| Landing, términos, privacidad y páginas públicas de reportes (luzalerts.lat) | Fuera de este cambio |

Los mensajes para compartir por WhatsApp sí van en el idioma de la app: los recibe la familia
o los amigos de quien comparte.

## Notificaciones

El servidor guarda el idioma de cada dispositivo (`users.locale`, por defecto `es`) y manda
cada push en ese idioma: corte confirmado cerca, luz restaurada, recordatorio del reporte y
avisos sobre la avería (publicada / no publicada).

- La app manda su idioma en `POST /users/` (`locale`: `es`, `en` o `pt-BR`) al registrarse,
  al activar los avisos y cada vez que la persona lo cambia en Ajustes.
- Los textos del servidor viven en `backend/app/i18n.py`. Si un idioma no tiene un texto,
  sale en español.
- Lo que manda la ANDE en el aviso de un corte nuevo (el título del corte) va tal cual; solo
  el encabezado del push se traduce.
- Los errores que la app muestra tal cual (avería, soporte, lugares) salen en el idioma del
  encabezado `Accept-Language`, que la app manda en cada pedido. El error «No se pudo
  determinar la ubicación» de los reportes queda en español: la app lo reconoce por ese texto.

## Textos

Los textos viven en `mobile/src/i18n/{es,en,pt-BR}.json`; `es.json` es la base. Un texto nuevo
se agrega en los tres archivos en el mismo cambio. Las especificaciones de las demás funciones
siguen escritas en español y citan los textos en español.
