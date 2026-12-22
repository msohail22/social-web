const MAX_SIDE = 1600

/** Shrinks large photos before upload. Re-encoding also drops camera metadata such as location. */
export async function compressImage(file: File): Promise<Blob> {
  // Redrawing a GIF would lose its animation.
  if (file.type === 'image/gif') return file

  const image = await createImageBitmap(file).catch(() => {
    throw new Error(`Could not read ${file.name}.`)
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85))
  if (!blob) throw new Error(`Could not process ${file.name}.`)
  return blob
}
