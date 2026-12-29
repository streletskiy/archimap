const sharp: typeof import('sharp') = require('sharp');
const { BuildingListError } = require('./validation');

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PIXELS = 64_000_000;

// Handle only this route as binary, after authentication. Leave the global JSON limit intact.
async function readUpload(req): Promise<Buffer> {
  if (req.body !== undefined) throw new BuildingListError('PHOTO_FORMAT');
  if (Number(req.headers['content-length']) > MAX_BYTES) throw new BuildingListError('PHOTO_SIZE');
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > MAX_BYTES) {
        req.resume();
        throw new BuildingListError('PHOTO_SIZE');
      }
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof BuildingListError) throw error;
    throw new BuildingListError('INVALID');
  }
  if (!size) throw new BuildingListError('PHOTO_FORMAT');
  return Buffer.concat(chunks, size);
}

function hasRasterSignature(input: Buffer) {
  const magic = input.toString('latin1', 0, 12);
  return (
    magic.startsWith('\xff\xd8\xff') ||
    magic.startsWith('\x89PNG\r\n\x1a\n') ||
    magic.startsWith('GIF87a') ||
    magic.startsWith('GIF89a') ||
    magic.startsWith('II\x2a\0') ||
    magic.startsWith('MM\0\x2a') ||
    (magic.startsWith('RIFF') && magic.endsWith('WEBP')) ||
    magic.slice(4, 8) === 'ftyp'
  );
}

async function normalizePhoto(input: Buffer) {
  if (!hasRasterSignature(input)) throw new BuildingListError('PHOTO_FORMAT');
  try {
    const source = sharp(input, { limitInputPixels: MAX_PIXELS, pages: 1 });
    const metadata = await source.metadata();
    if (!['jpeg', 'png', 'webp', 'gif', 'heif', 'tiff'].includes(metadata.format)) {
      throw new BuildingListError('PHOTO_FORMAT');
    }
    // Honor EXIF orientation once, remove GPS/EXIF, flatten animated inputs to one still.
    const image = await source
      .autoOrient()
      .resize(2560, 2560, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
    const thumbnail = await sharp(image)
      .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return { image, thumbnail };
  } catch (error) {
    if (/pixel limit/i.test(error.message)) throw new BuildingListError('PHOTO_SIZE');
    throw new BuildingListError('PHOTO_FORMAT');
  }
}

module.exports = { readUpload, normalizePhoto };
