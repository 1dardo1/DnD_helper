# Creador de personajes: estándares de pantallas y selección

El creador (`app/src/app/features/creation/`) es una **secuencia de pantallas con una sola
decisión cada una**. La lista la construye `core/creation/screens.ts` (`buildScreens`) a partir del
personaje y se rehace al elegir: una decisión aparece cuando lo que la precede está elegido.

## Orden (como al subir de nivel)

1. **Especie**: especie → linaje → cada rasgo con elección (una pantalla por rasgo) → característica
   de lanzamiento → tamaño → dote de especie → sus elecciones → idiomas.
2. **Trasfondo**: trasfondo → elecciones de su dote → aumentos de característica → herramientas.
3. **Clases**: clases y niveles en cada una (**sin subclase**) → lo que dan esas clases a esos
   niveles (solo lectura).
4. **Elecciones de cada clase, una a una**: habilidades → por clase: subclase (si el nivel llega),
   característica clave, rasgos con elección (uno por pantalla), herramientas, cada dote (dote →
   sus elecciones → aumento), cada grupo de opciones (invocaciones, maniobras...), trucos,
   conjuros → pericia → maestrías → **puntos de golpe** → resumen de clases.
5. **Características**: método → puntuaciones.
6. **Equipo** (paquetes → tienda → armadura), **nombre**, **retrato**,
   **revisión**.

## Espacio: cada pantalla debe caber sin scroll

Decisiones de la usuaria (válidas para el creador, la subida de nivel y cualquier asistente nuevo):

- **Sin título de página** ("Nuevo personaje"): solo para lectores de pantalla.
- **Una sola barra fija abajo** que combina navegación y progreso: ← Atrás · paso actual (n/N,
  pulsable: abre la lista de pasos y lo pendiente) · Siguiente →. Nada de barra de pasos arriba.
- **Cabecera mínima**: título corto de la decisión + botón **?** que abre la explicación en un
  popup; a la derecha, botones pequeños **Ver resumen** (popup con el estado del personaje) y
  **Empezar de nuevo**. Nada de tarjeta de resumen encima de la pregunta.
- **Títulos de 1-3 palabras** ("Características", no "Aumentos de característica de tu trasfondo").
- Toda la información para decidir, en la pantalla: en la tarjeta de cada opción (detalle) o en su
  «Ver más», no en otra página.
- Si una pantalla no cabe (listas largas: especies, conjuros, tienda), se decide con la usuaria
  mirando una captura antes de aceptar el scroll.
- Popups propios (overlay, ✕/Escape, foco), nunca `<details>`, `title` ni controles del sistema.

## Reglas de cada pantalla

- **Al cerrar un bloque** (especie, trasfondo, clases) una pantalla de resumen
  (`app-block-summary`) con todo lo conseguido y cada elección con lo elegido y lo no elegido.
- **Una decisión por pantalla.** Si un bloque pide dos cosas independientes, son dos pantallas
  (añade un `ScreenKind` en `screens.ts` y su `@case`).
- Cabecera: siempre `app-wizard-step-head` con la pregunta (`wizard.screen.<kind>`, en es y en) y,
  si hace falta, una línea de ayuda. Nada de `<legend>`/`<h3>` repitiendo la pregunta dentro.
- Navegación: solo la barra fija de abajo (`app-wizard-bar`: Atrás | paso actual con «n/N», que
  abre la lista de pasos para saltar | Siguiente). Sin botones de paso propios ni barra de progreso arriba.
- La cabecera es una sola fila (título + «?» con el porqué en un popup + botones pequeños
  «Ver resumen» y «Empezar de cero»). Los popups usan `app-wizard-dialog` (nada de `<details>`,
  `title` ni controles nativos). El resumen del personaje es un popup en móvil y tablet y la
  columna lateral en escritorio ancho (≥ 60 rem).

## Controles: solo tres

| Qué se elige                                                                                                          | Control                                                                                                                                  | Nunca                                                                  |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Una entrada del compendio (especie, trasfondo, clase, subclase, dote, conjuro, objeto)                                | `app-picker` (tarjetas con «Ver más», búsqueda y filtros si hay muchas)                                                                  | `<select>`                                                             |
| Una o varias opciones cortas (característica, tamaño, idioma, habilidad, herramienta, maestría, método, +2/+1, sí/no) | `app-choice` (`shared/wizard/choice.ts`): las mismas tarjetas; `multiple` + `max` muestra el contador «2 / 3 elegidos» y no deja pasarse | `<select>`, casillas `<input type="checkbox">`, `<input type="radio">` |
| Un número (niveles, puntuaciones, PG)                                                                                 | `app-stepper` (`shared/wizard/stepper.ts`): − n +                                                                                        | `<input type="number">`, `<select>` de números                         |
| La misma elección repetida muchas veces en una pantalla (método de PG de cada nivel)                                  | `app-choice compact`: fila de chips                                                                                                      | `<select>`                                                             |

Solo el texto libre (nombre, carpeta, notas) usa `<input>`/`<textarea>`.

### `app-choice`

```html
<app-choice
  multiple
  [max]="2"
  [items]="skillItems()"          <!-- ChoiceItem[]: { id, name, detail?, locked?, mark?, group? } -->
  [selected]="c.choices.skills"
  [label]="'create.skills' | t: { count: 2 }"
  (picked)="setSkill($event.id, $event.on)"
/>
```

- `name` y `detail` ya traducidos (construye los `ChoiceItem` en un `computed` o método del
  componente con `i18n.t(...)`, `term(...)` o `dataText`).
- `locked: true` + `mark` para lo que viene dado y no se puede cambiar (habilidad del trasfondo).
- Elección única: sin `multiple`; un toque elige; todas las opciones siguen a la vista.
- Para «ninguna/automático» añade un `ChoiceItem` con `id: ''`.
- **Alineación**: la opción lleva el círculo en una columna fija a la izquierda y el texto alineado
  a la izquierda (nunca centrado), para que los círculos de una columna queden en vertical.
- **Habilidades**: toda lista de habilidades pone `group: SKILL_ABILITY[id]` (`core/rules/tables.ts`,
  no duplicar la relación): `app-choice` pinta un encabezado por característica (Fuerza, Destreza,
  Inteligencia, Sabiduría, Carisma) en el orden FUE-DES-CON-INT-SAB-CAR, con buscador común si hay
  8 o más. `group` también admite texto libre (sale tras las características); los items sin
  grupo van al final, bajo `otherLabel` (p. ej. «Herramientas» en una lista mixta habilidad/herramienta).
  No pongas la abreviatura de la característica en `detail`: ya la dice el encabezado.
- **Pocas opciones (2 a 4)**: tarjetas grandes con el `detail` visible, todas en **una sola fila** con
  columnas iguales (2 o 3 opciones, también en móvil de 390 px; 4 en fila si caben, si no 2x2) que
  crecen en alto para llenar la pantalla. Se activa solo; no hace falta marcar nada. Si hay una
  explicación útil en los datos o en i18n, pásala como `detail`; si no la hay, no la inventes.

### Contadores

Cuando hay que elegir N: el contador lo pone `app-choice` (`max`). En `app-picker multiple`
(conjuros, opciones) un `<p class="count">n / N</p>` encima, con `.todo` si faltan e `.issue` si
sobran.
