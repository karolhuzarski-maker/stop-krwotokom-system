const artworkFiles = {
  pl: '../images/certyfikat-sks-uczestnika-ncage-2x-logo-centered.png',
  en: '../images/certyfikat-uczestnictwa-pbcs-en-ncage-gray.png'
};

// Coordinates on the two published 1654 × 1166 specimens. Both have the same
// name boxes. The English date caption and its writing line start farther left.
const dateBox = {
  pl: { left: 1022, right: 1293 },
  en: { left: 915, right: 1293 }
};

// Interpolate between clear scanlines above and below each specimen value.
// This keeps the original letterhead, underlining and two textured backgrounds.
function clearSpecimenValue(context, x, y, width, height) {
  const region = context.getImageData(x, y, width, height);
  const pixels = region.data;
  const stride = 4 * width;
  for (let row = 1; row < height - 1; row++) {
    const blend = row / (height - 1);
    for (let column = 0; column < stride; column++) {
      const top = pixels[column];
      const bottom = pixels[(height - 1) * stride + column];
      pixels[row * stride + column] = top + blend * (bottom - top);
    }
  }
  context.putImageData(region, x, y);
}

function drawInstructor(ctx, name) {
  const width = 576;
  const family = 'Arial, sans-serif';
  ctx.font = '700 32px ' + family;
  const measure = text => ctx.measureText(text).width;
  let lines = [name];
  if (measure(name) > width) {
    // Prefer a space or hyphen nearest the visual midpoint, including for
    // older profiles with several given names or compound surnames.
    const breaks = [...name.matchAll(/[\s\-‐‑]+/gu)].map(match => match.index + match[0].length);
    const middle = measure(name) / 2;
    if (breaks.length) {
      const nearest = breaks.reduce((a, b) =>
        Math.abs(measure(name.slice(0, a)) - middle) <= Math.abs(measure(name.slice(0, b)) - middle) ? a : b);
      lines = [name.slice(0, nearest).trim(), name.slice(nearest).trim()].filter(Boolean);
    }
  }
  const widest = Math.max(...lines.map(measure));
  const size = Math.min(lines.length === 1 ? 32 : 24, 32 * width / Math.max(1, widest));
  ctx.font = '700 ' + size + 'px ' + family;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1b2024';
  lines.forEach((line, i) => ctx.fillText(line, 550, 940 + (i - (lines.length - 1) / 2) * size * 1.15));
}

export async function makeArtwork(language, instructorName) {
  const photo = new Image();
  photo.src = new URL(artworkFiles[language], import.meta.url).href;
  await photo.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1654;
  canvas.height = 1166;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Nie można przygotować obrazu certyfikatu.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
  clearSpecimenValue(ctx, 535, 551, 583, 83);
  clearSpecimenValue(ctx, 425, 920, 253, 38);
  clearSpecimenValue(ctx, 951, 920, 301, 38);
  drawInstructor(ctx, instructorName);
  const date = dateBox[language];
  ctx.fillStyle = '#858b8e';
  ctx.fillRect(date.left, 963, date.right - date.left, 2);
  return canvas.toDataURL('image/jpeg', 0.97);
}

export async function makeCertificatePdf(language, instructorName, artwork) {
  // The unbranded form contains two blank, printable AcroForm widgets and a
  // Unicode font for editing Polish names, even after downloading the PDF.
  const formUrl = new URL('../vendor/participant-fields-a5.pdf', import.meta.url);
  const [, response] = await Promise.all([
    import('../vendor/pdf-lib-1.17.1.min.js'),
    fetch(formUrl)
  ]);
  if (!response.ok) throw new Error('Nie można pobrać pól formularza.');
  const doc = await window.PDFLib.PDFDocument.load(await response.arrayBuffer());
  const page = doc.getPages()[0];
  const { width, height } = page.getSize();
  const image = await doc.embedJpg(artwork);
  page.drawImage(image, { x: 0, y: 0, width, height });
  const date = dateBox[language];
  doc.getForm().getTextField('training_date').acroField.getWidgets()[0].setRectangle({
    x: date.left * width / 1654, y: height * (1 - 961 / 1166),
    width: (date.right - date.left) * width / 1654, height: 44 * height / 1166
  });
  doc.setTitle(language === 'pl' ? 'Certyfikat uczestnika SKS' : 'PBCS Certificate of Completion');
  doc.setAuthor(instructorName);
  doc.setCreator('STOP KRWOTOKOM SYSTEM');
  doc.setCreationDate(new Date());
  const bytes = await doc.save({ updateFieldAppearances: false });
  return new Blob([bytes], { type: 'application/pdf' });
}
