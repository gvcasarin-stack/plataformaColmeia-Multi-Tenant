import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { existsSync } from 'fs';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Gera PDF a partir do HTML da pré-visualização, com Chrome sem tela
// (puppeteer-core + @sparticuz/chromium na Vercel). Assim o PDF sai idêntico
// ao que o usuário vê na tela, sem precisar manter um segundo desenho do
// documento em @react-pdf.
//
// O navegador recebe um HTML já completo (imagens e fontes embutidas em
// data:), e TODA requisição de rede é bloqueada — ele só desenha o que veio
// no corpo. Quem chama (src/lib/utils/htmlPdfServer.ts) tem plano B: se esta
// rota falhar, o PDF é gerado no navegador pelo método antigo.

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_HTML_BYTES = 4 * 1024 * 1024; // limite de corpo das funções da Vercel é ~4,5 MB

// Mesma leitura de sessão de /api/maps/satellite: o login grava a sessão no
// cookie "supabase.auth.token" (storageKey personalizado).
async function getLoggedUser() {
  const cookieStore = cookies();
  const custom = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: { name: 'supabase.auth.token' },
      cookies: {
        get(name: string) { return cookieStore.get(name)?.value; },
        set() { /* rota só lê a sessão */ },
        remove() { /* rota só lê a sessão */ },
      },
    }
  );
  const { data: { user } } = await custom.auth.getUser();
  if (user) return user;
  const { data: { user: userDefault } } = await createSupabaseServerClient().auth.getUser();
  return userDefault;
}

// Na Vercel (Linux) usa o Chromium do @sparticuz/chromium; rodando local
// (Windows/Mac) usa o Chrome/Edge instalado na máquina.
async function launchBrowser() {
  const puppeteer = (await import('puppeteer-core')).default;
  const isLambda = process.platform === 'linux' || !!process.env.VERCEL;

  if (isLambda) {
    const chromium = (await import('@sparticuz/chromium')).default;
    return puppeteer.launch({
      args: chromium.args,
      executablePath: await chromium.executablePath(),
      headless: true,
      defaultViewport: { width: 1400, height: 1000 },
    });
  }

  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean) as string[];
  const executablePath = candidates.find((p) => existsSync(p));
  if (!executablePath) throw new Error('Chrome/Edge não encontrado para gerar PDF localmente');
  return puppeteer.launch({ executablePath, headless: true, defaultViewport: { width: 1400, height: 1000 } });
}

// Roda DENTRO da página (texto JS puro, para o compilador do Next não mexer).
// Divide o documento em folhas (cada elemento [data-pdf-sheet] inicia uma
// folha), remove o que não é impresso ([data-pdf-ignore], ex.: botões) e
// reduz cada folha só o necessário para caber numa página A4 — retrato para
// containers de até 1000 px de largura, paisagem para os mais largos (folhas
// 5-7 da Energisa = 1300 px). O zoom do CSS refaz o layout, então o PDF
// continua vetorial (texto selecionável) e com as mesmas quebras de linha.
const PAGINATE_JS = `(function (opts) {
  var st = document.createElement('style');
  st.textContent =
    '@page port { size: A4 portrait; margin: ' + opts.marginMm + 'mm; }' +
    '@page land { size: A4 landscape; margin: ' + opts.marginMm + 'mm; }' +
    '.pdf-port { page: port; } .pdf-land { page: land; }' +
    'html, body { margin: 0; padding: 0; background: #fff; }';
  document.head.appendChild(st);

  Array.prototype.forEach.call(document.querySelectorAll('[data-pdf-ignore]'), function (el) { el.remove(); });

  var root = document.getElementById('pdf-root');
  if (!root) return 0;
  var containers = Array.prototype.slice.call(root.children);
  var sheets = [];

  containers.forEach(function (container) {
    var maxW = parseFloat(getComputedStyle(container).maxWidth) || container.getBoundingClientRect().width;
    var landscape = maxW > 1000;
    var nodes = Array.prototype.slice.call(container.childNodes);
    var current = null;
    function startSheet() {
      var s = document.createElement('div');
      s.className = 'pdf-sheet ' + (landscape ? 'pdf-land' : 'pdf-port');
      s.setAttribute('style', container.getAttribute('style') || '');
      s.style.width = maxW + 'px';
      s.style.maxWidth = 'none';
      s.style.margin = '0 auto';
      s.setAttribute('data-landscape', landscape ? '1' : '0');
      sheets.push(s);
      return s;
    }
    nodes.forEach(function (node) {
      if (node.nodeType === 1 && node.hasAttribute('data-pdf-sheet')) {
        current = startSheet();
        return; // o rótulo "Folha N de 7" é só da tela
      }
      if (!current) {
        if (node.nodeType !== 1 && !(node.textContent || '').trim()) return;
        current = startSheet();
      }
      current.appendChild(node);
    });
  });

  root.innerHTML = '';
  sheets.forEach(function (s) { root.appendChild(s); });

  sheets.forEach(function (s, i) {
    var land = s.getAttribute('data-landscape') === '1';
    var pageW = land ? opts.landW : opts.portW;
    var pageH = land ? opts.landH : opts.portH;
    var zoom = Math.min(pageW / s.scrollWidth, pageH / s.scrollHeight, 1) * 0.99;
    s.style.zoom = String(zoom);
    // Confere depois do zoom (arredondamentos podem empurrar a última linha
    // para uma página extra) e reduz mais um pouco se ainda não couber.
    for (var k = 0; k < 10; k++) {
      var r = s.getBoundingClientRect();
      if (r.height <= pageH && r.width <= pageW) break;
      zoom = zoom * Math.min(pageH / r.height, pageW / r.width, 1) * 0.99;
      s.style.zoom = String(zoom);
    }
    if (i < sheets.length - 1) s.style.breakAfter = 'page';
  });
  return sheets.length;
})`;

