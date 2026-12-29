'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  ChevronDown, ChevronRight, Trash2, Loader2, CheckCircle2, Plus, X,
} from 'lucide-react';
import { parseStringsModulos, fmtBR } from '@/lib/utils/equipmentParser';
import type { ModuloItem, InversorItem, InversorUnitConfig, StringConfig } from '@/lib/utils/equipmentParser';
import { getCapacidadeCorrenteCA, getCapacidadeCorrenteCorrigidaCA, sugerirSecaoCA } from '@/lib/utils/nbr5410CaTables';
import type { EquipmentCatalogItem } from '@/lib/services/equipmentCatalogService';

type Tipo = 'modulo' | 'inversor';

// ─── helpers ────────────────────────────────────────────────────────────────

function n2s(v: number | null | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v).replace('.', ',');
}

function s2s(v: string | null | undefined): string {
  return v || '';
}

// DHT/THD de corrente é um limite máximo ("< 3"), mas o acervo técnico guarda
// só o número. parseFloat("< 3") dá NaN, então o "<" precisa ser ignorado ao
// converter para o acervo (senão vira null e o item aparece "desatualizado").
function parseDhtNum(v: string | undefined | null): number | null {
  const n = parseFloat(String(v || '').replace(/^[\s<≤]+/, '').replace(',', '.'));
  return isNaN(n) ? null : n;
}

// Ao puxar do acervo, preserva o texto atual do projeto (ex: "< 3") quando ele
// já corresponde ao número do acervo, ou quando o acervo não tem o valor.
function dhtFromCatalog(catVal: number | string | null | undefined, atual: string | undefined): string {
  const atualTxt = atual || '';
  if (catVal === null || catVal === undefined || catVal === '') return atualTxt || '< 3';
  const n = typeof catVal === 'number' ? catVal : parseFloat(String(catVal).replace(',', '.'));
  if (isNaN(n)) return atualTxt || '< 3';
  if (parseDhtNum(atualTxt) === n) return atualTxt;
  return `< ${n2s(n)}`;
}

// Sugere o disjuntor comercial mais próximo de 25% de margem de segurança
// acima da corrente nominal informada (NBR 5410). 30 A e 60 A ficam de fora
// da lista porque 32 A e 63 A são os valores realmente comerciais da série
// padrão de disjuntores — em caso de empate na distância, prevalece o maior
// valor (nunca arredonda para uma margem menor que a mais próxima possível).
function sugerirDisjuntorComercial(correnteNominal: number): number | undefined {
  const calc = correnteNominal * 1.25;
  const vals = [10, 16, 20, 25, 32, 40, 50, 63, 70, 80, 100, 125, 150, 175, 200, 250];
  let melhor: number | undefined;
  let melhorDist = Infinity;
  for (const v of vals) {
    const dist = Math.abs(v - calc);
    if (dist < melhorDist || (dist === melhorDist && melhor !== undefined && v > melhor)) {
      melhor = v;
      melhorDist = dist;
    }
  }
  return melhor;
}

