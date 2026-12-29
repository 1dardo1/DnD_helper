---
name: disenar-ui
description: Criterios de diseño para crear o rediseñar pantallas de D&D Helper que se usan en partida (ficha de personaje, combate, mesa del DM) - jerarquía, uso con el pulgar, densidad, estados, accesibilidad y crítica con capturas. Úsala antes de diseñar o rediseñar una pantalla y para revisar el resultado.
---

# Diseñar pantallas de D&D Helper

Son pantallas de **operar**, no de convencer: alguien en una mesa, con el móvil en una mano, poca
luz y su turno corriendo. La ambición se nota en precisión y contención; los patrones conocidos
ganan a los originales. Se conserva la identidad de diario de aventurero medieval: rediseñar aquí
es cambiar estructura y jerarquía, no el mundo visual. Para levantar y ver la app: skill `probar-ui`.

## 1. Antes de tocar código

Escribe en pocas líneas (y revísalo contra la petición):

- **Tarea principal** de la pantalla y su recorrido, contado en toques y scroll.
- Qué se usa cada turno, qué alguna vez por sesión y qué casi nunca. Ese orden manda en la página.
- Qué va junto, qué manda y qué acompaña, y qué cambia entre móvil, tablet y escritorio.
- Boceto ASCII de la vista móvil.
- **Un** elemento memorable; todo lo demás, callado.

## 2. Estructura

- Agrupa por proximidad antes que con cajas. Nada de tarjetas dentro de tarjetas ni de cortar todo
  en tarjetas iguales: solo lo equivalente se repite.
- Ritmo: poco espacio dentro del grupo, más entre grupos, con la escala de espaciado existente.
- Un dato se dice una vez por pantalla. Si está en la barra fija, no se repite debajo.
- Simplificar es quitar obstáculos, no funciones: lo raro va tras una entrada clara (desplegable,
  menú), nunca desaparece, y lo imprescindible no se esconde en móvil.
- Bordes, filetes y adornos significan algo o se quitan. El color de acento, para lo accionable o
  el estado; nunca solo color: acompáñalo de icono o texto.
- Pocos tamaños de letra y con contraste claro entre ellos. Cifras en `tabular-nums`.

## 3. Móvil y táctil

- Objetivos de 44x44 px como mínimo, separados unos 8 px, aunque el dibujo sea menor.
- Lo frecuente, al alcance del pulgar (mitad inferior). Los paneles, desde abajo.
- Nada depende de `hover` ni solo de un gesto: siempre hay un toque y un camino con teclado.
- Los elementos fijos respetan `env(safe-area-inset-*)`, no se apilan sin control y no tapan
  contenido ni el foco. `dvh` en vez de `vh`.
- `touch-action: manipulation` en controles; `overscroll-behavior: contain` en diálogos y paneles.
- Cuerpo de texto de 16 px; menor solo en etiquetas secundarias.
- Tablet: dos columnas o lista + detalle, no el móvil estirado. Prueba también 320 px de ancho.

## 4. Estados y respuesta

- Cada control tiene reposo, pulsado, foco visible (`:focus-visible`), desactivado y, si guarda,
  progreso. Todo toque que gasta algo muestra al momento qué cambió.
- Lo destructivo o difícil de recuperar se confirma o se puede deshacer; en mitad de un turno,
  mejor deshacer que preguntar.
- Que nada salte: reserva sitio para contadores, avisos y chips.
- Vacíos y errores dicen qué hacer. Los textos largos (nombres, español) se parten o se recortan
  bien: `min-width: 0` en hijos flex.
- Animación solo para explicar un cambio, con `transform`/`opacity`, nunca `transition: all`, y
  respetando `prefers-reduced-motion`.

## 5. Accesibilidad y textos

- `<button>` para acciones, `<a>` para navegar; `aria-label` en botones de solo icono;
  `aria-live="polite"` en avisos; encabezados en orden; etiqueta en cada campo.
- Contraste 4,5:1 en texto normal, en claro **y** en oscuro.
- El botón dice lo que hace ("Gastar espacio", no "Aceptar") y se llama igual en todo el recorrido.
  Voz activa, sin relleno, mayúscula solo inicial en español.

## 6. Crítica antes de dar por terminado

Con capturas de 390x844, 820x1180 y 1280x800, claro y oscuro:

1. **Entrecierra los ojos**: ¿se distinguen lo principal, lo secundario y los grupos, en ese orden?
2. Repite la tarea principal y compara toques y scroll con el diseño anterior.
3. Extremos: personaje de nivel 20 lanzador, nivel 1 sin conjuros, nombre larguísimo, 0 PG.
4. Teclado: el orden del foco coincide con el visual.
5. Clasifica lo encontrado: impide la tarea > la dificulta > molesta > pulido. Los dos primeros se
   arreglan siempre.
6. Quita un adorno.

Una captura verifica la composición, no un gesto: di qué se probó emulado y qué queda sin probar.

---

Criterios destilados y adaptados (diciembre de 2026) de: `anthropics/skills`
(frontend-design), `pbakaus/impeccable` (Apache 2.0: adapt, layout, distill, critique),
`vercel-labs/web-interface-guidelines` (MIT) y `nextlevelbuilder/ui-ux-pro-max-skill` (MIT). No
incluye su código ni sus scripts.
