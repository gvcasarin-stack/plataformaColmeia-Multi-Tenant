// Tipos para os arrays de equipamentos
export interface ModuloItem {
  catalog_id?: string;
  fabricante: string;
  modelo: string;
  potencia_wp: string;
  quantidade: string;
  voc?: string;
  isc?: string;
  vpmp?: string;
  ipmp?: string;
  eficiencia?: string;
  comprimento_m?: string;
  largura_m?: string;
  area_unitaria_m2?: string;
  peso_kg?: string;
  total_strings?: string;
  strings_modulos?: string;
  area_m2?: string;
  is_microinversor?: string;
  // ✅ Marca se o equipamento já existia no local (ampliação de sistema) ou é
  // novo/adicionado nesta obra. Opcional — undefined = não classificado (comportamento
  // atual, sem tag exibida).
  status?: 'existente' | 'novo';
}

// Config de uma string individual (modelo de módulo + quantidade)
export interface StringConfig {
  modulo_idx: number;  // índice em modulosList (0-based)
  quantidade: number;  // módulos nesta string
}

// Config de arranjo para cada unidade física de um inversor
export interface InversorUnitConfig {
  modulo_idx: number;      // índice padrão / fallback para migração
  total_strings: number;
  strings_modulos: string; // JSON de StringConfig[] (novo) ou number[] (legado)
}

// Parseia strings_modulos suportando formato antigo (number[]) e novo (StringConfig[])
export function parseStringsModulos(raw: string, defaultModuloIdx = 0): StringConfig[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [];
    if (typeof parsed[0] === 'object' && parsed[0] !== null && 'quantidade' in parsed[0]) {
      return parsed as StringConfig[];
    }
    // Formato legado: number[] ou string[] — migra para StringConfig[]
    return parsed.map((n: any) => ({
      modulo_idx: defaultModuloIdx,
      quantidade: parseInt(String(n)) || 0,
    }));
  } catch {
    return [];
  }
}

export interface InversorItem {
  catalog_id?: string;
  fabricante: string;
  modelo: string;
  potencia: string;
  quantidade: string;
  potencia_max_saida?: string;
  tensao?: string;
  tensao_max_ca?: string;
  tensao_min_ca?: string;
  faixa_tensao?: string;
  vcc_max?: string;
  icc_max?: string;
  vpmp_max?: string;
  vpmp_min?: string;
  vcc_partida?: string;
  corrente_nominal?: string;
  quantidade_mppt?: string;
  entradas_por_mppt?: string;
  tipo_conexao_saida?: string;
  fator_potencia?: string;
  rendimento?: string;
  dht_corrente?: string;
  disjuntor_ca_corrente_a?: string;
  disjuntor_ca_polos?: string;
  cabo_ca_material_isolacao?: string;
  cabo_ca_material_cabo?: string;
  tipo_conexao_rede_ca?: string;
  cabo_ca_secao_mm2?: string;
  cabo_ca_secao_fase_mm2?: string;
  cabo_ca_secao_neutro_mm2?: string;
  cabo_ca_secao_terra_mm2?: string;
  cabo_ca_metodo_instalacao?: string;
  cabo_ca_capacidade_corrente_a?: string;
  cabo_ca_capacidade_corrente_corrigida_a?: string;
  cabo_ca_fator_temperatura?: string;
  cabo_ca_fator_agrupamento?: string;
  units_config?: InversorUnitConfig[]; // config por unidade física
  // ✅ Marca se o equipamento já existia no local (ampliação de sistema) ou é
  // novo/adicionado nesta obra. Opcional — undefined = não classificado (comportamento
  // atual, sem tag exibida).
  status?: 'existente' | 'novo';
}

// Item da Relação de Carga (Folha 2 do Formulário de Solicitação de Acesso — Energisa)
export interface CargaItem {
  quantidade: string;
  equipamento: string;
  potencia_unitaria_w: string;
  fator_demanda: string;
}

function parseNum(val: string | number | undefined): number {
  if (val === undefined || val === null || val === '') return 0;
  return parseFloat(String(val).replace(',', '.')) || 0;
}

function parseJsonList<T>(raw: any): T[] {
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as T[];
  } catch { /* ignore */ }
  return [];
}

