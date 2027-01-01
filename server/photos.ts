import sharp from 'sharp'
import { RequestError } from './errors.ts'

export const photoTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream']

// Check the signature before handing any input to a decoder. In particular,
// never pass through an SVG just because its file name or MIME type says JPEG.
function imageType(data: Buffer) {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png'
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp'
  }
}

function fit(size: number) {
  return { width: size, height: size, fit: 'inside', withoutEnlargement: true } as const
}

export async function normalizePhoto(data: Buffer, contentType: string) {
  const type = imageType(data)
  if (!type || (contentType !== type && contentType !== 'application/octet-stream')) {
    throw new RequestError(400, 'Choose a valid JPEG, PNG or WebP photo.')
  }

  try {
    const source = sharp(data, { limitInputPixels: 64_000_000, failOn: 'warning' })
    const info = await source.metadata()
    if ('image/' + info.format !== type || (info.pages ?? 1) > 1) {
      throw new RequestError(400, 'Choose a still JPEG, PNG or WebP photo.')
    }
    // Apply EXIF orientation before sharp strips metadata on output.
    const image = await source.autoOrient().resize(fit(2560)).webp({ quality: 90 }).toBuffer()
    const thumbnail = await sharp(image).resize(fit(640)).webp({ quality: 82 }).toBuffer()
    return { image, thumbnail }
  } catch (error) {
    if (error instanceof RequestError) throw error
    throw new RequestError(400, 'Could not read the photo. Choose a valid image up to 64 megapixels.')
  }
}
