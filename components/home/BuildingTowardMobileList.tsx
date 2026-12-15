'use client'

import { useState } from 'react'
import { BUILDING_TOWARD_ELEMENTS, BUILDING_TOWARD_EXPLANATIONS } from './constants'

/** Mobile-only accordion for the six Building Toward dimensions. */
export default function BuildingTowardMobileList() {
  const [expanded, setExpanded] = useState<string | null>(null)

  return (
    <ul className="home-building-mobile-list">
      {BUILDING_TOWARD_ELEMENTS.map((label) => {
        const isOpen = expanded === label
        return (
          <li key={label} className="home-building-mobile-list__item">
            <button
              type="button"
              className="home-building-mobile-list__trigger"
              aria-expanded={isOpen}
              onClick={() => setExpanded(isOpen ? null : label)}
            >
              <span className="home-building-mobile-list__label">{label}</span>
              <span aria-hidden className="home-building-mobile-list__chevron">
                {isOpen ? '▾' : '▸'}
              </span>
            </button>
            {isOpen ? (
              <p className="home-building-mobile-list__explanation">
                {BUILDING_TOWARD_EXPLANATIONS[label]}
              </p>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
