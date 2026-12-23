const MAX_SIDE = 1600

/** Re-encoding strips camera metadata; animated GIFs are preserved unchanged. */
export async function compressImage(file: File): Promise<Blob> {
  if (file.type === 'image/gif') return file
  const image = await createImageBitmap(file).catch(() => {
    throw new Error(`Could not read ${file.name}.`)
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const context = canvas.getContext('2d')
  if (!context) {
    image.close()
    throw new Error('Your browser could not prepare this image.')
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85))
  if (!blob) throw new Error(`Could not process ${file.name}.`)
  return blob
}