export async function POST(request: NextRequest) {
  const user = await getLoggedUser();
  if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });

  let html = '';
  try {
    const body = await request.json();
    html = String(body?.html || '');
  } catch {
    return NextResponse.json({ error: 'Corpo inválido' }, { status: 400 });
  }
  if (!html || Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
    return NextResponse.json({ error: 'HTML ausente ou grande demais' }, { status: 400 });
  }

  return renderPdf(html);
}

// Diagnóstico: confere se o Chrome sobe e gera um PDF simples. Só responde em
// deploys de preview e no dev local — em produção devolve 404.
export async function GET() {
  const isProd = process.env.VERCEL_ENV === 'production' || (!process.env.VERCEL && process.env.NODE_ENV === 'production');
  if (isProd) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const html = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="pdf-root">'
    + '<div style="max-width:900px;font-family:Arial,sans-serif"><div data-pdf-sheet=""></div>'
    + '<table style="border-collapse:collapse;width:100%"><tr><td style="border:1px solid #aaa;padding:4px">Teste de PDF no servidor — acentuação: ÇÃÉÍÕÚ</td></tr></table>'
    + '</div></div></body></html>';
  return renderPdf(html);
}

async function renderPdf(html: string) {
  let browser: any = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();

    // Nada sai da página: só data: (imagens/fontes embutidas) é permitido.
    await page.setRequestInterception(true);
    page.on('request', (req: any) => {
      const url: string = req.url();
      if (url.startsWith('data:') || url === 'about:blank') req.continue();
      else req.abort();
    });
    // Scripts que viessem no HTML não rodam (a paginação abaixo roda pelo
    // próprio puppeteer, não pela página).
    await page.setJavaScriptEnabled(false);

    await page.setContent(html, { waitUntil: 'load', timeout: 30000 });
    await page.evaluate('document.fonts && document.fonts.ready');

    // Área útil da A4 com margem de 8 mm, em px CSS (96 dpi). -4 px de folga
    // para nenhum arredondamento empurrar a folha para uma página extra.
    const marginMm = 8;
    const mm = 96 / 25.4;
    const portW = (210 - 2 * marginMm) * mm - 4;
    const portH = (297 - 2 * marginMm) * mm - 4;
    const opts = { marginMm, portW, portH, landW: portH, landH: portW };
    const sheets = await page.evaluate(`${PAGINATE_JS}(${JSON.stringify(opts)})`);
    if (!sheets) throw new Error('HTML sem #pdf-root');

    const pdf = await page.pdf({
      printBackground: true,
      preferCSSPageSize: true,
      timeout: 30000,
    });

    return new NextResponse(Buffer.from(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    console.error('[api/pdf/html] erro ao gerar PDF:', err?.message || err);
    return NextResponse.json({ error: 'Falha ao gerar PDF no servidor' }, { status: 500 });
  } finally {
    if (browser) {
      try { await browser.close(); } catch { /* ignore */ }
    }
  }
}
