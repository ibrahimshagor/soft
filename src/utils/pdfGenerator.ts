import type { jsPDF as JsPDFType } from 'jspdf';

interface VerticalInterval {
  top: number;
  bottom: number;
}

export interface PdfContinuationHeader {
  leftText: string;
  rightPrefix?: string;
}

interface PdfOptions {
  format?: 'a4' | 'thermal';
  quality?: number;
  continuationHeader?: PdfContinuationHeader;
}

/**
 * Renders a razor-sharp single-line continuation header (supports both English & Bengali)
 * onto an offscreen canvas matching the invoice DPI so Page 2+ always carry Memo # & Date.
 */
function renderContinuationHeaderDataUrl(
  leftText: string,
  rightText: string,
  widthPx: number,
  heightPx: number
): string {
  const headerCanvas = document.createElement('canvas');
  headerCanvas.width = Math.max(100, Math.round(widthPx));
  headerCanvas.height = Math.max(20, Math.round(heightPx));
  const ctx = headerCanvas.getContext('2d');
  if (!ctx) return '';

  const w = headerCanvas.width;
  const h = headerCanvas.height;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  const fontSize = Math.max(11, Math.round(h * 0.46));
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", "Hind Siliguri", system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'middle';

  const padX = Math.max(4, Math.round(w * 0.004));
  const textY = Math.round(h * 0.46);

  // Measure right text first so left text never collides with page number
  ctx.textAlign = 'right';
  const rightWidth = ctx.measureText(rightText).width;
  ctx.fillText(rightText, w - padX, textY);

  // Truncate left text cleanly if needed
  const maxLeftWidth = Math.max(60, w - padX * 2 - rightWidth - Math.round(fontSize * 1.2));
  let safeLeft = leftText;
  if (ctx.measureText(safeLeft).width > maxLeftWidth) {
    while (safeLeft.length > 6 && ctx.measureText(`${safeLeft}...`).width > maxLeftWidth) {
      safeLeft = safeLeft.slice(0, -1);
    }
    safeLeft = `${safeLeft}...`;
  }

  ctx.textAlign = 'left';
  ctx.fillText(safeLeft, padX, textY);

  // Crisp bottom hairline divider spanning full content width
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(1.2, Math.round(h * 0.04));
  ctx.beginPath();
  ctx.moveTo(0, h - ctx.lineWidth);
  ctx.lineTo(w, h - ctx.lineWidth);
  ctx.stroke();

  return headerCanvas.toDataURL('image/png');
}

/**
 * Shared builder that captures a DOM element and produces a crisp, properly
 * margined single- or multi-page jsPDF document without slicing table rows
 * or atomic blocks across page boundaries.
 */
