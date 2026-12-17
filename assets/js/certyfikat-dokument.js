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

// Keep the full name between the printed caption and the instructor number.
function nameLines(ctx, name, width) {
  const lines = [];
  let line = '';
  for (const word of name.split(/\s+/u)) {
    const candidate = line ? line + ' ' + word : word;
    if (ctx.measureText(candidate).width <= width) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const letter of word) {
      if (line && ctx.measureText(line + letter).width > width) {
        lines.push(line);
        line = '';
      }
      line += letter;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawInstructor(ctx, instructor) {
  const width = 526;
  const centerX = 550;
  const top = 915;
  const bottom = 959;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#1b2024';
  const name = instructor.name.normalize('NFC');
  for (let size = 32; size >= 1; size--) {
    ctx.font = '700 ' + size + 'px Arial, sans-serif';
    const lines = nameLines(ctx, name, width);
    const metrics = lines.map(line => ctx.measureText(line));
    const ascent = Math.max(...metrics.map(m => m.actualBoundingBoxAscent));
    const descent = Math.max(...metrics.map(m => m.actualBoundingBoxDescent));
    const step = size * 1.15;
    const height = ascent + descent + step * (lines.length - 1);
    if (height > bottom - top) continue;
    const baseline = top + (bottom - top - height) / 2 + ascent;
    lines.forEach((line, i) => ctx.fillText(line, centerX, baseline + i * step));
    break;
  }
  ctx.font = '600 23px Arial, sans-serif';
  const id = instructor.id;
  const size = Math.min(23, 23 * width / Math.max(1, ctx.measureText(id).width));
  ctx.font = '600 ' + size + 'px Arial, sans-serif';
  ctx.fillText(id, centerX, 982);
}

async function loadLayer(element) {
  const image = new Image();
  image.src = new URL(element.getAttribute('href'), document.baseURI).href;
  await image.decode();
  return image;
}

export async function makeArtwork(language, instructor) {
  const specimen = document.getElementById('sk-certificate-specimen-' + language);
  const [photo, courseText] = await Promise.all(Array.from(specimen.querySelectorAll('image'), loadLayer));
  const canvas = document.createElement('canvas');
  canvas.width = 1654;
  canvas.height = 1166;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Nie można przygotować obrazu certyfikatu.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
  if (language === 'en') {
    // Reconstruct the grey paper under each original line before typesetting.
    clearSpecimenValue(ctx, 416, 793, 824, 30);
    clearSpecimenValue(ctx, 518, 823, 622, 31);
  }
  ctx.drawImage(courseText, 0, 0);
  clearSpecimenValue(ctx, 535, 551, 583, 83);
  clearSpecimenValue(ctx, 425, 920, 253, 38);
  clearSpecimenValue(ctx, 951, 920, 301, 38);
  drawInstructor(ctx, instructor);
  const date = dateBox[language];
  ctx.fillStyle = '#858b8e';
  ctx.fillRect(date.left, 963, date.right - date.left, 2);
  return canvas.toDataURL('image/jpeg', 0.97);
}

export async function makeCertificatePdf(language, instructor, artwork) {
  // The unbranded form contains two blank, printable AcroForm widgets and a
  // Unicode font for editing Polish names, even after downloading the PDF.
  const formUrl = new URL('../vendor/participant-fields-a5.pdf?v=20261217-2', import.meta.url);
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
  doc.setAuthor(instructor.name);
  doc.setSubject((language === 'pl' ? 'Nr instruktora: ' : 'Instructor ID: ') + instructor.id);
  doc.setCreator('STOP KRWOTOKOM SYSTEM');
  doc.setCreationDate(new Date());
  const bytes = await doc.save({ updateFieldAppearances: false });
  return new Blob([bytes], { type: 'application/pdf' });
}
