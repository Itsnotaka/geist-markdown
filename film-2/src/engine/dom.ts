import type gsap from 'gsap'

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text !== undefined) node.textContent = text
  parent?.appendChild(node)
  return node
}

/** Splits `text` into inline-block word spans inside `node` (spaces kept between them), for word-by-word moves. */
export function splitWords(node: HTMLElement, text: string): HTMLElement[] {
  node.textContent = ''
  const words = text.split(' ')
  return words.map((w, i) => {
    const span = el('span', 'word', node, w)
    span.style.display = 'inline-block'
    if (i < words.length - 1) node.appendChild(document.createTextNode(' '))
    return span
  })
}

/** Deterministic PRNG (mulberry32): never use Math.random in scenes, renders must be repeatable. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Visibility on the timeline. 'inherit', never 'visible', so nothing shows through a hidden scene. */
export const show = (tl: gsap.core.Timeline, target: gsap.TweenTarget, at: number) => tl.set(target, { visibility: 'inherit' }, at)
export const hide = (tl: gsap.core.Timeline, target: gsap.TweenTarget, at: number) => tl.set(target, { visibility: 'hidden' }, at)
