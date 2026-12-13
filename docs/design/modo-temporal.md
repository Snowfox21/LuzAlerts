# Modo temporal: dónde hay luz

Fuente de verdad del modo temporal. Diseño: canvas «LuzAlerts Screens», sección «Modo
temporal: dónde hay luz»; pedido por el dueño el 2026-12-10 («la gente pide saber también
dónde hay luz, al menos durante el temporal»). Complementa
[averia-fuente-externa.md](averia-fuente-externa.md) y
[recordatorio-reporte.md](recordatorio-reporte.md).

## Cuándo está activo

Mientras haya un **temporal en curso**: una zona afectada roja de medios dentro de su vida
(24 h desde su nota más nueva), publicada o quitada porque volvió la luz en esa ciudad
(`storm_active_clause` en `backend/app/hazards.py`). La app lo deduce de `/hazards/`: hay
alguna zona roja (`kind=zone`) o verde (`kind=power`).

No hay interruptor manual: cuando dejan de salir notas del temporal, se apaga solo.

El botón «Hay luz» y las marcas «Acá hay luz» de los vecinos no dependen del temporal:
están siempre (sección 2). Del temporal dependen las zonas verdes de medios, la hoja y la
primera pantalla.

## Qué es verde

| Qué | De dónde | En el mapa | Vida |
| --- | --- | --- | --- |
| **Volvió la luz, barrio** (`kind=power`, con `barrio`) | Nota que dice que se repuso el servicio en barrios de Asunción | Círculo verde de 1,2 km | Mientras dure el temporal y 24 h desde su nota más nueva |
| **Volvió la luz, ciudad** (`kind=power`, sin `barrio`) | Nota que dice que en una ciudad volvió casi todo (90 %+, «normalizado», «totalidad») | Círculo verde del radio de la ciudad; la zona roja de esa ciudad se quita | Igual |
| **Acá hay luz** (reporte `kind=hay_luz`) | Un vecino | Cuadrado verde con rayo | 12 h desde la última confirmación |

- Círculo verde: relleno `#22C55E` al **6 %** (el rojo va al 10 %), borde `#4ADE80` al 50 %,
  punteado 6/5, con el cuadrado verde con rayo al centro.
- Solo cuenta la parte de la frase que habla de lo que volvió: en «repuso el servicio en
  Sajonia, pero Tacumbú sigue sin luz», Tacumbú no se marca. «Aún no se restableció» y
  porcentajes bajos («repone el 60 %») no marcan nada.
- Tiene que ser la luz: la frase (o la nota, si la frase no nombra otro servicio) habla de la
  ANDE, la luz o la energía. «ESSAP restableció el agua» no marca nada.
- Un porcentaje menor a 90 % en lo que volvió («repone el 60 %», «normalizó el 60 %») no
  marca nada, ni barrio ni ciudad.
- La ciudad entera solo si lo que volvió es la ciudad: si la frase nombra un barrio, no.
  Los barrios de Asunción cuentan solo si la frase no nombra otra ciudad.
- En una nota mixta («normalizó en Luque, pero San Lorenzo sigue sin luz»), lo que sigue mal
  también marca su zona roja.
- Una zona roja quitada porque volvió la luz no impide marcarla de nuevo si se vuelve a cortar.
- Cortes y reposiciones de una ciudad se aplican por fecha de publicación: una nota de
  reposición más vieja que la última zona roja no la quita, y una de corte más vieja que la
  última reposición no vuelve a pintar de rojo. Si una ciudad se vuelve a cortar después de
  la reposición, su zona verde se quita.
- Fuera de Asunción solo se marca la ciudad entera.
- Fuera de un temporal no se crea nada verde de los medios.

## 1. Primera pantalla y hoja

![Onboarding](modo-temporal/01-onboarding.png) ![Hoja](modo-temporal/02-hoja.png)

- **Onboarding:** si hay un temporal al instalar, esta es la primera pantalla.
- **Hoja:** quien ya usa la app la ve una vez por temporal al abrir el mapa (clave
  `@luzalerts_storm_seen` con el id del temporal: la zona roja más vieja de la lista). Tiene
  prioridad sobre la hoja de novedades.
