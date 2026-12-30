/**
 * PDF gerado no servidor a partir da PRÓPRIA pré-visualização (HTML), para o
 * arquivo baixado sair idêntico ao que aparece na tela.
 *
 * Fluxo: o componente de pré-visualização é renderizado em HTML estático aqui
 * no navegador, as imagens e as fontes são embutidas (data:), e o HTML vai
 * para POST /api/pdf/html, que desenha num Chrome sem tela e devolve o PDF.
 *
 * Robustez: se o servidor falhar (fora do ar, tempo esgotado, etc.), quem usa
 * gerarPdfComReserva() recebe o PDF pelo método antigo (@react-pdf no
 * navegador) — o usuário nunca fica sem documento.
 */
import React from 'react';

const ARIMO_FONTS: { file: string; weight: number; range: string }[] = [
  // Arimo = mesma métrica da Arial (o servidor Linux não tem Arial). Licença OFL.
  { file: 'arimo-latin-400-normal.woff2', weight: 400, range: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
  { file: 'arimo-latin-700-normal.woff2', weight: 700, range: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
  { file: 'arimo-latin-ext-400-normal.woff2', weight: 400, range: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF' },
  { file: 'arimo-latin-ext-700-normal.woff2', weight: 700, range: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF' },
];

const dataUrlCache = new Map<string, Promise<string>>();

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function toDataUrl(url: string): Promise<string> {
  if (!dataUrlCache.has(url)) {
    const p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
        return r.blob();
      })
      .then(blobToDataUrl);
    p.catch(() => dataUrlCache.delete(url));
    dataUrlCache.set(url, p);
  }
  return dataUrlCache.get(url)!;
}

async function buildFontCss(): Promise<string> {
  const faces = await Promise.all(
    ARIMO_FONTS.map(async (f) => {
      const src = await toDataUrl(`/fonts/arimo/${f.file}`);
      return `@font-face{font-family:'Arial';font-style:normal;font-weight:${f.weight === 700 ? '600 900' : '100 500'};src:url(${src}) format('woff2');unicode-range:${f.range};}`;
    })
  );
  return faces.join('\n');
}

// CSS do próprio app (Tailwind/preflight etc.), para o HTML ter a mesma base
// de estilos da tela. @font-face/@import ficam de fora (o servidor não acessa
// a internet; as fontes do documento são embutidas acima).
function collectAppCss(): string {
  const parts: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList | null = null;
    try { rules = sheet.cssRules; } catch { continue; }
    if (!rules) continue;
    for (const rule of Array.from(rules)) {
      if (rule.type === CSSRule.FONT_FACE_RULE || rule.type === CSSRule.IMPORT_RULE) continue;
      // Regras de impressão de outras telas não podem afetar o PDF (o Chrome gera o PDF em modo "print").
      if (rule.type === CSSRule.MEDIA_RULE && /print/i.test((rule as CSSMediaRule).conditionText || (rule as CSSMediaRule).media?.mediaText || '')) continue;
      parts.push(rule.cssText);
    }
  }
  return parts.join('\n');
}

function decodeAttr(v: string): string {
  return v.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

async function inlineImages(markup: string): Promise<string> {
  const srcs = new Set<string>();
  markup.replace(/\ssrc="([^"]+)"/g, (_m, v) => { srcs.add(v); return _m; });
  const map = new Map<string, string>();
  await Promise.all(
    Array.from(srcs).map(async (raw) => {
      if (raw.startsWith('data:')) return;
      const url = decodeAttr(raw);
      try {
        map.set(raw, await toDataUrl(url));
      } catch (err) {
        console.warn('[htmlPdfServer] imagem não embutida:', url, err);
      }
    })
  );
  return markup.replace(/\ssrc="([^"]+)"/g, (m, v) => (map.has(v) ? ` src="${map.get(v)}"` : m));
}

/** Monta o HTML completo (com estilos, fontes e imagens embutidos) de um componente de pré-visualização. */
export async function buildPreviewHtml(element: React.ReactElement): Promise<string> {
  const { renderToStaticMarkup } = await import('react-dom/server');
  const markup = await inlineImages(renderToStaticMarkup(element));
  const fontCss = await buildFontCss();
  const appCss = collectAppCss();
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><style>${appCss}</style><style>${fontCss}</style></head><body style="background:#fff"><div id="pdf-root">${markup}</div></body></html>`;
}

/** Envia o HTML para o servidor e devolve o PDF. Lança erro se o servidor falhar. */
export async function htmlToPdfOnServer(html: string, timeoutMs = 45000): Promise<Blob> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch('/api/pdf/html', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html }),
      signal: ctrl.signal,
      credentials: 'same-origin',
    });
    if (!res.ok) {
      const err: any = new Error(`Servidor de PDF respondeu ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const blob = await res.blob();
    if (blob.size < 500) throw new Error('PDF do servidor veio vazio');
    return blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tenta gerar o PDF no servidor a partir da pré-visualização (1 nova
 * tentativa em falhas momentâneas). Se não der, usa `reserva` (o PDF antigo,
 * gerado no navegador).
 */
export async function gerarPdfComReserva(
  previewElement: React.ReactElement,
  reserva: () => Promise<Blob>
): Promise<{ blob: Blob; via: 'servidor' | 'navegador' }> {
  const inicio = Date.now();
  try {
    const html = await buildPreviewHtml(previewElement);
    for (let tentativa = 1; tentativa <= 2; tentativa++) {
      try {
        return { blob: await htmlToPdfOnServer(html), via: 'servidor' };
      } catch (err: any) {
        const status = err?.status as number | undefined;
        const definitivo = status === 400 || status === 401 || status === 403 || status === 413;
        console.warn(`[htmlPdfServer] tentativa ${tentativa} falhou:`, err?.message || err);
        if (definitivo || Date.now() - inicio > 25000) break;
      }
    }
  } catch (err) {
    console.warn('[htmlPdfServer] não foi possível montar o HTML:', err);
  }
  console.warn('[htmlPdfServer] usando o PDF gerado no navegador (reserva).');
  return { blob: await reserva(), via: 'navegador' };
}

/** Documento Energisa (Solicitação de Acesso + Memorial + Levantamento de Carga). */
export async function gerarEnergisaGDPdf(projectData: Record<string, any>) {
  const { EnergisaGDPreview } = await import('@/components/templates/EnergisaGDPreview');
  return gerarPdfComReserva(
    React.createElement(EnergisaGDPreview, { projectData }),
    async () => {
      const { pdf } = await import('@react-pdf/renderer');
      const { EnergisaGDPDF } = await import('@/components/templates/EnergisaGDPDF');
      return pdf(React.createElement(EnergisaGDPDF, { projectData }) as any).toBlob();
    }
  );
}
