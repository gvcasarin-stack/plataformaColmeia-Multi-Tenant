import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServiceRoleClient } from '@/lib/supabase/server';
import { headers } from 'next/headers';
import { randomUUID } from 'crypto';

// GET: lista a galeria de logos de clientes do tenant
export async function GET(request: NextRequest) {
  try {
    const headersList = headers();
    const tenantId = headersList.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Tenant não identificado' }, { status: 401 });
    }

    const supabase = createSupabaseServiceRoleClient();

    const { data, error } = await supabase
      .from('tenant_logos')
      .select('id, nome, url, created_at')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, items: data || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// POST: faz upload de uma nova logo de cliente e adiciona a galeria do tenant
export async function POST(request: NextRequest) {
  try {
    const headersList = headers();
    const tenantId = headersList.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Tenant não identificado' }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File;
    const nome = (formData.get('nome') as string || '').trim();

    if (!file) {
      return NextResponse.json({ error: 'Nenhum arquivo enviado' }, { status: 400 });
    }
    if (!nome) {
      return NextResponse.json({ error: 'Informe um nome para a logo' }, { status: 400 });
    }

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];
    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json({ error: 'Tipo não permitido. Use PNG, JPG, WebP ou SVG.' }, { status: 400 });
    }

    const supabase = createSupabaseServiceRoleClient();

    const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
    const path = `tenants/${tenantId}/logos-clientes/${randomUUID()}.${ext}`;

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const { error: uploadError } = await supabase.storage
      .from('project-files')
      .upload(path, buffer, { contentType: file.type, cacheControl: '3600', upsert: false });

    if (uploadError) {
      return NextResponse.json({ error: `Upload falhou: ${uploadError.message}` }, { status: 400 });
    }

    const { data: urlData } = supabase.storage.from('project-files').getPublicUrl(path);
    const url = urlData.publicUrl;

    const { data: inserted, error: insertError } = await supabase
      .from('tenant_logos')
      .insert([{ tenant_id: tenantId, nome, url }])
      .select('id, nome, url, created_at')
      .single();

    if (insertError) {
      return NextResponse.json({ error: `Erro ao salvar logo: ${insertError.message}` }, { status: 400 });
    }

    return NextResponse.json({ success: true, item: inserted });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// DELETE: remove uma logo da galeria do tenant
export async function DELETE(request: NextRequest) {
  try {
    const headersList = headers();
    const tenantId = headersList.get('x-tenant-id');
    if (!tenantId) {
      return NextResponse.json({ error: 'Tenant não identificado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'ID é obrigatório' }, { status: 400 });
    }

    const supabase = createSupabaseServiceRoleClient();

    const { data: existing } = await supabase
      .from('tenant_logos')
      .select('url')
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (existing?.url) {
      const marker = '/project-files/';
      const idx = existing.url.indexOf(marker);
      if (idx !== -1) {
        const path = existing.url.substring(idx + marker.length).split('?')[0];
        await supabase.storage.from('project-files').remove([path]);
      }
    }

    const { error } = await supabase
      .from('tenant_logos')
      .delete()
      .eq('id', id)
      .eq('tenant_id', tenantId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
