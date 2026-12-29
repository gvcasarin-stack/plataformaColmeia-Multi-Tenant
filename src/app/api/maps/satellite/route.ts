import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Imagem de satélite da Planta de Situação.
//
// Usa a Google Maps Static API (mesma imagem do Google Maps). A chave fica só
// no servidor (GOOGLE_MAPS_STATIC_KEY, sem NEXT_PUBLIC_) e a rota só atende
// usuários logados, para ninguém de fora consumir a cota.
//
// Equivalência com o recorte usado antes (Mapbox 800x520@2x exibido com
// objectFit "cover" num quadro QUADRADO = só o quadrado central 520x520 aparece):
// a Mapbox usa tiles de 512 px e o Google de 256 px, então o zoom Z da Mapbox
// equivale ao zoom Z+1 do Google. Pedindo 520x520 (scale=2 → 1040x1040 px) no
// zoom Z+1, a área mostrada e a nitidez ficam iguais às de antes — polígono,
// marcadores e tarjas salvos em % continuam no mesmo lugar.
//
// Sem a chave do Google, ou se o Google falhar, redireciona para a imagem da
// Mapbox de antes (plano B), para a planta nunca ficar sem mapa.

function mapboxFallbackUrl(lat: number, lng: number, zoom: number): string | null {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token) return null;
  return `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/${lng.toFixed(6)},${lat.toFixed(6)},${zoom},0/800x520@2x?access_token=${token}`;
}

function fallback(lat: number, lng: number, zoom: number, motivo: string) {
  const url = mapboxFallbackUrl(lat, lng, zoom);
  if (url) return NextResponse.redirect(url, 302);
  return NextResponse.json({ error: `Imagem de satélite indisponível (${motivo})` }, { status: 503 });
}

export async function GET(request: NextRequest) {
  const supabase = createSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const lat = Number(sp.get('lat'));
  const lng = Number(sp.get('lng'));
  const zoom = Number(sp.get('zoom'));
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lng) || lng < -180 || lng > 180 ||
      !Number.isInteger(zoom) || zoom < 1 || zoom > 21) {
    return NextResponse.json({ error: 'Parâmetros inválidos' }, { status: 400 });
  }

  const key = process.env.GOOGLE_MAPS_STATIC_KEY;
  if (!key) return fallback(lat, lng, zoom, 'chave do Google não configurada');

  const googleUrl = 'https://maps.googleapis.com/maps/api/staticmap'
    + `?center=${lat.toFixed(6)},${lng.toFixed(6)}`
    + `&zoom=${zoom + 1}`
    + '&size=520x520&scale=2&maptype=satellite&format=jpg'
    + `&key=${encodeURIComponent(key)}`;

  try {
    const resp = await fetch(googleUrl, { cache: 'no-store' });
    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok || !contentType.startsWith('image/')) {
      return fallback(lat, lng, zoom, `Google respondeu ${resp.status}`);
    }
    const body = await resp.arrayBuffer();
    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        // Cache só no navegador do próprio usuário (sem cache compartilhado).
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch {
    return fallback(lat, lng, zoom, 'falha ao contatar o Google');
  }
}
