import { toLocalDateString } from '../domain/mastery';

export interface StudyCardInput {
  eyebrow: string;
  title: string;
  lines: string[];
  highlightWord?: string;
  imageUrl?: string;
  dateLabel?: string;
  siteLabel?: string;
}

export interface RenderedStudyCard {
  blob: Blob;
  dataUrl: string;
  mimeType: 'image/png' | 'image/svg+xml';
  extension: 'png' | 'svg';
}

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;
const DEFAULT_SITE_LABEL = 'andsgo.github.io/basic_english';

const PALETTE = {
  bg: '#F7F5EF',
  sheet: '#FFFDF8',
  quoteSurface: '#F3F1E9',
  border: '#DED8CA',
  borderSoft: 'rgba(222, 216, 202, 0.7)',
  text: '#17211A',
  muted: '#496454',
  primary: '#265C46',
  accentSoft: '#EEF6F1',
  accentSofter: '#DCEEE6',
  selectedBorder: '#66806D',
  quoteMark: '#B8CEC0',
  spark: '#D4913D',
} as const;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawBrandMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const s = size / 64;
  ctx.save();
  ctx.translate(x, y);

  // Outer badge background
  drawRoundedRect(ctx, 0, 0, size, size, 15 * s);
  ctx.fillStyle = PALETTE.sheet;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, 1.5 * s);
  ctx.strokeStyle = PALETTE.border;
  ctx.stroke();

  // Back speech block "A"
  drawRoundedRect(ctx, 8 * s, 9 * s, 29 * s, 28 * s, 9 * s);
  ctx.fillStyle = PALETTE.primary;
  ctx.fill();

  ctx.fillStyle = PALETTE.sheet;
  ctx.font = `700 ${Math.round(18 * s)}px Georgia, "Iowan Old Style", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('A', 22.5 * s, 23.5 * s);

  // Front speech block "B"
  drawRoundedRect(ctx, 27 * s, 26 * s, 29 * s, 28 * s, 9 * s);
  ctx.fillStyle = PALETTE.accentSoft;
  ctx.fill();
  ctx.lineWidth = Math.max(1.8, 2.2 * s);
  ctx.strokeStyle = PALETTE.primary;
  ctx.stroke();

  ctx.fillStyle = PALETTE.primary;
  ctx.font = `700 ${Math.round(18 * s)}px Georgia, "Iowan Old Style", serif`;
  ctx.fillText('B', 41.5 * s, 40.5 * s);

  // Warm spark dot
  ctx.beginPath();
  ctx.arc(49 * s, 15 * s, 4.2 * s, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.spark;
  ctx.fill();

  ctx.restore();
}

function wrapParagraphs(
  ctx: CanvasRenderingContext2D,
  paragraphs: string[],
  maxWidth: number,
  maxLines: number,
): string[] {
  const wrapped: string[] = [];

  for (const rawParagraph of paragraphs) {
    const subLines = rawParagraph
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean);

    for (const subLine of subLines) {
      const tokens = subLine.match(/\S+/g) ?? [];
      let current = '';

      for (const token of tokens) {
        const candidate = current ? `${current} ${token}` : token;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
          continue;
        }

        if (current) {
          wrapped.push(current);
          current = '';
        }

        if (ctx.measureText(token).width <= maxWidth) {
          current = token;
        } else {
          // Break unusually long unbroken tokens char by char.
          let chunk = '';
          for (const char of Array.from(token)) {
            const nextChunk = chunk + char;
            if (ctx.measureText(nextChunk).width > maxWidth && chunk) {
              wrapped.push(chunk);
              chunk = char;
            } else {
              chunk = nextChunk;
            }
          }
          current = chunk;
        }
      }

      if (current) wrapped.push(current);
    }
  }

  if (wrapped.length <= maxLines) return wrapped;
  const clamped = wrapped.slice(0, maxLines);
  let last = clamped[maxLines - 1];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1).trimEnd();
  }
  clamped[maxLines - 1] = `${last}…`;
  return clamped;
}

function loadImageSafe(url: string | undefined, timeoutMs = 1800): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    image.crossOrigin = 'anonymous';
    image.onload = () => finish(image.naturalWidth > 0 ? image : null);
    image.onerror = () => finish(null);
    image.src = url;
  });
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildFallbackSvg(input: StudyCardInput, dateLabel: string, siteLabel: string): string {
  const cleanText = input.lines
    .flatMap((line) => line.split(/\r?\n/))
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6);

  const quoteTspans = cleanText
    .map(
      (line, idx) =>
        `<tspan x="164" dy="${idx === 0 ? 0 : 54}">${escapeXml(line.slice(0, 64))}</tspan>`,
    )
    .join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" width="${CARD_WIDTH}" height="${CARD_HEIGHT}">`,
    `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${PALETTE.bg}"/>`,
    `<rect x="64" y="64" width="952" height="1222" rx="32" fill="${PALETTE.sheet}" stroke="${PALETTE.border}" stroke-width="2"/>`,
    `<text x="128" y="162" font-family="Georgia, serif" font-size="30" fill="${PALETTE.text}">Basic English</text>`,
    `<text x="128" y="198" font-family="Inter, sans-serif" font-size="20" fill="${PALETTE.muted}">${escapeXml(input.eyebrow)}</text>`,
    `<text x="952" y="176" text-anchor="end" font-family="Inter, sans-serif" font-size="20" fill="${PALETTE.primary}">${escapeXml(dateLabel)}</text>`,
    `<line x1="128" y1="236" x2="952" y2="236" stroke="${PALETTE.border}"/>`,
    `<text x="128" y="316" font-family="Georgia, serif" font-size="34" fill="${PALETTE.text}">${escapeXml(input.title)}</text>`,
    `<rect x="128" y="380" width="824" height="680" rx="24" fill="${PALETTE.quoteSurface}"/>`,
    `<rect x="128" y="380" width="8" height="680" rx="4" fill="${PALETTE.primary}"/>`,
    `<text x="164" y="470" font-family="Georgia, serif" font-size="38" fill="${PALETTE.text}">${quoteTspans}</text>`,
    `<line x1="128" y1="1144" x2="952" y2="1144" stroke="${PALETTE.border}"/>`,
    `<text x="128" y="1194" font-family="Inter, sans-serif" font-size="21" fill="${PALETTE.muted}">Basic English · 52-Week Course</text>`,
    `<text x="952" y="1194" text-anchor="end" font-family="Inter, sans-serif" font-size="21" font-weight="600" fill="${PALETTE.primary}">${escapeXml(siteLabel)}</text>`,
    `</svg>`,
  ].join('');
}

