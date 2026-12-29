-- Energisa GD: Fator de Potência do PADRÃO DE ENTRADA (diferente do fator de
-- potência do inversor). Usado no campo "Fator de Potência:" do documento
-- "Solicitação de Acesso + Memorial + Levantamento de Carga (Energisa)".
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS fator_potencia_padrao_entrada TEXT;
