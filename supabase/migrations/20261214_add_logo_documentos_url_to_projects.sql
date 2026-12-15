-- Logo escolhida (empresa ou alguma da galeria tenant_logos) para os
-- documentos deste projeto especifico. Vazio = usa a logo padrao da empresa
-- (configs.logo_empresa_url), comportamento atual preservado.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS logo_documentos_url TEXT;