function drawStudyCardCanvas(
  ctx: CanvasRenderingContext2D,
  input: StudyCardInput,
  illustration: HTMLImageElement | null,
  dateLabel: string,
  siteLabel: string,
) {
  // 1. Warm reading background
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // 2. Paper sheet with subtle ambient shadow
  ctx.save();
  ctx.shadowColor = 'rgba(23, 33, 26, 0.08)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 14;
  drawRoundedRect(ctx, 64, 64, 952, 1222, 32);
  ctx.fillStyle = PALETTE.sheet;
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, 64, 64, 952, 1222, 32);
  ctx.lineWidth = 2;
  ctx.strokeStyle = PALETTE.border;
  ctx.stroke();

  // Inner editorial hairline frame
  drawRoundedRect(ctx, 88, 88, 904, 1174, 22);
  ctx.lineWidth = 1;
  ctx.strokeStyle = PALETTE.borderSoft;
  ctx.stroke();

  // 3. Top identity bar
  drawBrandMark(ctx, 128, 130, 72);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = PALETTE.text;
  ctx.font = '400 30px Georgia, "Iowan Old Style", serif';
  ctx.fillText('Basic English', 220, 162);

  ctx.fillStyle = PALETTE.muted;
  ctx.font = '600 20px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(input.eyebrow, 220, 194);

  // Date pill on top right
  ctx.font = '600 20px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
  const dateWidth = Math.ceil(ctx.measureText(dateLabel).width) + 38;
  const dateX = 952 - dateWidth;
  drawRoundedRect(ctx, dateX, 144, dateWidth, 44, 22);
  ctx.fillStyle = PALETTE.accentSoft;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PALETTE.selectedBorder;
  ctx.stroke();
  ctx.fillStyle = PALETTE.primary;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(dateLabel, dateX + dateWidth / 2, 166);

  // Divider line
  ctx.beginPath();
  ctx.moveTo(128, 236);
  ctx.lineTo(952, 236);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PALETTE.border;
  ctx.stroke();

  // 4. Context & optional illustration header
  let quoteTop = 416;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  if (illustration) {
    const imgSize = 248;
    const imgX = 128;
    const imgY = 272;

    ctx.save();
    drawRoundedRect(ctx, imgX, imgY, imgSize, imgSize, 24);
    ctx.fillStyle = PALETTE.quoteSurface;
    ctx.fill();
    ctx.clip();
    const scale = Math.min(imgSize / illustration.naturalWidth, imgSize / illustration.naturalHeight);
    const drawW = illustration.naturalWidth * scale;
    const drawH = illustration.naturalHeight * scale;
    ctx.drawImage(
      illustration,
      imgX + (imgSize - drawW) / 2,
      imgY + (imgSize - drawH) / 2,
      drawW,
      drawH,
    );
    ctx.restore();

    drawRoundedRect(ctx, imgX, imgY, imgSize, imgSize, 24);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = PALETTE.border;
    ctx.stroke();

    const metaX = 408;
    const metaMaxW = 952 - metaX;

    // Badge pill
    const badgeLabel = input.highlightWord
      ? `Focus word · ${input.highlightWord}`
      : 'My English Sentence';
    ctx.font = '600 19px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
    const badgeW = Math.min(metaMaxW, Math.ceil(ctx.measureText(badgeLabel).width) + 32);
    drawRoundedRect(ctx, metaX, 292, badgeW, 38, 19);
    ctx.fillStyle = PALETTE.accentSofter;
    ctx.fill();
    ctx.fillStyle = PALETTE.primary;
    ctx.fillText(badgeLabel, metaX + 16, 317);

    // Title
    ctx.fillStyle = PALETTE.text;
    ctx.font = '400 36px Georgia, "Iowan Old Style", serif';
    const titleLines = wrapParagraphs(ctx, [input.title], metaMaxW, 3);
    titleLines.forEach((line, index) => {
      ctx.fillText(line, metaX, 380 + index * 46);
    });

    quoteTop = 560;
  } else {
    const badgeLabel = input.highlightWord
      ? `Focus word · ${input.highlightWord}`
      : "Today's English Expression";
    ctx.font = '600 19px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
    const badgeW = Math.ceil(ctx.measureText(badgeLabel).width) + 34;
    drawRoundedRect(ctx, 128, 272, badgeW, 40, 20);
    ctx.fillStyle = PALETTE.accentSofter;
    ctx.fill();
    ctx.fillStyle = PALETTE.primary;
    ctx.fillText(badgeLabel, 145, 298);

    ctx.fillStyle = PALETTE.muted;
    ctx.font = '400 32px Georgia, "Iowan Old Style", serif';
    const titleLines = wrapParagraphs(ctx, [input.title], 824, 2);
    titleLines.forEach((line, index) => {
      ctx.fillText(line, 128, 356 + index * 42);
    });
    quoteTop = 356 + titleLines.length * 42 + 28;
  }

  // 5. Quote box with learner's own English expression
  const quoteBottom = 1106;
  const quoteHeight = quoteBottom - quoteTop;
  const quoteX = 128;
  const quoteW = 824;

  drawRoundedRect(ctx, quoteX, quoteTop, quoteW, quoteHeight, 24);
  ctx.fillStyle = PALETTE.quoteSurface;
  ctx.fill();

  // Forest-green vertical accent bar clipped to left side of quote card
  ctx.save();
  drawRoundedRect(ctx, quoteX, quoteTop, quoteW, quoteHeight, 24);
  ctx.clip();
  ctx.fillStyle = PALETTE.primary;
  ctx.fillRect(quoteX, quoteTop, 10, quoteHeight);
  ctx.restore();

  // Decorative opening quote mark
  ctx.fillStyle = PALETTE.quoteMark;
  ctx.font = '700 92px Georgia, "Iowan Old Style", serif';
  ctx.fillText('“', quoteX + 36, quoteTop + 86);

  const cleanLines = input.lines.map((line) => line.trim()).filter(Boolean);
  const textX = quoteX + 48;
  const textMaxW = quoteW - 92;
  const availableTextHeight = quoteHeight - 132;

  const candidateSizes = [42, 36, 32, 28];
  let chosenSize = 28;
  let lineHeight = Math.round(28 * 1.48);
  let wrappedQuote: string[] = [];

  for (const fontSize of candidateSizes) {
    ctx.font = `400 ${fontSize}px Georgia, "Iowan Old Style", serif`;
    const lh = Math.round(fontSize * 1.48);
    const maxLines = Math.max(3, Math.floor(availableTextHeight / lh));
    const candidateLines = wrapParagraphs(ctx, cleanLines, textMaxW, maxLines + 2);
    if (candidateLines.length <= maxLines || fontSize === candidateSizes[candidateSizes.length - 1]) {
      chosenSize = fontSize;
      lineHeight = lh;
      wrappedQuote = wrapParagraphs(ctx, cleanLines, textMaxW, maxLines);
      break;
    }
  }

  ctx.fillStyle = PALETTE.text;
  ctx.font = `400 ${chosenSize}px Georgia, "Iowan Old Style", serif`;
  const blockHeight = wrappedQuote.length * lineHeight;
  const firstBaselineY =
    quoteTop +
    84 +
    Math.max(chosenSize, Math.round((availableTextHeight - blockHeight) / 2) + chosenSize * 0.8);

  wrappedQuote.forEach((line, index) => {
    ctx.fillText(line, textX, firstBaselineY + index * lineHeight);
  });

  // 6. Quiet editorial footer colophon
  ctx.beginPath();
  ctx.moveTo(128, 1144);
  ctx.lineTo(952, 1144);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = PALETTE.border;
  ctx.stroke();

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '500 21px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText('Written in my own words · Basic English 52 Weeks', 128, 1194);

  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.primary;
  ctx.font = '600 21px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(siteLabel, 952, 1194);
}

export async function renderStudyCard(input: StudyCardInput): Promise<RenderedStudyCard> {
  const dateLabel = input.dateLabel ?? toLocalDateString(new Date());
  const siteLabel = input.siteLabel ?? DEFAULT_SITE_LABEL;
  const isJsdom =
    typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent ?? '');

  if (typeof document !== 'undefined' && !isJsdom) {
    const canvas = document.createElement('canvas');
    canvas.width = CARD_WIDTH;
    canvas.height = CARD_HEIGHT;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }

    if (ctx) {
      const illustration = await loadImageSafe(input.imageUrl);
      drawStudyCardCanvas(ctx, input, illustration, dateLabel, siteLabel);
      const dataUrl = canvas.toDataURL('image/png');
      const blob = await new Promise<Blob | null>((resolve) => {
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob((result) => resolve(result), 'image/png');
        } else {
          resolve(null);
        }
      });

      if (blob) {
        return {
          blob,
          dataUrl,
          mimeType: 'image/png',
          extension: 'png',
        };
      }
    }
  }

  const svg = buildFallbackSvg(input, dateLabel, siteLabel);
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return {
    blob: new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
    dataUrl,
    mimeType: 'image/svg+xml',
    extension: 'svg',
  };
}
