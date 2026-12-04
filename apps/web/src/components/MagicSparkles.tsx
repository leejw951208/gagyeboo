import { useEffect, useRef } from 'react'

// 반짝이 모양과 색. 별·하트를 분홍·보라·하늘·노랑으로 섞는다
const GLYPHS = ['✦', '✧', '★', '♥']
const COLORS = ['#ff4fb8', '#a274ff', '#3fb0ff', '#ffbb00']
// 마우스가 이만큼 움직이고 이만큼 시간이 지나야 하나를 더 띄운다
const MIN_GAP_PX = 10
const MIN_GAP_MS = 24
// 한꺼번에 떠 있는 반짝이 수의 상한
const MAX_LIVE = 60

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!
}

function between(min: number, max: number): number {
  return min + Math.random() * (max - min)
}

/**
 * 마우스를 움직이면 지나간 자리에 별·하트 반짝이가 피었다가 흩어지며 사라진다.
 * 터치·펜에는 띄우지 않고, 기기에서 동작 줄이기를 켰으면 띄우지 않는다.
 * 클릭을 가로채지 않도록 반짝이 층은 포인터 이벤트를 받지 않는다.
 */
export function MagicSparkles() {
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    // 시트(모달 dialog)는 맨 위 층에 올라가므로 반짝이 층도 popover로 맨 위 층에 둔다.
    // popover가 없는 브라우저에서는 z-index로 띄우고, 시트 위에는 보이지 않는다
    const canPopover = typeof layer.showPopover === 'function'
    if (canPopover && !layer.matches(':popover-open')) layer.showPopover()

    // 맨 위 층은 나중에 올라간 것이 위에 그려진다. 새 시트가 열리면 반짝이 층을 다시 그 위로 올린다
    let raisedOver = new Set<Element>()
    function raiseOverNewSheets() {
      if (!canPopover || !layer) return
      const modals = new Set(document.querySelectorAll('dialog:modal'))
      if ([...modals].some((dialog) => !raisedOver.has(dialog))) {
        layer.hidePopover()
        layer.showPopover()
      }
      raisedOver = modals
    }

    function spawn(x: number, y: number) {
      if (!layer) return
      const sparkle = document.createElement('span')
      sparkle.className = 'sparkle'
      sparkle.textContent = pick(GLYPHS)
      sparkle.style.left = `${x}px`
      sparkle.style.top = `${y}px`
      sparkle.style.color = pick(COLORS)
      sparkle.style.fontSize = `${Math.round(between(14, 26))}px`
      layer.append(sparkle)

      // 톡 피었다가 아래로 흩어지며 돌고, 끝에서 사라진다
      const dx = between(-28, 28)
      const dy = between(20, 56)
      const spin = between(-180, 180)
      const move = (ratio: number) =>
        `translate(calc(-50% + ${dx * ratio}px), calc(-50% + ${dy * ratio}px))`
      const animation = sparkle.animate(
        [
          { transform: `${move(0)} scale(0.4) rotate(0deg)`, opacity: 1 },
          { transform: `${move(0.15)} scale(1.15) rotate(${spin * 0.25}deg)`, opacity: 1, offset: 0.2 },
          { transform: `${move(0.6)} scale(0.9) rotate(${spin * 0.6}deg)`, opacity: 1, offset: 0.6 },
          { transform: `${move(1)} scale(0.4) rotate(${spin}deg)`, opacity: 0 },
        ],
        { duration: between(800, 1200), easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' },
      )
      animation.onfinish = () => sparkle.remove()
    }

    let last = { x: 0, y: 0, t: -Infinity }
    function onPointerMove(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || reduceMotion.matches) return
      const { clientX: x, clientY: y, timeStamp: t } = event
      if (t - last.t < MIN_GAP_MS || Math.hypot(x - last.x, y - last.y) < MIN_GAP_PX) return
      last = { x, y, t }
      if (!layer || layer.childElementCount >= MAX_LIVE) return
      raiseOverNewSheets()
      spawn(x, y)
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      layer.replaceChildren()
      if (canPopover && layer.matches(':popover-open')) layer.hidePopover()
    }
  }, [])

  return <div ref={layerRef} className="sparkles" popover="manual" aria-hidden="true" />
}
