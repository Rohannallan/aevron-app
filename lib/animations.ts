import { Transition } from 'framer-motion'

const springConfig: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 30,
  mass: 0.75,
}

export const animations = {
  slideRight: {
    initial:    { x: '100%', opacity: 0 },
    animate:    { x: 0, opacity: 1 },
    exit:       { x: '100%', opacity: 0 },
    transition: springConfig,
  },
  slideLeft: {
    initial:    { x: '-100%', opacity: 0 },
    animate:    { x: 0, opacity: 1 },
    exit:       { x: '-100%', opacity: 0 },
    transition: springConfig,
  },
  dropdown: {
    initial:    { opacity: 0, scale: 0.95, y: -6 },
    animate:    { opacity: 1, scale: 1, y: 0 },
    exit:       { opacity: 0, scale: 0.95, y: -6 },
    transition: springConfig,
  },
  inlineExpand: {
    initial:    { opacity: 0, scaleY: 0.92, y: -6 },
    animate:    { opacity: 1, scaleY: 1, y: 0 },
    exit:       { opacity: 0, scaleY: 0.92, y: -6 },
    transition: springConfig,
  },
  modal: {
    initial:    { opacity: 0, scale: 0.96, y: 10 },
    animate:    { opacity: 1, scale: 1, y: 0 },
    exit:       { opacity: 0, scale: 0.96, y: 6 },
    transition: springConfig,
  },
  backdrop: {
    initial:    { opacity: 0 },
    animate:    { opacity: 1 },
    exit:       { opacity: 0 },
    transition: { duration: 0.18, ease: 'easeOut' as const },
  },
  fade: {
    initial:    { opacity: 0 },
    animate:    { opacity: 1 },
    exit:       { opacity: 0 },
    transition: { duration: 0.45, ease: [0.25, 0.1, 0.25, 1] as const },
  },
  fadeUp: {
    initial:    { opacity: 0, y: 10 },
    animate:    { opacity: 1, y: 0 },
    exit:       { opacity: 0, y: 6 },
    transition: { duration: 0.5, ease: [0.25, 0.1, 0.25, 1] as const },
  },
}