async function buildPdfFromElement(
  element: HTMLElement,
  options?: PdfOptions
): Promise<JsPDFType> {
  const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([
    import('jspdf'),
    import('html2canvas-pro'),
  ]);
  const isThermal = options?.format === 'thermal';
  const quality = options?.quality ?? 0.85;
  const continuationHeader = options?.continuationHeader;

  let clonedRootHeight = 0;
  const domAvoidBlocks: VerticalInterval[] = [];

  element.setAttribute('data-pdf-capture-root', 'true');
  let canvas: HTMLCanvasElement;
  try {
    canvas = await html2canvas(element, {
      scale: 1.8,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      windowWidth: isThermal ? 320 : 800,
      onclone: (clonedDoc, clonedEl) => {
        // Ensure memo in cloned DOM is rendered in clear light mode
        clonedDoc.documentElement.classList.remove('dark');

        if (!isThermal) {
          const targetEl =
            clonedEl ||
            (clonedDoc.querySelector('[data-pdf-capture-root="true"]') as HTMLElement | null);

          if (targetEl) {
            const rootRect = targetEl.getBoundingClientRect();
            clonedRootHeight = rootRect.height;

            if (clonedRootHeight > 0) {
              const atomicNodes = targetEl.querySelectorAll('tr, [data-pdf-avoid-break="true"]');
              atomicNodes.forEach((node) => {
                const rect = node.getBoundingClientRect();
                const top = rect.top - rootRect.top;
                const bottom = rect.bottom - rootRect.top;
                if (rect.height > 1 && bottom > top && top >= 0) {
                  domAvoidBlocks.push({ top, bottom });
                }
              });
            }
          }
        }
      },
    });
  } finally {
    element.removeAttribute('data-pdf-capture-root');
  }

  if (isThermal) {
    // 80mm thermal receipt format: 80mm width, dynamic height
    const imgData = canvas.toDataURL('image/jpeg', quality);
    const pdfWidth = 80;
    const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
    const pdf = new jsPDF({
      orientation: 'p',
      unit: 'mm',
      format: [pdfWidth, Math.max(100, pdfHeight + 10)],
      compress: true,
    });

    pdf.addImage(imgData, 'JPEG', 0, 2, pdfWidth, pdfHeight, undefined, 'FAST');
    return pdf;
  }

  // Standard A4 format: 210mm x 297mm with consistent margins on EVERY page
  const pdf = new jsPDF({
    orientation: 'p',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 10; // ~0.4 inch left & right
  const marginTop = 10; // ~0.4 inch top
  const marginBottom = 10; // ~0.4 inch bottom
  const contentWidth = pageWidth - marginX * 2; // 190mm
  const usablePageHeight = pageHeight - marginTop - marginBottom; // 277mm

  const pxPerMm = canvas.width / contentWidth;
  const firstPageMaxSliceHeightPx = Math.floor(usablePageHeight * pxPerMm);

  if (canvas.height <= firstPageMaxSliceHeightPx) {
    // Fits cleanly on a single A4 page with 0.4 inch margins (no continuation header needed)
    const imgData = canvas.toDataURL('image/jpeg', quality);
    const renderedHeightMm = canvas.height / pxPerMm;
    pdf.addImage(imgData, 'JPEG', marginX, marginTop, contentWidth, renderedHeightMm, undefined, 'FAST');
    return pdf;
  }

  // Reserve a slim single-line header band on Page 2+ when continuationHeader is provided
  const hasContinuationHeader = Boolean(continuationHeader?.leftText?.trim());
  const headerHeightMm = 5.5;
  const headerGapMm = 1.5;
  const headerReserveMm = hasContinuationHeader ? headerHeightMm + headerGapMm : 0; // 7mm total
  const continuationMaxSliceHeightPx = Math.floor((usablePageHeight - headerReserveMm) * pxPerMm);

  // Only treat table rows and compact blocks (<= 42mm tall) as unbreakable
  // so no large container can ever force a half-page blank gap at the bottom.
  const maxAtomicHeightPx = Math.floor(42 * pxPerMm);
  const maxBacktrackPx = Math.floor(42 * pxPerMm);
  const domToCanvasScale = clonedRootHeight > 0 ? canvas.height / clonedRootHeight : 1.8;

  const avoidBlocks: VerticalInterval[] = domAvoidBlocks
    .map((b) => ({
      top: b.top * domToCanvasScale,
      bottom: b.bottom * domToCanvasScale,
    }))
    .filter((b) => {
      const h = b.bottom - b.top;
      return h > 1 && h <= maxAtomicHeightPx;
    });

  // Pass 1: compute exact page slices so we know totalPages for "Page 2 of N"
  const slices: Array<{ startY: number; heightPx: number }> = [];
  let currentY = 0;

  while (currentY < canvas.height - 3) {
    const pageLimitPx = slices.length === 0 ? firstPageMaxSliceHeightPx : continuationMaxSliceHeightPx;
    const idealEndY = Math.min(canvas.height, currentY + pageLimitPx);
    let cutY = idealEndY;

    if (idealEndY < canvas.height) {
      const earliestAllowedCut = Math.max(currentY + 40, idealEndY - maxBacktrackPx);
      // Ignore <= 2px subpixel edge overlap between adjacent touching rows so
      // Math.floor/Math.round never triggers a chain reaction pulling multiple
      // earlier rows off the bottom of the page.
      const EDGE_TOLERANCE_PX = 2;
      for (let pass = 0; pass < 5; pass++) {
        let earliestStraddlingTop = cutY;
        for (const block of avoidBlocks) {
          if (block.top < cutY - EDGE_TOLERANCE_PX && block.bottom > cutY + EDGE_TOLERANCE_PX) {
            if (block.top < earliestStraddlingTop) {
              earliestStraddlingTop = block.top;
            }
          }
        }
        const candidateCut = Math.floor(earliestStraddlingTop);
        if (candidateCut < cutY && candidateCut >= earliestAllowedCut) {
          cutY = candidateCut;
        } else {
          break;
        }
      }
    }

    const sliceHeightPx = Math.max(1, Math.min(canvas.height - currentY, Math.round(cutY - currentY)));
    if (sliceHeightPx <= 3 && slices.length > 0) {
      break;
    }

    slices.push({ startY: currentY, heightPx: sliceHeightPx });
    currentY += sliceHeightPx;

    // Safety guard against runaway loops
    if (slices.length > 100) break;
  }

  // Pass 2: render each page slice (with continuation header on Page 2+)
  const totalPages = slices.length;
  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    const { startY, heightPx } = slices[pageIndex];

    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = heightPx;
    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        startY,
        canvas.width,
        heightPx,
        0,
        0,
        canvas.width,
        heightPx
      );
    }

    const sliceImgData = sliceCanvas.toDataURL('image/jpeg', quality);
    const sliceHeightMm = heightPx / pxPerMm;

    if (pageIndex > 0) {
      pdf.addPage();
    }

    let contentTopMm = marginTop;
    if (pageIndex > 0 && hasContinuationHeader && continuationHeader) {
      const rightLabel = `${continuationHeader.rightPrefix || 'Page'} ${pageIndex + 1} of ${totalPages}`;
      const headerImg = renderContinuationHeaderDataUrl(
        continuationHeader.leftText,
        rightLabel,
        canvas.width,
        Math.round(headerHeightMm * pxPerMm)
      );
      if (headerImg) {
        pdf.addImage(headerImg, 'PNG', marginX, marginTop, contentWidth, headerHeightMm, undefined, 'FAST');
        contentTopMm = marginTop + headerReserveMm;
      }
    }

    // Place slice strictly inside [contentTopMm, pageHeight - marginBottom]
    pdf.addImage(sliceImgData, 'JPEG', marginX, contentTopMm, contentWidth, sliceHeightMm, undefined, 'FAST');
  }

  return pdf;
}

