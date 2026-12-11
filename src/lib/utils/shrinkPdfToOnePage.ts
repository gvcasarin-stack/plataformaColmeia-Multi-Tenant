/**
 * "Encolher até caber em 1 página" — equivalente ao recurso do Word.
 * Gera o PDF, conta as páginas (pdf-lib) e, se saiu em mais de 1 página,
 * gera de novo com um fator de escala (fonte/espaçamento) menor, repetindo
 * até caber ou até atingir um piso mínimo de legibilidade.
 */
import { PDFDocument } from 'pdf-lib';

export interface ShrinkToOnePageResult {
  blob: Blob;
  scale: number;
  pageCount: number;
}

export async function shrinkPdfToOnePage(
  generate: (scale: number) => Promise<Blob>,
  options?: { minScale?: number; step?: number }
): Promise<ShrinkToOnePageResult> {
  const minScale = options?.minScale ?? 0.8;
  const step = options?.step ?? 0.05;

  let scale = 1;
  let blob: Blob;
  let pageCount: number;

  while (true) {
    blob = await generate(scale);
    const bytes = await blob.arrayBuffer();
    const doc = await PDFDocument.load(bytes);
    pageCount = doc.getPageCount();

    if (pageCount <= 1 || scale <= minScale) break;
    scale = Math.max(minScale, scale - step);
  }

  return { blob, scale, pageCount };
}
