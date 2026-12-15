'use client'

import ImportSection from '../ImportSection'
import { panelTitle } from '../settings-styles'

export default function ImportPanel() {
  return (
    <section>
      <h1 style={panelTitle}>Import</h1>
      <ImportSection embedded defaultExpanded />
    </section>
  )
}
