/**
 * Draws A4 pages on a canvas so the browser shapes Devanagari correctly, then returns one JPEG per page.
 * The resulting PDF text is not selectable.
 * `blocks`: { type: 'text', text, size, bold, align } | { type: 'table', rows, widths?, boldLast? }
 */
const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 36;
const SCALE = 2.5;
const FAMILY = '"FMDevanagari", "Noto Sans Devanagari", "Nirmala UI", Mangal, Arial, sans-serif';

export async function renderPagesToJpeg(blocks, fontBytes) {
  if (fontBytes && typeof FontFace !== 'undefined') {
    const face = new FontFace('FMDevanagari', fontBytes.slice().buffer);
    document.fonts.add(await face.load());
  }
  const pages = [];
  let canvas;
  let ctx;
  let y;
  const newPage = () => {
    canvas = document.createElement('canvas');
    canvas.width = PAGE_W * SCALE;
    canvas.height = PAGE_H * SCALE;
    ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = 'middle';
    pages.push(canvas);
    y = MARGIN;
  };
  const setFont = (size, bold) => { ctx.font = `${bold ? 'bold ' : ''}${size}px ${FAMILY}`; };

  const wrap = (value, maxW) => {
    const out = [];
    for (const para of String(value ?? '').split('\n')) {
      let line = '';
      for (let word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width <= maxW) { line = next; continue; }
        if (line) out.push(line);
        line = '';
        // Break a single word that is wider than the column, keeping Hindi letters with their vowel signs.
        const parts = word.match(/\P{M}\p{M}*/gu) || [word];
        for (const part of parts) {
          if (line && ctx.measureText(line + part).width > maxW) { out.push(line); line = ''; }
          line += part;
        }
      }
      out.push(line);
    }
    return out;
  };

  newPage();
  const contentW = PAGE_W - 2 * MARGIN;
  for (const blk of blocks) {
    if (blk.type === 'table') {
      const cols = Math.max(1, ...blk.rows.map((r) => r.length));
      const weights = blk.widths?.length === cols ? blk.widths : Array(cols).fill(1);
      const sum = weights.reduce((a, b) => a + b, 0);
      const widths = weights.map((w) => (w / sum) * contentW);
      const drawRow = (row, rIdx) => {
        const bold = rIdx === 0 || (blk.boldLast && rIdx === blk.rows.length - 1);
        setFont(10, bold);
        const cells = widths.map((w, c) => wrap(row[c] ?? '', w - 10));
        const h = Math.max(...cells.map((l) => l.length)) * 15 + 7;
        if (y + h > PAGE_H - MARGIN && y > MARGIN) {
          newPage();
          if (rIdx > 0) drawRow(blk.rows[0], 0);
          setFont(10, bold);
        }
        let x = MARGIN;
        widths.forEach((w, c) => {
          if (rIdx === 0) { ctx.fillStyle = '#E2E8F0'; ctx.fillRect(x, y, w, h); }
          ctx.strokeStyle = '#64748B';
          ctx.lineWidth = 0.6;
          ctx.strokeRect(x, y, w, h);
          ctx.fillStyle = '#0F172A';
          ctx.textAlign = 'left';
          cells[c].forEach((line, i) => ctx.fillText(line, x + 5, y + 11 + i * 15));
          x += w;
        });
        y += h;
      };
      blk.rows.forEach(drawRow);
      y += 10;
    } else {
      const size = blk.size || 11;
      setFont(size, blk.bold);
      for (const line of wrap(blk.text, contentW)) {
        const h = size * 1.6;
        if (y + h > PAGE_H - MARGIN) { newPage(); setFont(size, blk.bold); }
        ctx.fillStyle = '#0F172A';
        ctx.textAlign = blk.align === 'center' ? 'center' : 'left';
        ctx.fillText(line, blk.align === 'center' ? PAGE_W / 2 : MARGIN, y + h / 2);
        y += h;
      }
      y += 4;
    }
  }
  return pages.map((c) => {
    const url = c.toDataURL('image/jpeg', 0.92);
    c.width = 0;
    c.height = 0;
    return url;
  });
}
