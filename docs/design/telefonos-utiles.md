# Teléfonos útiles

Fuente de verdad para la lista de teléfonos útiles: los números que conviene tener a mano
durante un corte o un temporal (ANDE, emergencias, agua). Diseño en el canvas de Claude
Design, página «App · Teléfonos útiles»; aprobado por el dueño el 13/12/2026. Capturas en
[`telefonos-utiles/`](telefonos-utiles/).

## Pantalla

![](telefonos-utiles/01-telefonos.png)

- Título «Teléfonos útiles» con flecha atrás (`app/telefonos.tsx`).
- Arriba, aviso rojo: «Si ves un cable caído o chispas, alejate y llamá. No lo toques ni lo
  muevas.»
- Tres grupos en tarjetas, cada fila con ícono, nombre, para qué sirve y un botón con el
  número. Tocar cualquier parte de la fila llama (`tel:`) o abre WhatsApp.

| Grupo | Nombre | Para qué | Número |
|---|---|---|---|
| Luz | ANDE, averías | Cortes, cables, postes | 160 |
| Luz | ANDE por WhatsApp | Reclamo con tu NIS | 0962 160 160 (el mismo de `docs/design/reclamo-ande.md`) |
| Emergencias | Emergencias | Policía, sistema 911 | 911 |
| Emergencias | Bomberos | Incendios, árboles sobre cables | 132 |
| Emergencias | Ambulancia (SEME) | Emergencias médicas | 141 |
| Agua | ESSAP | Si se cortó el agua | 162 |

- Abajo: «Números nacionales, guardados en la app: se ven aunque no tengas internet.»
- Los números viven en `mobile/src/phones/phones.ts`; los textos, en `phones.*` de los tres
  idiomas. No se piden al servidor.
- Números verificados el 13/12/2026 con guías públicas de emergencias de Paraguay.

## Por ahora, no

- Teléfonos de cada municipalidad: no hay una lista confirmada. El único canal municipal
  confirmado (árboles caídos en Asunción) sigue en la avería, como hoy.

## Dónde aparece

![](telefonos-utiles/02-entradas.png)

- Ajustes → **Información** → primera fila «Teléfonos útiles» (ícono de teléfono en ámbar,
  subtexto «ANDE, emergencias y agua»).
- En la tarjeta de una avería con foto y en la de una zona afectada del temporal
  (`HazardCard`): enlace ámbar «Otros teléfonos útiles» debajo de los botones.
