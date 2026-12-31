import sharp from 'sharp'

const size = 32
const frequencies = Array.from({ length: 8 }, (_, frequency) =>
  Array.from({ length: size }, (_, position) => Math.cos(Math.PI * frequency * (position + 0.5) / size)))

function lowFrequencies(pixels: Buffer) {
  const coefficients: number[] = []
  for (const vertical of frequencies) {
    const columns = new Float64Array(size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) columns[x] += pixels[y * size + x] * vertical[y]
    }
    for (const horizontal of frequencies) {
      const value = horizontal.reduce((sum, weight, x) => sum + weight * columns[x], 0)
      coefficients.push(Math.abs(value) < 1e-8 ? 0 : value)
    }
  }
  return coefficients
}

export async function perceptualHash(data: Buffer) {
  const pixels = await sharp(data, { limitInputPixels: 32_000_000 })
    .autoOrient().resize(size, size, { fit: 'fill' }).removeAlpha().greyscale().raw().toBuffer()
  const coefficients = lowFrequencies(pixels)
  const sorted = coefficients.toSorted((a, b) => a - b)
  const median = (sorted[31] + sorted[32]) / 2
  let hash = 0n
  for (const value of coefficients) hash = (hash << 1n) | BigInt(value > median)
  return hash.toString(16).padStart(16, '0')
}