/**
 * Generates and downloads a real PDF from a DOM element
 */
export async function downloadElementAsPdf(
  element: HTMLElement,
  filename: string,
  options?: PdfOptions
): Promise<boolean> {
  try {
    const pdf = await buildPdfFromElement(element, options);
    pdf.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
    return true;
  } catch (error) {
    console.error('Error generating PDF:', error);
    return false;
  }
}

/**
 * Generates a File object containing the PDF for Web Share API / WhatsApp attachment
 */
export async function generateElementAsPdfFile(
  element: HTMLElement,
  filename: string,
  options?: PdfOptions
): Promise<File | null> {
  try {
    const pdf = await buildPdfFromElement(element, options);
    const blob = pdf.output('blob');
    const safeName = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
    return new File([blob], safeName, { type: 'application/pdf' });
  } catch (err) {
    console.error('Error generating PDF File:', err);
    return null;
  }
}

/**
 * Generates an optimized JPEG Image File from the invoice DOM element
 */
export async function generateElementAsImageFile(
  element: HTMLElement,
  filename: string,
  options?: {
    format?: 'a4' | 'thermal';
  }
): Promise<File | null> {
  try {
    const { default: html2canvas } = await import('html2canvas-pro');
    const isThermal = options?.format === 'thermal';
    const canvas = await html2canvas(element, {
      scale: 1.8,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
      windowWidth: isThermal ? 320 : 800,
      onclone: (clonedDoc) => {
        clonedDoc.documentElement.classList.remove('dark');
      },
    });

    return new Promise((resolve) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
          const baseName = filename.replace(/\.(png|jpg|jpeg)$/i, '');
          const safeName = `${baseName}.jpg`;
          const file = new File([blob], safeName, { type: 'image/jpeg' });
          resolve(file);
        },
        'image/jpeg',
        0.88
      );
    });
  } catch (err) {
    console.error('Error generating Image File:', err);
    return null;
  }
}

/**
 * Trigger immediate browser download of a File or Blob
 */
export function downloadFileDirectly(fileOrBlob: File | Blob, filename: string) {
  const url = URL.createObjectURL(fileOrBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Download a DOM element directly as an optimized lightweight JPG image file
 */
export async function downloadElementAsImage(
  element: HTMLElement,
  filename: string,
  options?: {
    format?: 'a4' | 'thermal';
    quality?: number;
  }
): Promise<boolean> {
  try {
    const file = await generateElementAsImageFile(element, filename, options);
    if (!file) return false;
    downloadFileDirectly(file, file.name);
    return true;
  } catch (err) {
    console.error('Error downloading element as image:', err);
    return false;
  }
}

/**
 * Prints HTML content safely via a temporary hidden iframe without printing external UI chrome
 */
export function printHtmlViaIframe(html: string): void {
  try {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      window.print();
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    iframe.contentWindow?.focus();
    setTimeout(() => {
      try {
        iframe.contentWindow?.print();
      } catch (e) {
        console.warn('Iframe print fallback to window.print', e);
        window.print();
      } finally {
        setTimeout(() => {
          if (document.body.contains(iframe)) {
            document.body.removeChild(iframe);
          }
        }, 3000);
      }
    }, 400);
  } catch (err) {
    console.error('Print iframe failed:', err);
    window.print();
  }
}