// Descarta entradas "fantasma": blocos adicionados na UI (Equipamento +N) e nunca
// preenchidos, sem fabricante/modelo/potência — só os campos com valor padrão
// automático (quantidade, faixa de tensão etc.). Evitam linhas vazias nos documentos
// gerados a partir de listas já salvas no banco.
export function isModuloPreenchido(m: ModuloItem): boolean {
  return !!(m.fabricante || m.modelo || m.potencia_wp);
}

export function isInversorPreenchido(i: InversorItem): boolean {
  return !!(i.fabricante || i.modelo || i.potencia);
}

// Retorna todos os módulos do projeto (novo formato ou fallback para campos antigos)
export function getAllModulos(pd: Record<string, any> | undefined): ModuloItem[] {
  if (!pd) return [];
  const lista = parseJsonList<ModuloItem>(pd.modulos_lista).filter(isModuloPreenchido);
  if (lista.length > 0) return lista;

  // Fallback: campos individuais antigos
  const fabricante = String(pd.modulos_fabricante || '');
  const modelo = String(pd.modulos_modelo || '');
  const potencia_wp = String(pd.modulos_potencia_wp || '');
  const quantidade = String(pd.modulos_quantidade || '1');
  if (!fabricante && !modelo && !potencia_wp) return [];
  return [{
    fabricante,
    modelo,
    potencia_wp,
    quantidade,
    voc: String(pd.modulos_voc || ''),
    isc: String(pd.modulos_isc || ''),
    vpmp: String(pd.modulos_vpmp || ''),
    ipmp: String(pd.modulos_ipmp || ''),
    eficiencia: String(pd.modulos_eficiencia || ''),
    comprimento_m: String(pd.modulos_comprimento_m || ''),
    largura_m: String(pd.modulos_largura_m || ''),
    area_unitaria_m2: String(pd.modulos_area_unitaria_m2 || ''),
    peso_kg: String(pd.modulos_peso_kg || ''),
    total_strings: String(pd.modulos_total_strings || ''),
    strings_modulos: String(pd.modulos_strings_modulos || '[]'),
    area_m2: String(pd.modulos_area_m2 || ''),
    is_microinversor: String(pd.modulos_microinversor || 'false'),
  }];
}

// Retorna todos os inversores do projeto (novo formato ou fallback)
export function getAllInversores(pd: Record<string, any> | undefined): InversorItem[] {
  if (!pd) return [];
  const lista = parseJsonList<InversorItem>(pd.inversores_lista).filter(isInversorPreenchido);
  if (lista.length > 0) return lista;

  // Fallback: campos individuais antigos
  const fabricante = String(pd.inversores_fabricante || '');
  const modelo = String(pd.inversores_modelo || '');
  const potencia = String(pd.inversores_potencia || '');
  const quantidade = String(pd.inversores_quantidade || '1');
  if (!fabricante && !modelo && !potencia) return [];
  return [{
    fabricante,
    modelo,
    potencia,
    quantidade,
    potencia_max_saida: String(pd.inversores_potencia_max_saida || ''),
    tensao: String(pd.inversores_tensao || ''),
    tensao_max_ca: String(pd.inversores_tensao_max_ca || ''),
    tensao_min_ca: String(pd.inversores_tensao_min_ca || ''),
    faixa_tensao: String(pd.inversores_faixa_tensao || ''),
    vcc_max: String(pd.inversores_vcc_max || ''),
    icc_max: String(pd.inversores_icc_max || ''),
    vpmp_max: String(pd.inversores_vpmp_max || ''),
    vpmp_min: String(pd.inversores_vpmp_min || ''),
    vcc_partida: String(pd.inversores_vcc_partida || ''),
    corrente_nominal: String(pd.inversores_corrente_nominal || ''),
    quantidade_mppt: String(pd.inversores_quantidade_mppt || ''),
    entradas_por_mppt: String(pd.inversores_entradas_por_mppt || ''),
    tipo_conexao_saida: String(pd.inversores_tipo_conexao_saida || ''),
    fator_potencia: String(pd.inversores_fator_potencia || ''),
    rendimento: String(pd.inversores_rendimento || ''),
    dht_corrente: String(pd.inversores_dht_corrente || ''),
    disjuntor_ca_corrente_a: String(pd.disjuntor_ca_corrente_a || ''),
    disjuntor_ca_polos: String(pd.disjuntor_ca_polos || ''),
    tipo_conexao_rede_ca: String(pd.tipo_conexao_rede_ca || ''),
  }];
}

