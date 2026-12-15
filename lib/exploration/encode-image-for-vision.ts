'use client'

const MAX_EDGE = 1568
const JPEG_QUALITY = 0.78
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])

export type EncodedVisionImage = {
  mime_type: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'
  image_base64: string
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not decode image'))
    }
    image.src = url
  })
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Could not encode image'))
        else resolve(blob)
      },
      'image/jpeg',
      JPEG_QUALITY
    )
  })
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error('Could not read image'))
    reader.readAsDataURL(blob)
  })
}

/** Downscale a photo for Explorer vision. Returns null if the browser cannot paint it. */
export async function encodeImageForVision(file: File): Promise<EncodedVisionImage | null> {
  if (typeof document === 'undefined') return null
  const type = file.type || ''
  if (!ALLOWED.has(type) && !/\.(jpe?g|png|gif|webp)$/i.test(file.name)) return null

  try {
    const image = await loadImageElement(file)
    const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height, 1))
    const width = Math.max(1, Math.round(image.width * scale))
    const height = Math.max(1, Math.round(image.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(image, 0, 0, width, height)
    const blob = await canvasToJpeg(canvas)
    const image_base64 = await blobToBase64(blob)
    if (!image_base64) return null
    return { mime_type: 'image/jpeg', image_base64 }
  } catch {
    return null
  }
}
