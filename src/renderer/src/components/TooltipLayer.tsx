import { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'

interface TipState {
  label: string
  /** Centro horizontal del elemento que lo dispara. */
  centerX: number
  anchorTop: number
  anchorBottom: number
  /** Dónde estaba el puntero al momento de abrirse. */
  pointerY: number
}

const OPEN_DELAY_MS = 380
const EXIT_MS = 160
/** Aire entre el tooltip y lo que lo despeja. */
const GAP_PX = 8
/** Margen mínimo contra los bordes de la ventana. */
const EDGE_PX = 6
/**
 * Cuánto baja el dibujo del cursor por debajo de su punto activo.
 *
 * El tooltip tiene que despejar LA MANITO, no el elemento. Suena a lo mismo pero
 * no lo es: un botón alto (los de ntermx ocupan toda la titlebar) ya termina por
 * debajo del cursor, así que alcanza con separarse de su borde. Los puntitos de
 * acá miden 12px y su borde inferior queda por ENCIMA de la manito — separarse de
 * él dejaba el tooltip tapado por el propio cursor.
 */
const CURSOR_PX = 18

/**
 * El tooltip de NTX. Se monta una sola vez y atiende a todo el árbol.
 *
 * El `title=` nativo queda descartado por tres motivos: es amarillo del sistema,
 * tarda casi un segundo y no se puede estilar ni animar. Este va por delegación
 * de eventos sobre `[data-tip]`, así que cualquier elemento se vuelve tooltipeable
 * agregando el atributo, sin envolverlo en nada.
 */
export function TooltipLayer(): JSX.Element | null {
  const [tip, setTip] = useState<TipState | null>(null)
  const [open, setOpen] = useState(false)
  const openTimer = useRef<number | null>(null)
  const unmountTimer = useRef<number | null>(null)
  const pointer = useRef({ x: 0, y: 0 })
  const node = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const cancelTimers = (): void => {
      if (openTimer.current !== null) window.clearTimeout(openTimer.current)
      if (unmountTimer.current !== null) window.clearTimeout(unmountTimer.current)
      openTimer.current = null
      unmountTimer.current = null
    }

    // Lo que dispara el tooltip se puede ir con el puntero quieto encima (un
    // modal que se cierra, una pestaña que se pliega), y un nodo que sale del
    // DOM no avisa con un mouseout: el tooltip quedaba flotando solo. Se lo mira
    // únicamente mientras hay uno abierto o por abrir.
    let anchor: HTMLElement | null = null
    // Si el que se ve es el de `anchor`: mientras corre la demora, el montado
    // todavía puede ser el anterior.
    let showing = false
    const watcher = new MutationObserver(() => {
      const label = anchor?.dataset.tip
      if (!anchor?.isConnected || !label || anchor.closest('[data-closing="true"]')) hide()
      else if (showing) setTip((shown) => (shown && shown.label !== label ? { ...shown, label } : shown))
    })
    const watch = (target: HTMLElement): void => {
      watcher.disconnect()
      anchor = target
      showing = false
      watcher.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-closing', 'data-tip']
      })
    }

    const hide = (): void => {
      watcher.disconnect()
      anchor = null
      cancelTimers()
      setOpen(false)
      // Se desmonta recién cuando terminó el fade de salida. Sacarlo ya lo haría
      // desaparecer de un frame al otro.
      unmountTimer.current = window.setTimeout(() => setTip(null), EXIT_MS)
    }

    // El puntero se sigue en vivo: entre que entrás al elemento y que vence la
    // demora podés haberte movido, y el tooltip tiene que despejar dónde está la
    // manito AHORA, no dónde entró.
    const onMove = (event: MouseEvent): void => {
      pointer.current = { x: event.clientX, y: event.clientY }
    }

    // mouseover y mouseout burbujean: pasar del botón al svg de adentro dispara
    // un out del botón y un over del ícono. Sin filtrarlos, el tooltip se apagaba
    // y volvía 380 ms después con sólo mover un poco el mouse sobre el botón.
    const tipOf = (node: EventTarget | null): HTMLElement | null =>
      node instanceof Element ? node.closest<HTMLElement>('[data-tip]') : null

    const onOver = (event: MouseEvent): void => {
      const target = tipOf(event.target)
      if (!target?.dataset.tip || target.closest('[data-closing="true"]')) return
      // Viene de adentro del mismo elemento: no es una entrada nueva.
      if (tipOf(event.relatedTarget) === target) return

      cancelTimers()
      watch(target)
      openTimer.current = window.setTimeout(() => {
        showing = true
        const box = target.getBoundingClientRect()
        setTip({
          label: target.dataset.tip ?? '',
          centerX: box.left + box.width / 2,
          anchorTop: box.top,
          anchorBottom: box.bottom,
          pointerY: pointer.current.y
        })
      }, OPEN_DELAY_MS)
    }

    const onOut = (event: MouseEvent): void => {
      const from = tipOf(event.target)
      // Va a un hijo del mismo elemento: el puntero sigue encima.
      if (from && tipOf(event.relatedTarget) !== from) hide()
    }

    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseover', onOver)
    document.addEventListener('mouseout', onOut)
    // Un click o perder el foco dejan el tooltip flotando sobre algo que ya no
    // está. En captura: los modales frenan el mousedown para no cerrarse solos, y
    // burbujeando no llegaba hasta acá.
    document.addEventListener('mousedown', hide, true)
    window.addEventListener('blur', hide)

    return () => {
      watcher.disconnect()
      cancelTimers()
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseover', onOver)
      document.removeEventListener('mouseout', onOut)
      document.removeEventListener('mousedown', hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  // Posicionar y recién después abrir. Las dos cosas van juntas a propósito: si
  // montara ya con data-open, el navegador no vería un CAMBIO de opacidad y no
  // habría transición — el tooltip aparecería de golpe.
  useLayoutEffect(() => {
    const el = node.current
    if (!el || !tip) return

    const { width, height } = el.getBoundingClientRect()

    // Centrado en el elemento, pero sin salirse de la ventana.
    const left = Math.max(
      EDGE_PX,
      Math.min(tip.centerX - width / 2, window.innerWidth - width - EDGE_PX)
    )

    // Debajo del elemento Y debajo de la manito: mandá el que quede más abajo.
    let top = Math.max(tip.anchorBottom, tip.pointerY + CURSOR_PX) + GAP_PX
    let above = false
    // Si no entra abajo (por ejemplo el de la ruta, que vive en la status bar),
    // se da vuelta y va arriba del elemento.
    if (top + height > window.innerHeight - EDGE_PX) {
      top = tip.anchorTop - height - GAP_PX
      above = true
    }

    el.style.left = `${left}px`
    el.style.top = `${top}px`
    el.dataset.above = String(above)

    const frame = requestAnimationFrame(() => setOpen(true))
    return () => cancelAnimationFrame(frame)
  }, [tip])

  if (!tip) return null

  return (
    <div ref={node} className="ntx-tooltip" data-open={open} role="tooltip">
      {tip.label}
    </div>
  )
}
