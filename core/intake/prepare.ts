import sharp from 'sharp';

export interface ImageMetadata {
  width: number;
  height: number;
}

export async function inspectImage(buffer: Buffer): Promise<ImageMetadata> {
  const meta = await sharp(buffer).metadata();
  return {
    width: meta.width ?? 0,
    height: meta.height ?? 0,
  };
}

export async function createThumbnail(buffer: Buffer, maxWidth = 640): Promise<Buffer> {
  return sharp(buffer)
    .rotate()
    .resize({ width: maxWidth, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

export async function prepareImageForModel(
  buffer: Buffer,
  maxSide = 1600,
): Promise<{ data: Buffer; mimeType: string }> {
  const out = await sharp(buffer)
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: 88 })
    .toBuffer();
  return { data: out, mimeType: 'image/jpeg' };
}

/**
 * Prepare a visual reference image before sending it to an image generation provider.
 * Preserves alpha transparency (PNG) for brand logos and IP characters while keeping
 * payload dimensions/size well within provider limits.
 */
export async function prepareReferenceImageForModel(
  buffer: Buffer,
  mimeType: string,
  role: 'space' | 'brand_ip' | 'brand_logo',
  maxSide = 1600,
): Promise<{ data: Buffer; mimeType: string }> {
  const meta = await sharp(buffer).metadata();
  const longestSide = Math.max(meta.width ?? 0, meta.height ?? 0);
  const needsResize = longestSide > maxSide || buffer.length > 4 * 1024 * 1024;
  const preserveTransparency = role === 'brand_logo' || role === 'brand_ip';

  if (!needsResize && (mimeType === 'image/png' || mimeType === 'image/jpeg' || mimeType === 'image/webp')) {
    return { data: buffer, mimeType };
  }

  const pipeline = sharp(buffer)
    .rotate()
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true });

  if (preserveTransparency || meta.hasAlpha) {
    const out = await pipeline.png({ compressionLevel: 8 }).toBuffer();
    return { data: out, mimeType: 'image/png' };
  }

  const out = await pipeline.jpeg({ quality: 90 }).toBuffer();
  return { data: out, mimeType: 'image/jpeg' };
}

/**
 * When a project has more than 6 analysis images, pack excess images into
 * readable 2x2 contact sheets so multimodal LLMs stay within token & image caps
 * while seeing every source image.
 */
export async function prepareAnalysisImages(
  images: Array<{ name: string; buffer: Buffer }>,
  maxDirectImages = 6,
): Promise<Array<{ mimeType: string; data: Buffer; label: string }>> {
  if (images.length <= maxDirectImages) {
    return Promise.all(
      images.map(async (item) => {
        const prepared = await prepareImageForModel(item.buffer, 1440);
        return { ...prepared, label: item.name };
      }),
    );
  }

  const direct = await Promise.all(
    images.slice(0, 4).map(async (item) => {
      const prepared = await prepareImageForModel(item.buffer, 1440);
      return { ...prepared, label: item.name };
    }),
  );

  const rest = images.slice(4);
  const sheets: Array<{ mimeType: string; data: Buffer; label: string }> = [];
  const tileSize = 960;
  const gap = 20;

  for (let offset = 0; offset < rest.length && sheets.length < 6; offset += 4) {
    const batch = rest.slice(offset, offset + 4);
    const cols = batch.length === 1 ? 1 : 2;
    const rows = batch.length <= 2 ? 1 : 2;
    const canvasW = cols * tileSize + (cols + 1) * gap;
    const canvasH = rows * tileSize + (rows + 1) * gap;

    const composites = await Promise.all(
      batch.map(async (item, idx) => {
        const resized = await sharp(item.buffer)
          .rotate()
          .resize({ width: tileSize, height: tileSize, fit: 'inside', withoutEnlargement: true })
          .flatten({ background: { r: 255, g: 255, b: 255 } })
          .jpeg({ quality: 88 })
          .toBuffer();
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        return {
          input: resized,
          left: gap + col * (tileSize + gap),
          top: gap + row * (tileSize + gap),
        };
      }),
    );

    const sheetBuf = await sharp({
      create: {
        width: canvasW,
        height: canvasH,
        channels: 3,
        background: { r: 245, g: 243, b: 239 },
      },
    })
      .composite(composites)
      .jpeg({ quality: 88 })
      .toBuffer();

    sheets.push({
      mimeType: 'image/jpeg',
      data: sheetBuf,
      label: `contact-sheet-${sheets.length + 1} (${batch.map((b) => b.name).join(', ')})`,
    });
  }

  return [...direct, ...sheets];
}
