// A small PDF writer for plain reports: lines of text on A4 pages, in the four fonts every PDF reader carries
// (Helvetica and Courier, each plain and bold), so no font file and no library. Tables are set in Courier, where every
// character is the same width, so padded columns line up. Characters outside the readers' standard Latin set become "?".

export type PdfLine = {
  text: string;
  /** Courier (tables) instead of Helvetica */
  mono?: boolean;
  bold?: boolean;
  /** points; 10 by default */
  size?: number;
  /** extra space above, in points */
  gap?: number;
  /** grey, for notes */
  muted?: boolean;
};

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 48;

// the standard Latin set (WinAnsi) for the characters a report uses that are not in Latin-1
const WIN_ANSI: Record<string, number> = { "–": 0x96, "—": 0x97, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "…": 0x85, "€": 0x80 };

/** The text as the reader's standard Latin set, one byte a character, with PDF's three special characters escaped. */
function encode(s: string): string {
  let out = "";
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const b = WIN_ANSI[ch] ?? (c >= 0x20 && c <= 0x7e ? c : c >= 0xa0 && c <= 0xff ? c : 0x3f);
    const k = String.fromCharCode(b);
    out += k === "\\" || k === "(" || k === ")" ? `\\${k}` : k;
  }
  return out;
}

/** Long Helvetica lines broken at spaces, about the page's width (an average character is half its size wide). */
export function wrap(text: string, size = 10, width = PAGE_W - 2 * MARGIN): string[] {
  const max = Math.max(20, Math.floor(width / (size * 0.5)));
  const out: string[] = [];
  let cur = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (cur && cur.length + 1 + word.length > max) {
      out.push(cur);
      cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) out.push(cur);
  return out.length ? out : [""];
}

/** The PDF file for these lines, a new page whenever one is full, each page numbered at its foot under `title`. */
export function pdfOf(title: string, lines: PdfLine[]): Uint8Array {
  // lay the lines out on pages
  const pages: string[][] = [[]];
  let y = PAGE_H - MARGIN;
  for (const l of lines) {
    const size = l.size ?? 10;
    const step = size * 1.35 + (l.gap ?? 0);
    if (y - step < MARGIN + 20 && pages[pages.length - 1].length) {
      pages.push([]);
      y = PAGE_H - MARGIN;
    }
    y -= pages[pages.length - 1].length ? step : size;
    const font = l.mono ? (l.bold ? "F4" : "F3") : l.bold ? "F2" : "F1";
    const colour = l.muted ? "0.4 0.4 0.4 rg" : "0 0 0 rg";
    pages[pages.length - 1].push(`${colour} BT /${font} ${size} Tf ${MARGIN} ${y.toFixed(2)} Td (${encode(l.text)}) Tj ET`);
  }
  const foot = (i: number) => `0.4 0.4 0.4 rg BT /F1 8 Tf ${MARGIN} ${MARGIN - 18} Td (${encode(`${title}  ·  page ${i + 1} of ${pages.length}`)}) Tj ET`;

  // objects: 1 catalog, 2 page list, 3-6 fonts, then each page's content and page
  const objs: string[] = [];
  const fontObj = (base: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`;
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[3] = fontObj("Helvetica");
  objs[4] = fontObj("Helvetica-Bold");
  objs[5] = fontObj("Courier");
  objs[6] = fontObj("Courier-Bold");
  const kids: string[] = [];
  pages.forEach((ops, i) => {
    const stream = [...ops, foot(i)].join("\n");
    const c = 7 + i * 2;
    objs[c] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    objs[c + 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${c} 0 R >>`;
    kids.push(`${c + 1} 0 R`);
  });
  objs[2] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;

  // every character above is one byte, so string lengths are byte offsets
  let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const at: number[] = [];
  for (let i = 1; i < objs.length; i++) {
    at[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(at[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, (ch) => ch.charCodeAt(0));
}
