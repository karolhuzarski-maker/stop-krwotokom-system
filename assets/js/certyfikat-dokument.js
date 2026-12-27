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

// Move the two existing captions into the free space above them. Carry only
// the ink so the grey paper and the centre rule stay continuous.
function raiseCaption(ctx, x, width) {
  const part = ctx.getImageData(x, 897, width, 21);
  clearSpecimenValue(ctx, x, 897, width, 21);
  const oldPaper = ctx.getImageData(x, 897, width, 21);
  const dest = ctx.getImageData(x, 879, width, 21);
  for (let i = 0; i < part.data.length; i += 4) {
    if (oldPaper.data[i] - part.data[i] < 6) continue;
    for (let c = 0; c < 3; c++) dest.data[i+c] = part.data[i+c];
  }
  ctx.putImageData(dest, x, 879);
}

function nameLines(ctx, text, width) {
  const fits = s => ctx.measureText(s).width <= width;
  if (fits(text)) return [text];
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/u)) {
    const next = line ? line + ' ' + word : word;
    if (fits(next)) { line = next; continue; }
    if (line) lines.push(line);
    line = '';
    // Keep compound names intact if possible, otherwise prefer their hyphens.
    for (const unit of word.match(/[^-‐]*[-‐]|[^-‐]+$/gu) || []) {
      if (line && !fits(line + unit)) { lines.push(line); line = ''; }
      if (fits(unit)) { line += unit; continue; }
      for (const ch of unit) {
        if (line && !fits(line + ch)) { lines.push(line); line = ''; }
        line += ch;
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Centre the actual glyphs. Include accents, descenders and a real gap
// between lines. Never truncate a name or let it run into another field.
function drawText(ctx, text, center, width, top, bottom, max, wrap = true) {
  const value = text.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!value) throw new Error('Brak danych do wydruku.');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#1b2024';
  for (let size = max; size >= 1; size--) {
    ctx.font = '700 ' + size + 'px Arial, sans-serif';
    const lines = wrap ? nameLines(ctx, value, width - 4) : [value];
    const metrics = lines.map(s => ctx.measureText(s));
    if (metrics.some(m => m.width > width || Math.max(m.actualBoundingBoxLeft,m.actualBoundingBoxRight) > width / 2)) continue;
    const rise = metrics.map(m => m.actualBoundingBoxAscent);
    const fall = metrics.map(m => m.actualBoundingBoxDescent);
    const gap = Math.max(2, Math.ceil(size * .17));
    const heights = rise.map((v, i) => v + fall[i]);
    const used = heights.reduce((a,b) => a+b,0) + gap * (lines.length - 1);
    if (used > bottom - top) continue;
    let y = top + (bottom - top - used) / 2;
    lines.forEach((s,i) => {
      ctx.fillText(s, center, y + rise[i]);
      y += heights[i] + gap;
    });
    return;
  }
  throw new Error('Nie można zmieścić tekstu na certyfikacie.');
}

function drawInstructor(ctx, instructor) {
  drawText(ctx, instructor.name, 550, 526, 903, 959, 32);
  drawText(ctx, instructor.id, 550, 526, 965, 984, 22, false);
}

async function loadLayer(element) {
  const image = new Image();
  image.src = new URL(element.getAttribute('href'), document.baseURI).href;
  await image.decode();
  return image;
}

export async function makeArtwork(language, instructor, participant = null) {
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
  raiseCaption(ctx, 410, 280);
  raiseCaption(ctx, 1018, 236);
  drawInstructor(ctx, instructor);
  const date = dateBox[language];
  ctx.fillStyle = '#858b8e';
  ctx.fillRect(date.left, 963, date.right - date.left, 2);
  if (participant) {
    drawText(ctx, participant.name, 827, 1280, 545, 635, 55);
    drawText(ctx, participant.date, (date.left + date.right) / 2, date.right - date.left - 10, 909, 955, 33, false);
  }
  return canvas.toDataURL('image/jpeg', 0.97);
}

export async function makeCertificatePdf(language, instructor, artwork, completed = false) {
  await import('../vendor/pdf-lib-1.17.1.min.js');
  const { PDFDocument } = window.PDFLib;
  let doc, page;
  if (completed) {
    // All four values are already part of the print artwork. No form widget
    // can hide them or substitute a different font on another computer.
    doc = await PDFDocument.create();
    page = doc.addPage([210 * 72 / 25.4, 148 * 72 / 25.4]);
  } else {
    const formUrl = new URL('../vendor/participant-fields-a5.pdf?v=20261217-2', import.meta.url);
    const response = await fetch(formUrl);
    if (!response.ok) throw new Error('Nie można pobrać pól formularza.');
    doc = await PDFDocument.load(await response.arrayBuffer());
    page = doc.getPages()[0];
    const { width, height } = page.getSize();
    const date = dateBox[language];
    doc.getForm().getTextField('training_date').acroField.getWidgets()[0].setRectangle({
      x: date.left * width / 1654, y: height * (1 - 961 / 1166),
      width: (date.right - date.left) * width / 1654, height: 44 * height / 1166
    });
  }
  const image = await doc.embedJpg(artwork);
  page.drawImage(image, { x: 0, y: 0, ...page.getSize() });
  doc.setTitle(language === 'pl' ? 'Certyfikat uczestnika SKS' : 'PBCS Certificate of Completion');
  doc.setAuthor(instructor.name);
  doc.setSubject((language === 'pl' ? 'Nr instruktora: ' : 'Instructor ID: ') + instructor.id);
  doc.setCreator('STOP KRWOTOKOM SYSTEM');
  doc.setCreationDate(new Date());
  const bytes = await doc.save({ updateFieldAppearances: false });
  return new Blob([bytes], { type: 'application/pdf' });
}
