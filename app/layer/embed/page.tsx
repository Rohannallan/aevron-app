import type { Metadata } from 'next'
import LayerEmbed from './LayerEmbed'

export const metadata: Metadata = {
  title: 'Aevron',
  robots: { index: false, follow: false },
}

export default function LayerEmbedPage() {
  return <LayerEmbed />
}
