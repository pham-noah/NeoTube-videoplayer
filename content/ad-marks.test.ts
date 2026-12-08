import { describe, expect, it } from 'bun:test'
import { markAddedNode, markAds } from './ad-marks'

/*
 * ad-marks only ever asks its tree four questions -- matches, closest,
 * querySelector and querySelectorAll -- so the fake below answers exactly those
 * for tag names and `.class` selectors. The repo has no DOM library to borrow,
 * and the logic under test is the marking, not the engine.
 */
class FakeElement {
  readonly classes = new Set<string>()
  parent: FakeElement | null = null
  children: FakeElement[] = []

  constructor(readonly tagName: string, ...children: FakeElement[]) {
    for (const child of children) this.append(child)
  }

  get localName() {
    return this.tagName.toLowerCase()
  }

  get attrs() {
    return this.attributeMap
  }

  private attributeMap = new Map<string, string>()

  append(child: FakeElement) {
    child.parent = this
    this.children.push(child)
    return child
  }

  hasAttribute(name: string) {
    return this.attributeMap.has(name)
  }

  toggleAttribute(name: string, force?: boolean) {
    const next = force ?? !this.attributeMap.has(name)
    if (next) this.attributeMap.set(name, '')
    else this.attributeMap.delete(name)
    return next
  }

  descendants(): FakeElement[] {
    return this.children.flatMap((child) => [child, ...child.descendants()])
  }

  matches(selector: string) {
    return selector.split(',').some((part) => {
      const value = part.trim()
      if (!value) return false
      if (value.startsWith('.')) return this.classes.has(value.slice(1))
      return this.localName === value.toLowerCase()
    })
  }

  closest(selector: string): FakeElement | null {
    let node: FakeElement | null = this
    while (node) {
      if (node.matches(selector)) return node
      node = node.parent
    }
    return null
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.descendants().filter((node) => node.matches(selector))
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null
  }
}

const root = (...children: FakeElement[]) => new FakeElement('body', ...children)

describe('ad marks', () => {
  it('hides a card whose ad renders inside it', () => {
    const card = new FakeElement('ytd-rich-item-renderer', new FakeElement('ytd-ad-slot-renderer'))
    markAds(root(card) as unknown as ParentNode)
    expect(card.hasAttribute('data-nou-ad')).toBe(true)
  })

  it('leaves a card alone when nothing ad-shaped is inside it', () => {
    const card = new FakeElement('ytd-rich-item-renderer', new FakeElement('ytd-thumbnail'))
    markAds(root(card) as unknown as ParentNode)
    expect(card.hasAttribute('data-nou-ad')).toBe(false)
  })

  it('marks a card that arrives with its ad already in place', () => {
    const card = new FakeElement('ytm-rich-item-renderer', new FakeElement('ad-slot-renderer'))
    markAddedNode(card as unknown as Element)
    expect(card.hasAttribute('data-nou-ad')).toBe(true)
  })

  it('marks the card when the ad slot renders into it later', () => {
    const card = new FakeElement('ytd-rich-item-renderer')
    markAddedNode(card as unknown as Element)
    expect(card.hasAttribute('data-nou-ad')).toBe(false)

    markAddedNode(card.append(new FakeElement('ytd-in-feed-ad-layout-renderer')) as unknown as Element)
    expect(card.hasAttribute('data-nou-ad')).toBe(true)
  })

  it('marks a card nested inside a batch of added nodes', () => {
    const card = new FakeElement('ytd-item-section-renderer', new FakeElement('ad-slot-renderer'))
    const shell = new FakeElement('div', card)
    markAddedNode(shell as unknown as Element)
    expect(card.hasAttribute('data-nou-ad')).toBe(true)
  })

  it('unmarks a card whose ad went away when it is scanned again', () => {
    const ad = new FakeElement('ad-slot-renderer')
    const card = new FakeElement('ytd-rich-item-renderer', ad)
    markAds(root(card) as unknown as ParentNode)
    expect(card.hasAttribute('data-nou-ad')).toBe(true)

    card.children = []
    markAds(root(card) as unknown as ParentNode)
    expect(card.hasAttribute('data-nou-ad')).toBe(false)
  })
})
