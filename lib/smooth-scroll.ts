export function animateScrollTo(
  container: HTMLElement,
  targetTop: number,
  duration = 880
): void {
  const start = container.scrollTop
  const change = targetTop - start
  if (Math.abs(change) < 2) return

  const startTime = performance.now()
  const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)

  const step = (now: number) => {
    const progress = Math.min((now - startTime) / duration, 1)
    container.scrollTop = start + change * easeOutCubic(progress)
    if (progress < 1) {
      requestAnimationFrame(step)
    }
  }

  requestAnimationFrame(step)
}

export function scrollElementIntoContainer(
  container: HTMLElement,
  element: Element,
  duration = 880
): void {
  const containerRect = container.getBoundingClientRect()
  const elementRect = element.getBoundingClientRect()
  const targetTop =
    container.scrollTop +
    (elementRect.top - containerRect.top) -
    containerRect.height / 2 +
    elementRect.height / 2

  animateScrollTo(container, Math.max(0, targetTop), duration)
}

export function pulseElement(element: HTMLElement): void {
  element.animate(
    [
      {
        backgroundColor: 'rgba(139, 92, 246, 0)',
        boxShadow: '0 0 0 0 rgba(139, 92, 246, 0)',
      },
      {
        backgroundColor: 'rgba(139, 92, 246, 0.1)',
        boxShadow: '0 0 0 1px rgba(139, 92, 246, 0.28)',
      },
      {
        backgroundColor: 'rgba(139, 92, 246, 0)',
        boxShadow: '0 0 0 0 rgba(139, 92, 246, 0)',
      },
    ],
    {
      duration: 1700,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    }
  )
}
