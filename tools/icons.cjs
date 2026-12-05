const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const logoPath = path.join(__dirname, 'volition-logo.jpg');
const fallbackSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="#000"/><path d="M31 38h17.2l15.8 36.8L79.8 38H97L71.2 94H56.8L31 38z" fill="#fff"/></svg>';

async function main() {
  const iconsDir = path.join(__dirname, '../extension/icons');
  fs.mkdirSync(iconsDir, { recursive: true });
  const hasLogo = fs.existsSync(logoPath);
  for (const size of [16, 32, 48, 128]) {
    const out = path.join(iconsDir, `${size}.png`);
    if (hasLogo) {
      const r = Math.round(size * 0.22);
      const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" fill="#fff"/></svg>`);
      await sharp(logoPath)
        .resize(size, size, { fit: 'cover' })
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toFile(out);
    } else {
      await sharp(Buffer.from(fallbackSvg)).resize(size, size).png().toFile(out);
    }
  }
  console.log('Generated four Volition extension icons.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