- Chip `MODO TEMPORAL`, título «Durante el temporal, marcá dónde hay luz», texto, mapa de
  ejemplo y leyenda de tres filas (Volvió la luz, Acá hay luz, Zona afectada).
- `Tengo luz, marcarlo` (verde) abre el paso 3; `Siguiente` / `Ahora no` sigue.

## 2. Mapa en modo temporal

![Mapa](modo-temporal/03-mapa.png)

- Botón verde **Hay luz** encima de **Sin luz**. **Está siempre**, haya temporal o no
  (pedido del dueño el 2026-12-13: «la app muestra no solo dónde no hay luz, también dónde
  hay»). Fuera de un temporal el mapa es el de la captura sin zonas rojas ni verdes; el
  botón queda en el mismo lugar.
- La franja roja suma «Ya volvió la luz en N barrios, según medios.» cuando hay zonas verdes.
- La leyenda suma «Volvió la luz» cuando hay zonas verdes, y «Hay luz (vecino)» siempre.
- «Hay luz» no cuenta en «Cerca tuyo».

## 3. Marcar «acá hay luz»

![Marcar](modo-temporal/04-marcar-hay-luz.png)

Hoja con la dirección del punto (la ubicación actual), el aviso «sin tu nombre, se quita en
12 h si nadie lo confirma», sugerencia de ofrecer carga de celulares y comentario opcional.
`Sí, acá hay luz` → `POST /reports/` con `kind: "hay_luz"`.

## 4. Tarjeta «acá hay luz»

![Tarjeta](modo-temporal/05-tarjeta-hay-luz.png)

Chip `HAY LUZ`, «Vecinal · hace N min», dirección, comentario, cuántos lo confirmaron y en
cuánto se quita. `Yo también tengo luz` (confirma) y `Ya no hay luz` (el autor lo cierra;
los demás, nada más cierran la tarjeta).

«Acá hay luz» no tiene botón de compartir ni página `/r/{código}`: esos textos son de cortes.

## 5. Zona verde

![Zona verde](modo-temporal/06-zona-verde.png)

Chip `VOLVIÓ LA LUZ`, título de la nota, «Barrio, ciudad · la zona es aproximada», «Puede
haber cuadras todavía sin luz. Si no tenés, reportalo con «Sin luz».», línea de fuente y
`Compartir`.

## 6. Vencimiento de lo vecinal: 12 h

![Recordatorio](modo-temporal/07-recordatorio-12h.png)

Vale siempre, no solo en el temporal, para «sin luz» y «hay luz»:

- Un reporte vence **12 h después de su última confirmación** (`REPORT_AUTO_RESOLVE_HOURS`;
  antes eran 96 h desde la creación). Confirma: otro vecino que reporta lo mismo cerca
  (1,5 km para «sin luz», 500 m para «hay luz»; confirmar desde más lejos no renueva) o el autor con «Sigo sin luz»
  (`POST /reports/{id}/still`).
- A las **10 h** (`REPORT_REMINDER_HOURS`) el autor recibe «¿Sigue sin luz?» / «¿Sigue
  habiendo luz?»: «Hace 10 h reportaste un corte en {barrio}. Si nadie lo confirma, en 2 h
  se quita del mapa.» Un aviso por ciclo; de noche (22–08) no sale. El push de «hay luz»
  lleva `kind: "hay_luz"` y la pantalla del reporte cambia los textos («Acá hay luz», «Ya no
  hay luz», «Sí, sigue habiendo»).
- Al desplegar, los reportes con más de 12 h sin confirmar se cierran en el primer
  mantenimiento.

## API

- `POST /reports/` acepta `kind: "sin_luz" | "hay_luz"`.
- `GET /reports/?kind=` — por defecto `sin_luz` (lo que esperan las versiones viejas de la
  app); `hay_luz` o `all`.
- `ReportOut` suma `kind`, `last_confirmed_at` y `expires_at`.
- `POST /reports/{id}/still` (autor): renueva las 12 h; 409 si ya venció o se cerró.
- `/hazards/` puede traer `kind: "power"` (zona verde, con `radius_m`).
