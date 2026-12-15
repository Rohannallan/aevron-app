type Props = {
  data: Record<string, unknown> | Record<string, unknown>[]
}

/** Inline JSON-LD for search engines (Organization, WebSite, WebApplication, etc.). */
export default function JsonLd({ data }: Props) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  )
}