// Primeiro módulo (para campos que só exibem um modelo)
export function getPrimaryModulo(pd: Record<string, any> | undefined): ModuloItem | null {
  const list = getAllModulos(pd);
  return list[0] ?? null;
}

// Primeiro inversor
export function getPrimaryInversor(pd: Record<string, any> | undefined): InversorItem | null {
  const list = getAllInversores(pd);
  return list[0] ?? null;
}

// Quantidade total de módulos (soma de todos os modelos × suas quantidades)
export function getTotalModulosQtd(pd: Record<string, any> | undefined): number {
  return getAllModulos(pd).reduce((acc, m) => acc + parseNum(m.quantidade), 0);
}

// Quantidade total de inversores
export function getTotalInversoresQtd(pd: Record<string, any> | undefined): number {
  return getAllInversores(pd).reduce((acc, i) => acc + parseNum(i.quantidade), 0);
}

// Potência de pico total (kWp) — soma de (Wp × qtd) de todos os modelos / 1000
export function getTotalKwp(pd: Record<string, any> | undefined): number {
  // Prioriza campo potencia já calculado
  const potenciaCalc = parseNum(pd?.potencia);
  if (potenciaCalc > 0) return potenciaCalc;
  return getAllModulos(pd).reduce((acc, m) => {
    return acc + (parseNum(m.potencia_wp) * parseNum(m.quantidade)) / 1000;
  }, 0);
}

// Potência nominal total dos inversores (kW) — soma de (kW × qtd) de todos os modelos
export function getTotalInversorKw(pd: Record<string, any> | undefined): number {
  return getAllInversores(pd).reduce((acc, i) => {
    return acc + parseNum(i.potencia) * parseNum(i.quantidade);
  }, 0);
}

// Potência de geração para documentos = min(kWp total, kW inversores total)
// Requer ambos os valores; retorna 0 quando dados de inversor não preenchidos
export function getPotenciaGeracao(pd: Record<string, any> | undefined): number {
  const kwp = getTotalKwp(pd);
  const invKw = getTotalInversorKw(pd);
  if (kwp <= 0 || invKw <= 0) return 0;
  return Math.min(kwp, invKw);
}

// Potência de pico total (kWp) calculada SEMPRE a partir da lista real de módulos
// cadastrados (Wp × qtd), ignorando o campo "potencia" do projeto (que pode ter sido
// preenchido/calculado em outro lugar e não refletir os módulos de fato cadastrados).
export function getTotalKwpFromModulos(pd: Record<string, any> | undefined): number {
  return getAllModulos(pd).reduce((acc, m) => {
    return acc + (parseNum(m.potencia_wp) * parseNum(m.quantidade)) / 1000;
  }, 0);
}

// Potência de geração real = min(kWp dos módulos cadastrados, kW dos inversores
// cadastrados) — variante de getPotenciaGeracao() que não usa o campo "potencia" do
// projeto como atalho, para documentos que precisam refletir exatamente o que foi
// cadastrado nas listas de módulos/inversores (ex: Anexo E e Anexo F da CPFL).
export function getPotenciaGeracaoReal(pd: Record<string, any> | undefined): number {
  const kwp = getTotalKwpFromModulos(pd);
  const invKw = getTotalInversorKw(pd);
  if (kwp <= 0 || invKw <= 0) return 0;
  return Math.min(kwp, invKw);
}

// Monta o texto de potência dos módulos de uma unidade de inversor a partir
// das strings configuradas — cada string pode referenciar um modelo de
// módulo diferente (ex.: mistura de módulos "existente" e "novo" numa
// ampliação). Se todas as strings usam o mesmo Wp, retorna "de X Wp cada";
// se há modelos com Wp diferentes, detalha a quantidade por grupo
// ("A de X Wp + B de Y Wp") em vez de assumir o Wp de um único modelo
// (bug anterior: sempre usava o módulo do índice padrão da unidade).
export function getModuloPotenciaLabel(
  strings: StringConfig[],
  modulosList: ModuloItem[],
  fallbackModuloIdx = 0,
): string {
  const groups: Record<string, number> = {};
  for (const st of strings) {
    const mod = modulosList[st.modulo_idx ?? fallbackModuloIdx];
    const wp = mod ? parseNum(mod.potencia_wp) : 0;
    if (wp > 0 && st.quantidade > 0) {
      const key = String(wp);
      groups[key] = (groups[key] || 0) + st.quantidade;
    }
  }
  const entries = Object.entries(groups).map(([wp, qtd]) => ({ wp: parseFloat(wp), qtd }));
  if (entries.length === 0) return '';
  if (entries.length === 1) return `de ${entries[0].wp} Wp cada`;
  return entries.map(e => `${e.qtd} de ${e.wp} Wp`).join(' + ');
}

