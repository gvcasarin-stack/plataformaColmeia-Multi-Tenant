-- Galeria de logos de clientes por tenant (preferencias > Documentos), para uso
-- alternativo a logo_empresa_url (configs) nos documentos de um projeto
-- especifico. So o service role (rotas /api/admin/config/logos) le e grava.
CREATE TABLE IF NOT EXISTS tenant_logos (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL,
  nome       TEXT NOT NULL,
  url        TEXT NOT NULL,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_logos_tenant ON tenant_logos(tenant_id);

ALTER TABLE tenant_logos ENABLE ROW LEVEL SECURITY;