// Campo texto com sufixo opcional — corrige borda quando não há sufixo
function Field({
  label, value, onChange, suffix, placeholder,
}: {
  label: string; value: string; onChange: (v: string) => void;
  suffix?: string; placeholder?: string;
}) {
  return (
    <div>
      <Label className="text-[11px] text-gray-500">{label}</Label>
      <div className="flex mt-0.5">
        <Input
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className={`h-7 text-xs${suffix ? ' rounded-r-none border-r-0' : ''}`}
        />
        {suffix && (
          <span className="h-7 px-2 flex items-center text-xs bg-gray-50 dark:bg-gray-800 border border-l-0 border-gray-300 dark:border-gray-600 rounded-r text-gray-500">
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}

// Campo select compacto
function SelectField({
  label, value, onChange, options, placeholder,
}: {
  label: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; placeholder?: string;
}) {
  return (
    <div>
      <Label className="text-[11px] text-gray-500">{label}</Label>
      <Select value={value || ''} onValueChange={onChange}>
        <SelectTrigger className="h-7 text-xs mt-0.5">
          <SelectValue placeholder={placeholder ?? 'Selecione'} />
        </SelectTrigger>
        <SelectContent position="popper" side="bottom" className="max-h-60">
          {options.map(o => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const TENSAO_OPTIONS = [
  { value: '127', label: '127 V' },
  { value: '220', label: '220 V' },
  { value: '380', label: '380 V' },
  { value: '800', label: '800 V' },
];

const TIPO_CONEXAO_OPTIONS = [
  { value: 'F+F+T', label: 'F+F+T' },
  { value: 'F+N+T', label: 'F+N+T' },
  { value: '3F+N+T', label: '3F+N+T' },
];

const DISJUNTOR_CORRENTE_OPTIONS = [
  10, 16, 20, 25, 30, 32, 40, 50, 60, 63, 70, 80, 100, 125, 150, 175, 200, 250,
].map(v => ({ value: String(v), label: `${v} A` }));

const DISJUNTOR_POLOS_OPTIONS = [
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
];

const AGRUPAMENTO_OPTIONS = [
  { value: '1', label: '1 (sem agrupamento)' },
  { value: '0,8', label: '0,8 (2 circuitos)' },
  { value: '0,7', label: '0,7 (3 circuitos)' },
  { value: '0,65', label: '0,65 (4 circuitos)' },
  { value: '0,6', label: '0,6 (5 circuitos)' },
  { value: '0,57', label: '0,57 (6 circuitos)' },
  { value: '0,54', label: '0,54 (7 circuitos)' },
  { value: '0,52', label: '0,52 (8 circuitos)' },
  { value: '0,5', label: '0,5 (9–11 circuitos)' },
  { value: '0,45', label: '0,45 (12–15 circuitos)' },
  { value: '0,41', label: '0,41 (16–19 circuitos)' },
  { value: '0,38', label: '0,38 (≥ 20 circuitos)' },
];

const STATUS_OPTIONS = [
  { value: 'novo', label: 'Novo' },
  { value: 'existente', label: 'Existente' },
];

// Cada fator é tabelado (NBR 5410, Tabela 40) para um material de isolação
// específico — PVC (máx. 70ºC) e EPR/XLPE (máx. 90ºC) têm fatores diferentes
// para a mesma temperatura ambiente, por isso o campo "material" aqui, usado
// para filtrar as opções de acordo com o Material de Isolação já selecionado.
const TEMP_FATOR_OPTIONS = [
  { value: '1,06', label: '1,06 (PVC 25ºC)', material: ['PVC 70ºC'] },
  { value: '1,04', label: '1,04 (EPR 25ºC)', material: ['EPR/XLPE 90ºC'] },
  { value: '0,96', label: '0,96 (EPR 35ºC)', material: ['EPR/XLPE 90ºC'] },
  { value: '0,94', label: '0,94 (PVC 35ºC)', material: ['PVC 70ºC'] },
  { value: '0,91', label: '0,91 (EPR 40ºC)', material: ['EPR/XLPE 90ºC'] },
  { value: '0,87', label: '0,87 (PVC/EPR 45ºC)', material: ['PVC 70ºC', 'EPR/XLPE 90ºC'] },
  { value: '0,82', label: '0,82 (EPR 50ºC)', material: ['EPR/XLPE 90ºC'] },
  { value: '0,79', label: '0,79 (PVC 45ºC)', material: ['PVC 70ºC'] },
  { value: '0,71', label: '0,71 (PVC 50ºC)', material: ['PVC 70ºC'] },
];

const BITOLA_CA_OPTIONS = [
  '0,5', '0,75', '1', '1,5', '2,5', '4', '6', '10', '16', '25', '35', '50',
  '70', '95', '120', '150', '185', '240', '300', '400', '500', '630', '800', '1000',
].map(v => ({ value: v, label: `${v} mm²` }));

const MATERIAL_ISOLACAO_CA_OPTIONS = [
  { value: 'PVC 70ºC', label: 'PVC 70ºC' },
  { value: 'EPR/XLPE 90ºC', label: 'EPR/XLPE 90ºC' },
];

const MATERIAL_CABO_CA_OPTIONS = [
  { value: 'Cobre', label: 'Cobre' },
  { value: 'Alumínio', label: 'Alumínio' },
];

const METODO_INSTALACAO_CA_OPTIONS = [
  { codigo: 'A1', descricao: 'Condutores isolados em eletroduto embutido em parede isolante' },
  { codigo: 'A2', descricao: 'Cabo multipolar em eletroduto embutido em parede isolante' },
  { codigo: 'B1', descricao: 'Condutores isolados em eletroduto aparente ou embutido em alvenaria' },
  { codigo: 'B2', descricao: 'Cabo multipolar em eletroduto aparente ou embutido em alvenaria' },
  { codigo: 'C', descricao: 'Cabos fixados diretamente sobre parede ou teto' },
  { codigo: 'D', descricao: 'Cabo multipolar em eletroduto enterrado no solo' },
  { codigo: 'E', descricao: 'Cabo multipolar ao ar livre' },
  { codigo: 'F', descricao: 'Cabos unipolares ao ar livre' },
  { codigo: 'G', descricao: 'Cabos unipolares ao ar livre, espaçados entre si' },
].map(({ codigo, descricao }) => ({ value: codigo, label: `${codigo} - ${descricao}` }));

// ─── Props ──────────────────────────────────────────────────────────────────

interface EquipamentoListItemModuloProps {
  tipo: 'modulo';
  item: ModuloItem;
  index: number;
  onUpdate: (updated: ModuloItem) => void;
  onRemove: () => void;
  hideStrings?: boolean;
  onAfterCatalogSave?: () => void;
  showStatus?: boolean;
}

interface EquipamentoListItemInversorProps {
  tipo: 'inversor';
  item: InversorItem;
  index: number;
  onUpdate: (updated: InversorItem) => void;
  onRemove: () => void;
  modulosList?: ModuloItem[];
  onAfterCatalogSave?: () => void;
  showStatus?: boolean;
}

type Props = EquipamentoListItemModuloProps | EquipamentoListItemInversorProps;

// ─── Component ──────────────────────────────────────────────────────────────

export function EquipamentoListItem(props: Props) {
  const { tipo, index, onRemove } = props;
  const hideStrings = tipo === 'modulo' ? ((props as EquipamentoListItemModuloProps).hideStrings ?? false) : false;
  const [expanded, setExpanded] = useState(false);
  const [savingToCatalog, setSavingToCatalog] = useState(false);
  const [catalogSaved, setCatalogSaved] = useState(false);
  // Última "foto" dos valores que vieram do catálogo (ao puxar um modelo, ou logo
  // após salvar/atualizar) — usada para detectar automaticamente se o usuário
  // editou algo depois e oferecer atualizar o catálogo (ver hasCatalogDrift).
  const [catalogSnapshot, setCatalogSnapshot] = useState<Record<string, any> | null>(null);
  const [updatingCatalog, setUpdatingCatalog] = useState(false);
  const [catalogUpdated, setCatalogUpdated] = useState(false);

  // Autocomplete state
  const [fabricanteInput, setFabricanteInput] = useState('');
  const [modeloInput, setModeloInput] = useState('');
  const [suggestions, setSuggestions] = useState<EquipmentCatalogItem[]>([]);
  const [loadingSugg, setLoadingSugg] = useState(false);
  const [showSugg, setShowSugg] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFabricanteInput(props.item.fabricante || '');
    setModeloInput(props.item.modelo || '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searchCatalog = useCallback(async (q: string) => {
    if (q.length < 2) { setSuggestions([]); return; }
    setLoadingSugg(true);
    try {
      const params = new URLSearchParams({ tipo, q });
      const resp = await fetch(`/api/admin/equipment-catalog?${params}`);
      const result = await resp.json();
      setSuggestions(result.data?.slice(0, 8) || []);
    } catch {
      setSuggestions([]);
    } finally {
      setLoadingSugg(false);
    }
  }, [tipo]);

  function handleFabricanteChange(val: string) {
    setFabricanteInput(val);
    updateField('fabricante', val);
    setShowSugg(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => searchCatalog(val), 300);
  }

  function handleModeloChange(val: string) {
    setModeloInput(val);
    updateField('modelo', val);
    setShowSugg(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => searchCatalog(fabricanteInput ? `${fabricanteInput} ${val}` : val), 300);
  }

  // Monta o mesmo "formato de comparação" (valores numéricos já convertidos) a
  // partir de um item do catálogo — usado como base do snapshot em fillFromCatalog.
  //
  // Colunas numéricas (numeric/decimal) do Postgres voltam da API do Supabase
  // como STRING (ex: "50.5"), não como number — comportamento do PostgREST para
  // preservar precisão. Sem a conversão abaixo, o snapshot guardava essas
  // strings enquanto buildCatalogPayload() (via parseFloat) produz numbers, e
  // JSON.stringify("50.5") !== JSON.stringify(50.5) fazia o catálogo aparecer
  // "desatualizado" mesmo logo após salvar, sem nenhuma edição real.
  function toNum(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    return isNaN(n) ? null : n;
  }
  function catalogPayloadFromCatItem(cat: EquipmentCatalogItem): Record<string, any> {
    return tipo === 'modulo'
      ? {
          tipo: 'modulo',
          fabricante: cat.fabricante, modelo: cat.modelo,
          potencia_wp: toNum(cat.potencia_wp), voc: toNum(cat.voc), isc: toNum(cat.isc),
          vpmp: toNum(cat.vpmp), ipmp: toNum(cat.ipmp), eficiencia: toNum(cat.eficiencia),
          comprimento_m: toNum(cat.comprimento_m), largura_m: toNum(cat.largura_m),
          area_unitaria_m2: toNum(cat.area_unitaria_m2), peso_kg: toNum(cat.peso_kg),
        }
      : {
          tipo: 'inversor',
          fabricante: cat.fabricante, modelo: cat.modelo,
          potencia_kw: toNum(cat.potencia_kw), potencia_max_saida: toNum(cat.potencia_max_saida),
          tensao: cat.tensao ?? null, tensao_max_ca: toNum(cat.tensao_max_ca), tensao_min_ca: toNum(cat.tensao_min_ca),
          faixa_tensao: cat.faixa_tensao ?? null, vcc_max: toNum(cat.vcc_max), icc_max: toNum(cat.icc_max),
          vpmp_max: toNum(cat.vpmp_max), vpmp_min: toNum(cat.vpmp_min), vcc_partida: toNum(cat.vcc_partida),
          corrente_nominal: toNum(cat.corrente_nominal), quantidade_mppt: toNum(cat.quantidade_mppt),
          entradas_por_mppt: toNum(cat.entradas_por_mppt), tipo_conexao_saida: cat.tipo_conexao_saida ?? null,
          fator_potencia: cat.fator_potencia ?? null, rendimento: toNum(cat.rendimento), dht_corrente: toNum(cat.dht_corrente),
        };
  }

  function fillFromCatalog(cat: EquipmentCatalogItem) {
    setFabricanteInput(cat.fabricante);
    setModeloInput(cat.modelo);
    setSuggestions([]);
    setShowSugg(false);
    setCatalogSnapshot(catalogPayloadFromCatItem(cat));

    if (tipo === 'modulo') {
      const updated: ModuloItem = {
        catalog_id: cat.id,
        fabricante: cat.fabricante,
        modelo: cat.modelo,
        potencia_wp: n2s(cat.potencia_wp),
        quantidade: (props.item as ModuloItem).quantidade || '1',
        voc: n2s(cat.voc),
        isc: n2s(cat.isc),
        vpmp: n2s(cat.vpmp),
        ipmp: n2s(cat.ipmp),
        eficiencia: n2s(cat.eficiencia),
        comprimento_m: n2s(cat.comprimento_m),
        largura_m: n2s(cat.largura_m),
        area_unitaria_m2: n2s(cat.area_unitaria_m2),
        peso_kg: n2s(cat.peso_kg),
        // Mantém campos de arranjo do item atual
        total_strings: (props.item as ModuloItem).total_strings || '',
        strings_modulos: (props.item as ModuloItem).strings_modulos || '[]',
        area_m2: '',
        is_microinversor: (props.item as ModuloItem).is_microinversor || 'false',
      };
      (props as EquipamentoListItemModuloProps).onUpdate(updated);
    } else {
      const updated: InversorItem = {
        catalog_id: cat.id,
        fabricante: cat.fabricante,
        modelo: cat.modelo,
        potencia: n2s(cat.potencia_kw),
        quantidade: (props.item as InversorItem).quantidade || '1',
        potencia_max_saida: n2s(cat.potencia_max_saida),
        tensao: s2s(cat.tensao),
        tensao_max_ca: n2s(cat.tensao_max_ca),
        tensao_min_ca: n2s(cat.tensao_min_ca),
        faixa_tensao: s2s(cat.faixa_tensao),
        vcc_max: n2s(cat.vcc_max),
        icc_max: n2s(cat.icc_max),
        vpmp_max: n2s(cat.vpmp_max),
        vpmp_min: n2s(cat.vpmp_min),
        vcc_partida: n2s(cat.vcc_partida),
        corrente_nominal: n2s(cat.corrente_nominal),
        quantidade_mppt: n2s(cat.quantidade_mppt),
        entradas_por_mppt: n2s(cat.entradas_por_mppt),
        tipo_conexao_rede_ca: s2s(cat.tipo_conexao_saida),
        fator_potencia: s2s(cat.fator_potencia),
        rendimento: n2s(cat.rendimento),
        dht_corrente: dhtFromCatalog(cat.dht_corrente, (props.item as InversorItem).dht_corrente),
        // Mantém campos de proteção e cabeamento do item atual
        disjuntor_ca_corrente_a: (props.item as InversorItem).disjuntor_ca_corrente_a || '',
        disjuntor_ca_polos: (props.item as InversorItem).disjuntor_ca_polos || '',
        cabo_ca_material_isolacao: (props.item as InversorItem).cabo_ca_material_isolacao || '',
        cabo_ca_secao_mm2: (props.item as InversorItem).cabo_ca_secao_mm2 || '',
        cabo_ca_secao_fase_mm2: (props.item as InversorItem).cabo_ca_secao_fase_mm2 || '',
        cabo_ca_secao_neutro_mm2: (props.item as InversorItem).cabo_ca_secao_neutro_mm2 || '',
        cabo_ca_secao_terra_mm2: (props.item as InversorItem).cabo_ca_secao_terra_mm2 || '',
        cabo_ca_capacidade_corrente_a: (props.item as InversorItem).cabo_ca_capacidade_corrente_a || '',
        cabo_ca_fator_temperatura: (props.item as InversorItem).cabo_ca_fator_temperatura || '',
        cabo_ca_fator_agrupamento: (props.item as InversorItem).cabo_ca_fator_agrupamento || '',
        cabo_ca_metodo_instalacao: (props.item as InversorItem).cabo_ca_metodo_instalacao || '',
      };
      (props as EquipamentoListItemInversorProps).onUpdate(updated);
    }
  }

  function updateField(field: string, value: string) {
    if (tipo === 'modulo') {
      (props as EquipamentoListItemModuloProps).onUpdate({
        ...(props.item as ModuloItem),
        [field]: value,
      });
    } else {
      (props as EquipamentoListItemInversorProps).onUpdate({
        ...(props.item as InversorItem),
        [field]: value,
      });
    }
  }

  // Auto-calcula area_m2 do módulo quando area_unitaria ou quantidade mudam e area_m2 está vazia
  const modAreaUnitaria = tipo === 'modulo' ? (props.item as ModuloItem).area_unitaria_m2 : undefined;
  const modQtd = tipo === 'modulo' ? (props.item as ModuloItem).quantidade : undefined;
  const modAreaM2 = tipo === 'modulo' ? (props.item as ModuloItem).area_m2 : undefined;

  useEffect(() => {
    if (tipo !== 'modulo') return;
    const m = props.item as ModuloItem;
    if (m.area_m2 && parseFloat(String(m.area_m2).replace(',', '.')) > 0) return;
    const unitArea = parseFloat(String(m.area_unitaria_m2 || '').replace(',', '.'));
    const qty = parseInt(String(m.quantidade || '1')) || 1;
    if (isNaN(unitArea) || unitArea <= 0) return;
    const calc = (unitArea * qty).toFixed(2).replace('.', ',');
    updateField('area_m2', calc);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modAreaUnitaria, modQtd]);

  // Auto-calcula disjuntor_ca_corrente_a a partir de corrente_nominal: preenche
  // quando vazio (comportamento original) e também recalcula quando a corrente
  // nominal muda depois de preenchida (ex.: troca de modelo de inversor) — do
  // contrário um disjuntor sugerido para a corrente antiga ficava "preso" e
  // desatualizado (abaixo da margem de 25% exigida) mesmo após a corrente
  // nominal mudar. Fora isso, o usuário continua podendo editar livremente.
  const invCorrNominal = tipo === 'inversor' ? (props.item as InversorItem).corrente_nominal : undefined;
  const prevInvCorrNominalRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (tipo !== 'inversor') return;
    const inv = props.item as InversorItem;
    const corrStr = inv.corrente_nominal || '';
    const isFirstRun = prevInvCorrNominalRef.current === undefined;
    const corrChanged = !isFirstRun && prevInvCorrNominalRef.current !== corrStr;
    prevInvCorrNominalRef.current = corrStr;

    if (inv.disjuntor_ca_corrente_a && !corrChanged) return;
    const corr = parseFloat(String(corrStr).replace(',', '.'));
    if (isNaN(corr) || corr <= 0) return;
    const nearest = sugerirDisjuntorComercial(corr);
    if (nearest !== undefined) updateField('disjuntor_ca_corrente_a', String(nearest));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invCorrNominal]);

  // Auto-calcula Cabeamento CA — Cap. de Corrente (A) (NBR 5410, Tabelas 36/37) a
  // partir de Material de Isolação + Material do Cabo + Seção da Fase + Método de
  // Instalação + Tipo de Conexão (nº de condutores carregados). Recalcula sempre
  // que uma dessas mudar — mesmo padrão (rápido, sem recalcular o resto do
  // formulário) usado no CC. Combinações ainda não tabeladas (ex.: métodos E/F/G)
  // mantêm o campo em preenchimento manual.
  const invIsolacaoCa = tipo === 'inversor' ? (props.item as InversorItem).cabo_ca_material_isolacao : undefined;
  const invMaterialCaboCa = tipo === 'inversor' ? (props.item as InversorItem).cabo_ca_material_cabo : undefined;
  const invSecaoFaseCa = tipo === 'inversor' ? (props.item as InversorItem).cabo_ca_secao_fase_mm2 : undefined;
  const invMetodoCa = tipo === 'inversor' ? (props.item as InversorItem).cabo_ca_metodo_instalacao : undefined;
  const invTipoConexaoCa = tipo === 'inversor' ? (props.item as InversorItem).tipo_conexao_rede_ca : undefined;

  useEffect(() => {
    if (tipo !== 'inversor') return;
    const calc = getCapacidadeCorrenteCA({
      isolacao: invIsolacaoCa,
      materialCabo: invMaterialCaboCa,
      secaoFaseMm2: invSecaoFaseCa,
      metodoInstalacao: invMetodoCa,
      tipoConexaoRedeCa: invTipoConexaoCa,
    });
    if (!calc) return;
    const inv = props.item as InversorItem;
    if (calc === inv.cabo_ca_capacidade_corrente_a) return;
    updateField('cabo_ca_capacidade_corrente_a', calc);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invIsolacaoCa, invMaterialCaboCa, invSecaoFaseCa, invMetodoCa, invTipoConexaoCa]);

  // Auto-calcula Cabeamento CA — Cap. de Corrente Corrigida (A) = capacidade básica
  // (acima) × Fator de Temperatura × Fator de Agrupamento. Campo separado da
  // capacidade básica para manter o valor de tabela auditável ao lado do valor
  // final já corrigido.
  const invCapBasicaCa = tipo === 'inversor' ? (props.item as InversorItem).cabo_ca_capacidade_corrente_a : undefined;
  const invFatorTempCa = tipo === 'inversor' ? (props.item as InversorItem).cabo_ca_fator_temperatura : undefined;
  const invFatorAgrupCa = tipo === 'inversor' ? (props.item as InversorItem).cabo_ca_fator_agrupamento : undefined;

  useEffect(() => {
    if (tipo !== 'inversor') return;
    const calc = getCapacidadeCorrenteCorrigidaCA({
      capacidadeBasicaA: invCapBasicaCa,
      fatorTemperatura: invFatorTempCa,
      fatorAgrupamento: invFatorAgrupCa,
    });
    if (!calc) return;
    const inv = props.item as InversorItem;
    if (calc === inv.cabo_ca_capacidade_corrente_corrigida_a) return;
    updateField('cabo_ca_capacidade_corrente_corrigida_a', calc);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invCapBasicaCa, invFatorTempCa, invFatorAgrupCa]);

  // Sugere a Seção Transversal do Condutor Fase (CA) quando ainda estiver vazia,
  // a partir de Material de Isolação + Material do Cabo + Método de Instalação +
  // Tipo de Conexão + Fator de Temperatura + Fator de Agrupamento, usando como
  // corrente-alvo o Disjuntor CA já definido (NBR 5410: a capacidade do cabo deve
  // suportar ao menos a corrente nominal do disjuntor que o protege). Preenche só
  // uma vez (campo vazio) — depois disso o usuário pode alterar livremente, como
  // qualquer outro campo sugerido do formulário.
  const invDisjCorrenteCa = tipo === 'inversor' ? (props.item as InversorItem).disjuntor_ca_corrente_a : undefined;

  useEffect(() => {
    if (tipo !== 'inversor') return;
    const inv = props.item as InversorItem;
    if (inv.cabo_ca_secao_fase_mm2) return;
    const sugestao = sugerirSecaoCA({
      isolacao: invIsolacaoCa,
      materialCabo: invMaterialCaboCa,
      metodoInstalacao: invMetodoCa,
      tipoConexaoRedeCa: invTipoConexaoCa,
      fatorTemperatura: invFatorTempCa,
      fatorAgrupamento: invFatorAgrupCa,
      correnteAlvoA: invDisjCorrenteCa,
    });
    if (!sugestao) return;
    updateField('cabo_ca_secao_fase_mm2', sugestao);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invIsolacaoCa, invMaterialCaboCa, invMetodoCa, invTipoConexaoCa, invFatorTempCa, invFatorAgrupCa, invDisjCorrenteCa]);

  // Sugere as Seções dos condutores Neutro e Terra (CA) a partir da Seção do
  // condutor Fase, quando ainda estiverem vazias: o Neutro sempre acompanha a
  // seção da Fase; o Terra acompanha a Fase até 35 mm² e, acima disso, pode
  // ser a metade da Fase (arredondada para a bitola comercial imediatamente
  // superior). Preenche só uma vez (campos vazios) — depois o usuário pode
  // alterar livremente, como os demais campos sugeridos do formulário. As
  // duas atualizações são aplicadas num único onUpdate para não se
  // sobrescreverem uma à outra.
  useEffect(() => {
    if (tipo !== 'inversor') return;
    const inv = props.item as InversorItem;
    const faseNum = parseFloat(String(invSecaoFaseCa || '').replace(',', '.'));
    if (isNaN(faseNum) || faseNum <= 0) return;

    const needNeutro = !inv.cabo_ca_secao_neutro_mm2;
    const needTerra = !inv.cabo_ca_secao_terra_mm2;
    if (!needNeutro && !needTerra) return;

    const updates: Partial<InversorItem> = {};
    if (needNeutro) updates.cabo_ca_secao_neutro_mm2 = invSecaoFaseCa as string;
    if (needTerra) {
      updates.cabo_ca_secao_terra_mm2 = faseNum <= 35
        ? (invSecaoFaseCa as string)
        : (BITOLA_CA_OPTIONS.find(o => parseFloat(o.value.replace(',', '.')) >= faseNum / 2)?.value
            ?? BITOLA_CA_OPTIONS[BITOLA_CA_OPTIONS.length - 1].value);
    }
    (props as EquipamentoListItemInversorProps).onUpdate({ ...inv, ...updates });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invSecaoFaseCa]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowSugg(false);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Propaga alteração no units_config do inversor
  function updateUnitsConfig(newConfig: InversorUnitConfig[]) {
    (props as EquipamentoListItemInversorProps).onUpdate({
      ...(props.item as InversorItem),
      units_config: newConfig,
    });
  }

  // Sincroniza comprimento de units_config com quantidade ao alterar
  const invQtdVal = tipo === 'inversor' ? (props.item as InversorItem).quantidade : undefined;
  const invUnitsLen = tipo === 'inversor' ? ((props.item as InversorItem).units_config || []).length : 0;

  useEffect(() => {
    if (tipo !== 'inversor') return;
    const inv = props.item as InversorItem;
    const qty = parseInt(String(inv.quantidade || '1')) || 1;
    const current = inv.units_config || [];
    if (current.length === qty) return;
    const synced: InversorUnitConfig[] = Array.from({ length: qty }, (_, i) =>
      current[i] ?? { modulo_idx: 0, total_strings: 0, strings_modulos: '[]' }
    );
    updateUnitsConfig(synced);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invQtdVal, invUnitsLen]);

  const m = props.item as ModuloItem;
  const inv = props.item as InversorItem;
  const modulosListProp = tipo === 'inversor' ? ((props as EquipamentoListItemInversorProps).modulosList || []) : [];

  // Potência total do módulo (Wp × quantidade / 1000 = kWp)
  const moduloPotenciaWp = parseFloat(String(m.potencia_wp || '0').replace(',', '.')) || 0;
  const moduloQuantidade = parseFloat(String(m.quantidade || '1').replace(',', '.')) || 1;
  const moduloTotalKwp = moduloPotenciaWp > 0 ? (moduloPotenciaWp * moduloQuantidade) / 1000 : 0;

  // Tag (NOVO)/(EXISTENTE) exibida no resumo quando a situação do equipamento
  // foi classificada (opcional — sem status definido, nenhuma tag aparece).
  const statusTag = (props.item as ModuloItem | InversorItem).status === 'existente'
    ? ' (EXISTENTE)'
    : (props.item as ModuloItem | InversorItem).status === 'novo'
    ? ' (NOVO)'
    : '';

  const inversorPotenciaKw = parseFloat(String(inv.potencia || '0').replace(',', '.')) || 0;

  const summaryLabel = tipo === 'modulo'
    ? (m.fabricante && m.modelo
      ? `${m.fabricante} / ${m.modelo}${m.potencia_wp ? ` — ${m.potencia_wp} Wp` : ''}${m.quantidade && m.quantidade !== '1' ? ` × ${m.quantidade}` : ''}${moduloTotalKwp > 0 ? ` — ${fmtBR(moduloTotalKwp, 3)} kWp` : ''}${statusTag}`
      : `Módulo ${index + 1}`)
    : (inv.fabricante && inv.modelo
      ? `${inv.fabricante} / ${inv.modelo}${inversorPotenciaKw > 0 ? ` — ${fmtBR(inversorPotenciaKw)} kW` : ''}${inv.quantidade && inv.quantidade !== '1' ? ` × ${inv.quantidade}` : ''}${statusTag}`
      : `Inversor ${index + 1}`);

  const isFilled = tipo === 'modulo'
    ? !!(m.fabricante && m.modelo && m.potencia_wp)
    : !!(inv.fabricante && inv.modelo && inv.potencia);

  const hasCatalogId = !!(props.item as any).catalog_id;

  // Monta o payload de catálogo a partir dos campos atuais do formulário — salva
  // exatamente o que estiver preenchido no momento (campos vazios viram null).
  // Reaproveitado tanto pra criar quanto pra atualizar, e pra comparar com o
  // snapshot (detecção de divergência).
  function buildCatalogPayload(): Record<string, any> {
    const parseN = (v: string | undefined | null) => {
      const n = parseFloat(String(v || '').replace(',', '.'));
      return isNaN(n) ? null : n;
    };
    return tipo === 'modulo'
      ? {
          tipo: 'modulo',
          fabricante: m.fabricante,
          modelo: m.modelo,
          potencia_wp: parseN(m.potencia_wp),
          voc: parseN(m.voc),
          isc: parseN(m.isc),
          vpmp: parseN(m.vpmp),
          ipmp: parseN(m.ipmp),
          eficiencia: parseN(m.eficiencia),
          comprimento_m: parseN(m.comprimento_m),
          largura_m: parseN(m.largura_m),
          area_unitaria_m2: parseN(m.area_unitaria_m2),
          peso_kg: parseN(m.peso_kg),
        }
      : {
          tipo: 'inversor',
          fabricante: inv.fabricante,
          modelo: inv.modelo,
          potencia_kw: parseN(inv.potencia),
          potencia_max_saida: parseN(inv.potencia_max_saida),
          tensao: inv.tensao || null,
          tensao_max_ca: parseN(inv.tensao_max_ca),
          tensao_min_ca: parseN(inv.tensao_min_ca),
          faixa_tensao: inv.faixa_tensao || null,
          vcc_max: parseN(inv.vcc_max),
          icc_max: parseN(inv.icc_max),
          vpmp_max: parseN(inv.vpmp_max),
          vpmp_min: parseN(inv.vpmp_min),
          vcc_partida: parseN(inv.vcc_partida),
          corrente_nominal: parseN(inv.corrente_nominal),
          quantidade_mppt: parseN(inv.quantidade_mppt),
          entradas_por_mppt: parseN(inv.entradas_por_mppt),
          tipo_conexao_saida: inv.tipo_conexao_saida || null,
          fator_potencia: inv.fator_potencia || null,
          rendimento: parseN(inv.rendimento),
          dht_corrente: parseDhtNum(inv.dht_corrente),
        };
  }

  // Divergência entre o que está preenchido agora e o que veio do catálogo (só é
  // avaliada quando já existe um snapshot desta sessão — puxado do catálogo ou
  // salvo/atualizado agora há pouco).
  const hasCatalogDrift = hasCatalogId && !!catalogSnapshot &&
    JSON.stringify(buildCatalogPayload()) !== JSON.stringify(catalogSnapshot);

  async function handleUpdateCatalog() {
    const catalogId = (props.item as any).catalog_id;
    if (!catalogId || updatingCatalog) return;
    setUpdatingCatalog(true);
    try {
      const payload = buildCatalogPayload();
      const resp = await fetch(`/api/admin/equipment-catalog/${catalogId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await resp.json();
      if (result.success && result.data) {
        setCatalogSnapshot(catalogPayloadFromCatItem(result.data));
        setCatalogUpdated(true);
        setTimeout(() => setCatalogUpdated(false), 3000);
      }
    } catch {
      // silent
    } finally {
      setUpdatingCatalog(false);
    }
  }

  async function handleSaveToCatalog() {
    if (savingToCatalog || hasCatalogId || !isFilled) return;
    setSavingToCatalog(true);
    try {
      const payload = buildCatalogPayload();
      const resp = await fetch('/api/admin/equipment-catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await resp.json();
      if (result.success && result.data?.id) {
        setCatalogSnapshot(catalogPayloadFromCatItem(result.data));
        if (tipo === 'modulo') {
          (props as EquipamentoListItemModuloProps).onUpdate({ ...m, catalog_id: result.data.id });
          (props as EquipamentoListItemModuloProps).onAfterCatalogSave?.();
        } else {
          (props as EquipamentoListItemInversorProps).onUpdate({ ...inv, catalog_id: result.data.id });
          (props as EquipamentoListItemInversorProps).onAfterCatalogSave?.();
        }
        setCatalogSaved(true);
        setTimeout(() => setCatalogSaved(false), 3000);
      }
    } catch {
      // silent
    } finally {
      setSavingToCatalog(false);
    }
  }

  // Strings por módulo (módulo)
  const totalStrings = parseInt(String(m.total_strings || '0')) || 0;
  let stringsModulos: string[] = [];
  try { stringsModulos = JSON.parse(m.strings_modulos || '[]'); } catch { stringsModulos = []; }

  // Botão "Salvar no catálogo" — colocado abaixo dos parâmetros elétricos (não
  // logo após Fabricante/Modelo/Potência) de propósito, pra que o fluxo natural
  // de preenchimento passe por esses campos antes de chegar no botão. Depois de
  // salvo/vinculado, vira "No catálogo" — ou, se algo for editado depois e
  // divergir do que está salvo, um botão pra atualizar o catálogo.
  const catalogButton = (
    <div className="flex justify-end mt-1">
      {hasCatalogId ? (
        hasCatalogDrift ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={updatingCatalog}
            onClick={handleUpdateCatalog}
            className="text-[11px] h-7 px-2 border-amber-300 text-amber-700 hover:bg-amber-50 hover:border-amber-400 dark:border-amber-700 dark:text-amber-400"
          >
            {updatingCatalog
              ? <><Loader2 className="h-3 w-3 mr-1 animate-spin" />Atualizando...</>
              : catalogUpdated
              ? <><CheckCircle2 className="h-3 w-3 mr-1" />Atualizado!</>
              : 'Catálogo desatualizado — Atualizar'
            }
          </Button>
        ) : (
          <span className="text-[11px] text-green-600 dark:text-green-400 flex items-center gap-1">
            <CheckCircle2 className="h-3 w-3" /> No catálogo
          </span>
        )
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!isFilled || savingToCatalog}
          onClick={handleSaveToCatalog}
          className={`text-[11px] h-7 px-2 transition-colors ${
            isFilled
              ? 'border-green-300 text-green-700 hover:bg-green-50 hover:border-green-400 dark:border-green-700 dark:text-green-400'
              : 'border-red-200 text-red-400 opacity-50 cursor-not-allowed dark:border-red-800 dark:text-red-600'
          }`}
        >
          {savingToCatalog
            ? <><Loader2 className="h-3 w-3 mr-1 animate-spin" />Salvando...</>
            : catalogSaved
            ? <><CheckCircle2 className="h-3 w-3 mr-1" />Salvo!</>
            : 'Salvar no catálogo'
          }
        </Button>
      )}
    </div>
  );

  // Validações de dimensionamento da Proteção/Cabeamento CA do inversor (NBR
  // 5410: Ib ≤ In ≤ Iz — a corrente de projeto deve ser ≤ corrente nominal do
  // disjuntor, que por sua vez deve ser ≤ capacidade de condução do cabo que
  // ele protege). Só aparecem quando os dois valores comparados já estiverem
  // preenchidos; são só um aviso visual, não bloqueiam nada.
  const invCorrNominalNum = parseFloat(String(inv.corrente_nominal || '').replace(',', '.'));
  const invDisjCorrenteNum = parseFloat(String(inv.disjuntor_ca_corrente_a || '').replace(',', '.'));
  const disjuntorMargem = (!isNaN(invCorrNominalNum) && invCorrNominalNum > 0 && !isNaN(invDisjCorrenteNum) && invDisjCorrenteNum > 0)
    ? {
        ok: invDisjCorrenteNum >= invCorrNominalNum,
        pct: Math.round(((invDisjCorrenteNum / invCorrNominalNum) - 1) * 100),
      }
    : null;

  const invCaboCorrigidaNum = parseFloat(String(inv.cabo_ca_capacidade_corrente_corrigida_a || '').replace(',', '.'));
  const caboMargem = (!isNaN(invDisjCorrenteNum) && invDisjCorrenteNum > 0 && !isNaN(invCaboCorrigidaNum) && invCaboCorrigidaNum > 0)
    ? {
        ok: invCaboCorrigidaNum >= invDisjCorrenteNum,
        pct: Math.round(((invCaboCorrigidaNum / invDisjCorrenteNum) - 1) * 100),
      }
    : null;

  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center gap-2 px-3 py-2 bg-gray-50 dark:bg-gray-800/50 cursor-pointer select-none"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded
          ? <ChevronDown className="h-4 w-4 text-gray-400 shrink-0" />
          : <ChevronRight className="h-4 w-4 text-gray-400 shrink-0" />}
        <span className="flex-1 text-sm text-gray-700 dark:text-gray-300 truncate">{summaryLabel}</span>
        {isFilled && <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />}
        <Button
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0 hover:text-red-500 shrink-0"
          onClick={e => { e.stopPropagation(); onRemove(); }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      {expanded && (
        <div className="p-3 space-y-3" ref={containerRef}>
          {/* Situação do equipamento (ampliação de sistema existente) — só aparece
              quando o Setup do Projeto está marcado como ampliação */}
          {props.showStatus && (
            <div className="w-40">
              <SelectField
                label="Situação do Equipamento"
                value={(props.item as ModuloItem | InversorItem).status || ''}
                onChange={v => updateField('status', v)}
                options={STATUS_OPTIONS}
                placeholder="Não definido"
              />
            </div>
          )}

          {/* Identificação + Autocomplete */}
          <div>
            <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Identificação</p>
            <div className="grid grid-cols-2 gap-2 mb-2">
              {/* Fabricante com autocomplete */}
              <div className="relative">
                <Label className="text-[11px] text-gray-500">Fabricante *</Label>
                <Input
                  value={fabricanteInput}
                  onChange={e => handleFabricanteChange(e.target.value)}
                  onFocus={() => fabricanteInput.length >= 2 && setShowSugg(true)}
                  placeholder={tipo === 'inversor' ? 'Ex: Fronius' : 'Ex: JA Solar'}
                  className="mt-0.5 h-7 text-xs"
                />
                {showSugg && (loadingSugg || suggestions.length > 0) && (
                  <div className="absolute z-50 left-0 right-0 top-full mt-0.5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded shadow-lg max-h-48 overflow-y-auto">
                    {loadingSugg
                      ? <div className="flex items-center gap-1.5 px-3 py-2 text-xs text-gray-400"><Loader2 className="h-3 w-3 animate-spin" /> Buscando...</div>
                      : suggestions.map(s => (
                        <button
                          key={s.id}
                          type="button"
                          className="w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 dark:hover:bg-blue-900/30 transition-colors"
                          onMouseDown={e => { e.preventDefault(); fillFromCatalog(s); }}
                        >
                          <span className="font-semibold text-gray-800 dark:text-gray-200">{s.fabricante}</span>
                          <span className="text-gray-400 mx-1">·</span>
                          <span className="text-gray-500 dark:text-gray-400">{s.modelo}</span>
                          {tipo === 'modulo' && s.potencia_wp && (
                            <Badge variant="outline" className="ml-1.5 text-[10px] py-0 h-4">{s.potencia_wp} Wp</Badge>
                          )}
                          {tipo === 'inversor' && s.potencia_kw && (
                            <Badge variant="outline" className="ml-1.5 text-[10px] py-0 h-4">{s.potencia_kw} kW</Badge>
                          )}
                        </button>
                      ))
                    }
                  </div>
                )}
              </div>

              {/* Modelo */}
              <div>
                <Label className="text-[11px] text-gray-500">Modelo *</Label>
                <Input
                  value={modeloInput}
                  onChange={e => handleModeloChange(e.target.value)}
                  placeholder={tipo === 'modulo' ? 'Ex: JAM72S30-545' : 'Ex: Primo 5.0-1'}
                  className="mt-0.5 h-7 text-xs"
                />
              </div>
            </div>

            {/* Potência + Quantidade (+ Potência Total, para módulos) */}
            {tipo === 'modulo' ? (
              <div className="flex gap-2">
                <div className="w-24">
                  <Field
                    label="Potência (Wp) *"
                    value={m.potencia_wp || ''}
                    onChange={v => updateField('potencia_wp', v)}
                    suffix="Wp"
                    placeholder="650"
                  />
                </div>
                <div className="w-20">
                  <Field
                    label="Quantidade"
                    value={props.item.quantidade || '1'}
                    onChange={v => updateField('quantidade', v)}
                    placeholder="1"
                  />
                </div>
                <div className="flex-1">
                  <Label className="text-[11px] text-gray-500">Potência Total (kWp)</Label>
                  <div className="mt-0.5 h-7 px-2 flex items-center text-xs bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded text-gray-600 dark:text-gray-300">
                    {moduloTotalKwp > 0 ? `${fmtBR(moduloTotalKwp, 3)} kWp` : '—'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <div className="flex-1">
                  <Field
                    label="Potência nominal (kW) *"
                    value={inv.potencia || ''}
                    onChange={v => updateField('potencia', v)}
                    suffix="kW"
                    placeholder="5,0"
                  />
                </div>
                <div className="w-24">
                  <Field
                    label="Quantidade"
                    value={props.item.quantidade || '1'}
                    onChange={v => updateField('quantidade', v)}
                    placeholder="1"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Módulo: parâmetros elétricos */}
          {tipo === 'modulo' && (
            <>
              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Parâmetros Elétricos</p>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Voc (V)" value={m.voc || ''} onChange={v => updateField('voc', v)} suffix="V" placeholder="49,2" />
                  <Field label="Isc (A)" value={m.isc || ''} onChange={v => updateField('isc', v)} suffix="A" placeholder="13,97" />
                  <Field label="Vpmp (V)" value={m.vpmp || ''} onChange={v => updateField('vpmp', v)} suffix="V" placeholder="41,4" />
                  <Field label="Ipmp (A)" value={m.ipmp || ''} onChange={v => updateField('ipmp', v)} suffix="A" placeholder="13,38" />
                </div>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Parâmetros Físicos</p>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Eficiência (%)" value={m.eficiencia || ''} onChange={v => updateField('eficiencia', v)} suffix="%" placeholder="20,1" />
                  <Field label="Comprimento (m)" value={m.comprimento_m || ''} onChange={v => updateField('comprimento_m', v)} suffix="m" placeholder="2,278" />
                  <Field label="Largura (m)" value={m.largura_m || ''} onChange={v => updateField('largura_m', v)} suffix="m" placeholder="1,134" />
                  <Field label="Área unit. (m²)" value={m.area_unitaria_m2 || ''} onChange={v => updateField('area_unitaria_m2', v)} suffix="m²" placeholder="2,583" />
                  <Field label="Peso (kg)" value={m.peso_kg || ''} onChange={v => updateField('peso_kg', v)} suffix="kg" placeholder="32,0" />
                </div>
              </div>

              {catalogButton}

              {/* Arranjo / Strings */}
              {!hideStrings && <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Arranjo / Strings</p>
                <div className="space-y-2">
                  {/* Microinversor */}
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id={`micro-${index}`}
                      checked={m.is_microinversor === 'true'}
                      onChange={e => {
                        const isMicro = e.target.checked;
                        updateField('is_microinversor', isMicro ? 'true' : 'false');
                        if (isMicro) {
                          updateField('total_strings', '');
                          updateField('strings_modulos', '[]');
                        }
                      }}
                      className="h-3 w-3 cursor-pointer"
                    />
                    <label htmlFor={`micro-${index}`} className="text-[11px] text-gray-500 cursor-pointer">
                      Microinversor (sem strings)
                    </label>
                  </div>

                  {m.is_microinversor !== 'true' && (
                    <>
                      <div className="flex gap-2">
                        <div className="flex-1">
                          <Field
                            label="Total de Strings"
                            value={m.total_strings || ''}
                            onChange={v => {
                              updateField('total_strings', v);
                              const n = parseInt(v) || 0;
                              const arr = Array.from({ length: n }, (_, i) => stringsModulos[i] || '');
                              updateField('strings_modulos', JSON.stringify(arr));
                            }}
                            placeholder="Nº de strings"
                          />
                        </div>
                        <div className="flex-1">
                          <Field
                            label="Área do Arranjo (m²)"
                            value={m.area_m2 || ''}
                            onChange={v => updateField('area_m2', v)}
                            suffix="m²"
                            placeholder="auto"
                          />
                        </div>
                      </div>

                      {totalStrings > 0 && (
                        <div className="space-y-1 pl-2 border-l-2 border-blue-200 dark:border-blue-800">
                          {Array.from({ length: totalStrings }, (_, i) => (
                            <div key={i} className="flex items-center gap-2">
                              <Label className="text-[10px] text-gray-500 whitespace-nowrap w-32">String {i + 1} — Módulos</Label>
                              <Input
                                type="number"
                                min="1"
                                value={stringsModulos[i] || ''}
                                onChange={e => {
                                  const arr = [...stringsModulos];
                                  while (arr.length < totalStrings) arr.push('');
                                  arr[i] = e.target.value;
                                  updateField('strings_modulos', JSON.stringify(arr));
                                }}
                                placeholder="Qtd."
                                className="h-7 text-xs"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {m.is_microinversor === 'true' && (
                    <p className="text-[11px] text-blue-500 italic">Microinversor — strings não se aplicam.</p>
                  )}
                </div>
              </div>}
            </>
          )}

          {/* Inversor: parâmetros */}
          {tipo === 'inversor' && (
            <>
              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Qualidade</p>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Rendimento (%)" value={inv.rendimento || ''} onChange={v => updateField('rendimento', v)} suffix="%" placeholder="98" />
                  <Field label="DHT corrente (%)" value={inv.dht_corrente || ''} onChange={v => updateField('dht_corrente', v)} suffix="%" placeholder="3" />
                  <Field label="Fator de potência do inversor" value={inv.fator_potencia || ''} onChange={v => updateField('fator_potencia', v)} placeholder="1" />
                </div>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Entrada CC</p>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Vcc máx. (V)" value={inv.vcc_max || ''} onChange={v => updateField('vcc_max', v)} suffix="V" placeholder="600" />
                  <Field label="Icc máx. (A)" value={inv.icc_max || ''} onChange={v => updateField('icc_max', v)} suffix="A" placeholder="18" />
                  <Field label="Vpmp máx. (V)" value={inv.vpmp_max || ''} onChange={v => updateField('vpmp_max', v)} suffix="V" placeholder="500" />
                  <Field label="Vpmp mín. (V)" value={inv.vpmp_min || ''} onChange={v => updateField('vpmp_min', v)} suffix="V" placeholder="200" />
                  <Field label="Vcc partida (V)" value={inv.vcc_partida || ''} onChange={v => updateField('vcc_partida', v)} suffix="V" placeholder="150" />
                  <Field label="Qtd. MPPT" value={inv.quantidade_mppt || ''} onChange={v => updateField('quantidade_mppt', v)} placeholder="2" />
                  <Field label="Entradas/MPPT" value={inv.entradas_por_mppt || ''} onChange={v => updateField('entradas_por_mppt', v)} placeholder="2" />
                </div>
              </div>

              {/* Arranjo Fotovoltaico — strings e módulos por unidade */}
              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-2">Arranjo Fotovoltaico</p>
                <div className="space-y-4">
                  {Array.from({ length: Math.max(1, parseInt(String(inv.quantidade || '1')) || 1) }, (_, unitIdx) => {
                    const qty = parseInt(String(inv.quantidade || '1')) || 1;
                    const currentConfigs = inv.units_config || [];
                    const cfg: InversorUnitConfig = currentConfigs[unitIdx] ?? { modulo_idx: 0, total_strings: 0, strings_modulos: '[]' };
                    const unitStrings: StringConfig[] = parseStringsModulos(cfg.strings_modulos || '[]', cfg.modulo_idx ?? 0);

                    const unitTotalMods = unitStrings.reduce((s, c) => s + (c.quantidade || 0), 0);
                    const unitKwp = unitStrings.reduce((sum, c) => {
                      const mod = modulosListProp[c.modulo_idx ?? 0];
                      const potWp = parseFloat(String(mod?.potencia_wp || '').replace(',', '.'));
                      return sum + (isNaN(potWp) || potWp <= 0 ? 0 : (potWp * (c.quantidade || 0)) / 1000);
                    }, 0);
                    const unitKwpText = unitKwp > 0 ? unitKwp.toFixed(2).replace('.', ',') : null;

                    function updateUnit(newCfg: InversorUnitConfig) {
                      const base = Array.from({ length: qty }, (_, i) =>
                        currentConfigs[i] ?? { modulo_idx: 0, total_strings: 0, strings_modulos: '[]' }
                      );
                      base[unitIdx] = newCfg;
                      updateUnitsConfig(base);
                    }

                    function updateStringItem(si: number, updated: StringConfig) {
                      const newStrings = unitStrings.map((s, i) => i === si ? updated : s);
                      updateUnit({ ...cfg, total_strings: newStrings.length, strings_modulos: JSON.stringify(newStrings) });
                    }

                    function removeStringItem(si: number) {
                      const newStrings = unitStrings.filter((_, i) => i !== si);
                      updateUnit({ ...cfg, total_strings: newStrings.length, strings_modulos: JSON.stringify(newStrings) });
                    }

                    function addStringItem() {
                      const defaultIdx = unitStrings.length > 0
                        ? unitStrings[unitStrings.length - 1].modulo_idx
                        : (cfg.modulo_idx ?? 0);
                      const newStrings: StringConfig[] = [...unitStrings, { modulo_idx: defaultIdx, quantidade: 0 }];
                      updateUnit({ ...cfg, total_strings: newStrings.length, strings_modulos: JSON.stringify(newStrings) });
                    }

                    return (
                      <div key={unitIdx} className={qty > 1 ? 'pl-3 border-l-2 border-blue-100 dark:border-blue-900' : ''}>
                        {qty > 1 && (
                          <p className="text-[10px] font-semibold text-blue-500 dark:text-blue-400 mb-2">
                            Unidade {unitIdx + 1}
                          </p>
                        )}

                        {modulosListProp.length === 0 && (
                          <p className="text-[11px] text-amber-500 italic mb-2">Configure os módulos fotovoltaicos primeiro.</p>
                        )}
                        {modulosListProp.length === 1 && (
                          <p className="text-[11px] text-gray-500 mb-2">
                            Módulo: <span className="font-medium text-gray-700 dark:text-gray-300">
                              {modulosListProp[0].fabricante} {modulosListProp[0].modelo}
                              {modulosListProp[0].potencia_wp ? ` — ${modulosListProp[0].potencia_wp} Wp` : ''}
                            </span>
                          </p>
                        )}

                        {/* Strings — cada uma com seletor de modelo quando há mais de um tipo de módulo */}
                        <div className="mt-1 space-y-1">
                          {unitStrings.map((strCfg, si) => (
                            <div key={si} className="flex items-center gap-1.5">
                              <span className="text-[10px] text-gray-400 shrink-0 w-16">String {si + 1}</span>
                              {modulosListProp.length > 1 && (
                                <Select
                                  value={String(strCfg.modulo_idx ?? 0)}
                                  onValueChange={v => updateStringItem(si, { ...strCfg, modulo_idx: parseInt(v) || 0 })}
                                >
                                  <SelectTrigger className="h-7 text-xs flex-1 min-w-0">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {modulosListProp.map((mm, mi) => (
                                      <SelectItem key={mi} value={String(mi)}>
                                        {mm.fabricante} {mm.modelo}{mm.potencia_wp ? ` (${mm.potencia_wp} Wp)` : ''}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              )}
                              <Input
                                type="number"
                                min="1"
                                value={strCfg.quantidade > 0 ? String(strCfg.quantidade) : ''}
                                onChange={e => updateStringItem(si, { ...strCfg, quantidade: parseInt(e.target.value) || 0 })}
                                placeholder="Módulos"
                                className="h-7 text-xs w-20 shrink-0"
                              />
                              <span className="text-[10px] text-gray-400 shrink-0">mód.</span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-6 w-6 p-0 text-gray-400 hover:text-red-500 shrink-0"
                                onClick={() => removeStringItem(si)}
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ))}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={addStringItem}
                            className="w-full mt-0.5 border-dashed text-gray-500 hover:text-gray-700 hover:border-gray-400"
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" />
                            Adicionar String
                          </Button>
                          {unitTotalMods > 0 && (
                            <p className="text-[11px] text-blue-600 dark:text-blue-400">
                              {unitTotalMods} módulos{unitKwpText ? ` — ${unitKwpText} kWp` : ''}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Saída CA</p>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Pot. máx. saída (kW)" value={inv.potencia_max_saida || ''} onChange={v => updateField('potencia_max_saida', v)} suffix="kW" />
                  <SelectField
                    label="Tensão nom. CA (V) *"
                    value={inv.tensao || ''}
                    onChange={v => updateField('tensao', v)}
                    options={TENSAO_OPTIONS}
                    placeholder="Selecione"
                  />
                  <Field label="Tensão máx. CA (V)" value={inv.tensao_max_ca || ''} onChange={v => updateField('tensao_max_ca', v)} suffix="V" placeholder="253" />
                  <Field label="Tensão mín. CA (V)" value={inv.tensao_min_ca || ''} onChange={v => updateField('tensao_min_ca', v)} suffix="V" placeholder="180" />
                  <Field label="Faixa de tensão" value={inv.faixa_tensao || ''} onChange={v => updateField('faixa_tensao', v)} placeholder="200-500" />
                  <Field label="Corrente nom. (A)" value={inv.corrente_nominal || ''} onChange={v => updateField('corrente_nominal', v)} suffix="A" placeholder="22,8" />
                  <SelectField
                    label="Nº de Fases + Neutro + Terra *"
                    value={inv.tipo_conexao_saida || ''}
                    onChange={v => updateField('tipo_conexao_saida', v)}
                    options={TIPO_CONEXAO_OPTIONS}
                    placeholder="Selecione"
                  />
                  <SelectField
                    label="Tipo de Conexão *"
                    value={inv.tipo_conexao_rede_ca || ''}
                    onChange={v => updateField('tipo_conexao_rede_ca', v)}
                    options={[{ value: 'Monofásico', label: 'Monofásico' }, { value: 'Trifásico', label: 'Trifásico' }]}
                    placeholder="Selecione"
                  />
                </div>
              </div>

              {catalogButton}

              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Proteção CA</p>
                <div className="grid grid-cols-2 gap-2">
                  <SelectField
                    label="Disjuntor CA — Corrente (A) *"
                    value={inv.disjuntor_ca_corrente_a || ''}
                    onChange={v => updateField('disjuntor_ca_corrente_a', v)}
                    options={DISJUNTOR_CORRENTE_OPTIONS}
                    placeholder="Auto"
                  />
                  <SelectField
                    label="Disjuntor CA — Nº de Polos"
                    value={inv.disjuntor_ca_polos || ''}
                    onChange={v => updateField('disjuntor_ca_polos', v)}
                    options={DISJUNTOR_POLOS_OPTIONS}
                    placeholder="Polos"
                  />
                  {disjuntorMargem && (
                    <p className={`col-span-2 text-[11px] ${disjuntorMargem.ok ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {disjuntorMargem.ok
                        ? `✓ Disjuntor adequado — margem de ${disjuntorMargem.pct}% acima da corrente nominal do inversor (${inv.corrente_nominal} A → ${inv.disjuntor_ca_corrente_a} A).`
                        : `✗ Disjuntor abaixo da corrente nominal do inversor (${inv.corrente_nominal} A > disjuntor de ${inv.disjuntor_ca_corrente_a} A).`}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Cabeamento CA</p>
                <div className="grid grid-cols-2 gap-2">
                  <SelectField
                    label="Material de Isolação"
                    value={inv.cabo_ca_material_isolacao || ''}
                    onChange={v => updateField('cabo_ca_material_isolacao', v)}
                    options={MATERIAL_ISOLACAO_CA_OPTIONS}
                    placeholder="Selecione"
                  />
                  <SelectField
                    label="Material do Cabo"
                    value={inv.cabo_ca_material_cabo || ''}
                    onChange={v => updateField('cabo_ca_material_cabo', v)}
                    options={MATERIAL_CABO_CA_OPTIONS}
                    placeholder="Selecione"
                  />
                  <SelectField
                    label="Fator de Temperatura"
                    value={inv.cabo_ca_fator_temperatura || ''}
                    onChange={v => updateField('cabo_ca_fator_temperatura', v)}
                    options={inv.cabo_ca_material_isolacao
                      ? TEMP_FATOR_OPTIONS.filter(o => o.material.includes(inv.cabo_ca_material_isolacao as string))
                      : TEMP_FATOR_OPTIONS}
                    placeholder="Selecione"
                  />
                  <SelectField
                    label="Método de Instalação"
                    value={inv.cabo_ca_metodo_instalacao || ''}
                    onChange={v => updateField('cabo_ca_metodo_instalacao', v)}
                    options={METODO_INSTALACAO_CA_OPTIONS}
                    placeholder="Selecione"
                  />
                  <SelectField
                    label="Fator de Agrupamento"
                    value={inv.cabo_ca_fator_agrupamento || ''}
                    onChange={v => updateField('cabo_ca_fator_agrupamento', v)}
                    options={AGRUPAMENTO_OPTIONS}
                    placeholder="Selecione"
                  />
                  <SelectField
                    label="Seção Transversal do(s) Condutor(es) Fase (mm²)"
                    value={inv.cabo_ca_secao_fase_mm2 || ''}
                    onChange={v => updateField('cabo_ca_secao_fase_mm2', v)}
                    options={BITOLA_CA_OPTIONS}
                    placeholder="Selecione"
                  />
                  <SelectField
                    label="Seção Transversal do Condutor Neutro (mm²)"
                    value={inv.cabo_ca_secao_neutro_mm2 || ''}
                    onChange={v => updateField('cabo_ca_secao_neutro_mm2', v)}
                    options={BITOLA_CA_OPTIONS}
                    placeholder="Selecione"
                  />
                  <SelectField
                    label="Seção Transversal do Condutor Terra (mm²)"
                    value={inv.cabo_ca_secao_terra_mm2 || ''}
                    onChange={v => updateField('cabo_ca_secao_terra_mm2', v)}
                    options={BITOLA_CA_OPTIONS}
                    placeholder="Selecione"
                  />
                  <Field label="Cap. de Corrente (A)" value={inv.cabo_ca_capacidade_corrente_a || ''} onChange={v => updateField('cabo_ca_capacidade_corrente_a', v)} suffix="A" placeholder="Ex: 41" />
                  <Field label="Cap. de Corrente Corrigida (A)" value={inv.cabo_ca_capacidade_corrente_corrigida_a || ''} onChange={v => updateField('cabo_ca_capacidade_corrente_corrigida_a', v)} suffix="A" placeholder="Ex: 32" />
                  {caboMargem && (
                    <p className={`col-span-2 text-[11px] ${caboMargem.ok ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {caboMargem.ok
                        ? `✓ Cabo adequado — margem de ${caboMargem.pct}% acima da corrente do disjuntor (${inv.disjuntor_ca_corrente_a} A → ${inv.cabo_ca_capacidade_corrente_corrigida_a} A corrigida).`
                        : `✗ Cabo com capacidade corrigida abaixo da corrente do disjuntor (${inv.disjuntor_ca_corrente_a} A > ${inv.cabo_ca_capacidade_corrente_corrigida_a} A corrigida).`}
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