// Rótulo de situação (EXISTENTE/NOVO) a partir de um ou mais equipamentos —
// usado para marcar blocos/itens que representam ampliação de sistema já existente.
// Retorna string vazia quando nenhum item tem status definido (comportamento atual).
export function getStatusTag(items: Array<{ status?: string }>): string {
  const set = new Set(items.map(i => i.status).filter(Boolean));
  if (set.size === 0) return '';
  if (set.size > 1) return '(EXISTENTE E NOVO)';
  return set.has('existente') ? '(EXISTENTE)' : '(NOVO)';
}

// Junta os valores de um campo de vários equipamentos: iguais aparecem uma vez,
// diferentes separados por " / " (ex.: "SAJ / GROWATT"). '' quando nenhum tem valor.
export function joinDistinct(values: Array<string | number | undefined | null>): string {
  const seen: string[] = [];
  for (const v of values) {
    const s = v === undefined || v === null ? '' : String(v).trim();
    if (s && !seen.some(x => x.toUpperCase() === s.toUpperCase())) seen.push(s);
  }
  return seen.join(' / ');
}

// Inversores por unidade física (um item com quantidade 2 vira 2 entradas), na mesma
// ordem em que os diagramas numeram INVERSOR 1, 2, ... e leem units_config[u].
export function getPhysicalInversores(pd: Record<string, any> | undefined): Array<{ inv: InversorItem; unit: number }> {
  const result: Array<{ inv: InversorItem; unit: number }> = [];
  for (const inv of getAllInversores(pd)) {
    const qty = parseInt(String(inv.quantidade || '1')) || 1;
    for (let u = 0; u < qty; u++) result.push({ inv, unit: u });
  }
  return result;
}

// Módulos usados nas strings de uma unidade de inversor, sem repetir modelo.
// Vazio quando a unidade não tem strings configuradas (projetos antigos).
export function getUnitModulos(inv: InversorItem, unit: number, modulosList: ModuloItem[]): ModuloItem[] {
  const cfg = inv.units_config?.[unit];
  if (!cfg?.strings_modulos) return [];
  const idxs: number[] = [];
  for (const st of parseStringsModulos(cfg.strings_modulos, cfg.modulo_idx ?? 0)) {
    const idx = st.modulo_idx ?? cfg.modulo_idx ?? 0;
    if (st.quantidade > 0 && modulosList[idx] && !idxs.includes(idx)) idxs.push(idx);
  }
  return idxs.map(i => modulosList[i]);
}

// Retorna todos os itens da Relação de Carga do projeto (Energisa)
export function getAllCargas(pd: Record<string, any> | undefined): CargaItem[] {
  if (!pd) return [];
  return parseJsonList<CargaItem>(pd.energisa_relacao_cargas);
}

// Potência total (kW) de um item da Relação de Carga: quantidade × pot. unitária (W) / 1000
export function getCargaPotenciaTotalKw(item: CargaItem): number {
  return (parseNum(item.quantidade) * parseNum(item.potencia_unitaria_w)) / 1000;
}

// Demanda (kW) de um item da Relação de Carga: potência total × fator de demanda
export function getCargaDemandaKw(item: CargaItem): number {
  return getCargaPotenciaTotalKw(item) * parseNum(item.fator_demanda);
}

// Soma da potência total (kW) de todos os itens da Relação de Carga
export function getTotalPotenciaCargas(list: CargaItem[]): number {
  return list.reduce((acc, item) => acc + getCargaPotenciaTotalKw(item), 0);
}

// Soma da demanda (kW) de todos os itens da Relação de Carga
export function getTotalDemandaCargas(list: CargaItem[]): number {
  return list.reduce((acc, item) => acc + getCargaDemandaKw(item), 0);
}

// Formata número para padrão BR com N casas decimais
export function fmtBR(val: number, decimals = 2): string {
  if (isNaN(val) || val === 0) return '0,' + '0'.repeat(decimals);
  return val.toFixed(decimals).replace('.', ',');
}
