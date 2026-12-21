'use client';

import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { FileDown, Loader2 } from 'lucide-react';
import { getTotalKwp, getTotalModulosQtd, getAllModulos, getAllInversores, parseStringsModulos, getPhysicalInversores, getUnitModulos, getStatusTag, joinDistinct, type ModuloItem } from '@/lib/utils/equipmentParser';
import { textWidth } from '@/lib/utils/textWidth';

// ── Placa de Advertência (CPFL) — texto normativo fixo ──────────────────────
const PLACA_ADVERTENCIA_CPFL_LINES = [
  'Além da tampa da caixa do medidor, onde a placa deve ser',
  'obrigatoriamente fixada através de rebites, esta mesma placa',
  'deverá também ser fixada através de parafusos ou cintas',
  'metálicas nos seguintes locais:',
  '1) No caso de ponto de entrega aérea, no postinho, ou',
  'parede, ou cabine com buchas de passagem, do lado da via',
  'pública, na conexão do ramal de ligação (ou serviço).',
  '2) No caso de conexão de unidade consumidora (UC) em',
  'edifício com múltiplas unidades (edifício de uso coletivo ou',
  'com medição agrupada), no ponto de entrega do edifício',
  '(poste) e na caixa de distribuição (se houver).',
  '3) No caso de ponto de entrega subterrânea, na parte mais',
  'alta do duto de entrada localizado no poste da CPFL.',
];

interface DiagramaUnifilarA4PreviewProps {
  projectData?: Record<string, any>;
}

function fv(val: any, fb = '___'): string {
  if (val === undefined || val === null || val === '') return fb;
  return String(val);
}

const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// Normaliza a data (já em DD/MM/AAAA, ou por extenso "DD de mês de AAAA", como
// data_documento é salvo) para DD/MM/AAAA — formato exigido no selo da prancha.
function formatDataBR(raw: string): string {
  const str = raw.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) return str;
  const match = str.toLowerCase().match(/^(\d{1,2})\s+de\s+([a-zçã]+)\s+de\s+(\d{4})$/i);
  if (match) {
    const monthIndex = MESES_PT.indexOf(match[2]);
    if (monthIndex !== -1) {
      return `${match[1].padStart(2, '0')}/${String(monthIndex + 1).padStart(2, '0')}/${match[3]}`;
    }
  }
  return str;
}

function fn(val: any, dec = 2, fb = '___'): string {
  if (val === undefined || val === null || val === '') return fb;
  const n = parseFloat(String(val).replace(',', '.'));
  if (isNaN(n) || n === 0) return fb;
  return n.toFixed(dec).replace('.', ',');
}

// ── Electrical Symbols ──────────────────────────────────────────────────────

function Terra({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <line x1={x} y1={y} x2={x} y2={y + 7} stroke="#000" strokeWidth="1" />
      <line x1={x - 11} y1={y + 7}  x2={x + 11} y2={y + 7}  stroke="#000" strokeWidth="1.3" />
      <line x1={x - 7}  y1={y + 11} x2={x + 7}  y2={y + 11} stroke="#000" strokeWidth="1.3" />
      <line x1={x - 3}  y1={y + 15} x2={x + 3}  y2={y + 15} stroke="#000" strokeWidth="1.3" />
    </g>
  );
}

function Disjuntor({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x - 11} y={y - 7} width={22} height={14} fill="white" stroke="#000" strokeWidth="1" />
      <line x1={x - 7} y1={y - 4} x2={x + 7} y2={y + 4} stroke="#000" strokeWidth="0.8" />
    </g>
  );
}

function DPSSymbol({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x - 9} y={y - 9} width={18} height={18} fill="white" stroke="#000" strokeWidth="0.8" />
      <polygon points={`${x},${y - 5} ${x - 5},${y + 4} ${x + 5},${y + 4}`} fill="#000" />
      <line x1={x - 5} y1={y + 5} x2={x + 5} y2={y + 5} stroke="#000" strokeWidth="0.8" />
    </g>
  );
}

function ChaveSeccionadora({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle cx={x}      cy={y}      r={3.5} fill="white" stroke="#000" strokeWidth="0.9" />
      <line x1={x} y1={y - 3.5} x2={x + 14} y2={y - 17} stroke="#000" strokeWidth="1" />
      <circle cx={x + 14} cy={y - 17} r={3.5} fill="white" stroke="#000" strokeWidth="0.9" />
    </g>
  );
}

export function DiagramaUnifilarA4Preview({ projectData }: DiagramaUnifilarA4PreviewProps) {
  const [generating, setGenerating] = useState(false);
  const pd = projectData || {};
  const hasStringbox = fv(pd.setup_quadro_cc, 'nao') !== 'nao';
  const distribuidora = String(pd.distribuidora || '');
  const isCPFL = distribuidora.toLowerCase().includes('cpfl');
  const isEquatorial = distribuidora.toLowerCase().includes('equatorial');
  const isEnergisa = distribuidora.toLowerCase().includes('energisa');
  // Placa interna (dentro do retângulo do Padrão de Entrada) também aparece
  // para Equatorial e Energisa, seguindo o mesmo padrão da CPFL — só a placa
  // externa (com o texto normativo, ao lado esquerdo da folha) é exclusiva CPFL.
  const hasPlacaInterna = isCPFL || isEquatorial || isEnergisa;
  // Placa interna 30% maior para Equatorial/Energisa (CPFL mantém o tamanho original)
  const placaInternaSize = (isEquatorial || isEnergisa) ? 1.3 : 1;

  // Placa de Advertência cadastrada no Acervo Técnico da distribuidora
  // (mesmo mecanismo já usado no Memorial Descritivo)
  const [placaAdvertencia, setPlacaAdvertencia] = useState<{ nome: string; imagem_url: string } | null>(null);
  useEffect(() => {
    if (!hasPlacaInterna) return;
    const params = new URLSearchParams({ distribuidora, categoria: 'placa_advertencia' });
    fetch(`/api/acervo-tecnico?${params.toString()}`)
      .then(res => res.json())
      .then(result => {
        const items = result.data || [];
        // Equatorial tem mais de um arquivo cadastrado no acervo; para o Diagrama
        // Unifilar usamos especificamente a versão "Sem medidas".
        const escolhida = isEquatorial
          ? (items.find((it: any) => String(it.nome || '').toLowerCase().includes('sem medidas')) || items[0])
          : items[0];
        if (escolhida && escolhida.imagem_url) {
          setPlacaAdvertencia({ nome: escolhida.nome, imagem_url: escolhida.imagem_url });
        }
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPlacaInterna, distribuidora]);

  // Ampliação/modelos diferentes: inversores_* e modulos_* guardam só o 1º item da
  // lista, então com mais de um modelo os dados de cada coluna vêm da lista. Com um
  // modelo só, tudo continua saindo dos campos de sempre.
  const physicalInvs = getPhysicalInversores(pd);
  const multiModelInv = getAllInversores(pd).length > 1;
  const multiModelMod = getAllModulos(pd).length > 1;
  const isMicroinversor = pd.setup_tipo_inversor === 'microinversor';
  const setupNumInversores = (pd.setup_mais_de_um_inversor === 'sim' && !isMicroinversor)
    ? (parseInt(String(pd.setup_total_inversores || '2')) || 2) : 1;
  // Com modelos diferentes cadastrados, cada inversor físico ganha sua coluna mesmo
  // que o Setup diga um só (senão o existente ou o novo some do diagrama).
  const numInversores = multiModelInv && !isMicroinversor
    ? Math.max(setupNumInversores, physicalInvs.length) : setupNumInversores;
  const isMultiInv = numInversores > 1;
  // Com 2+ inversores o Quadro de Distribuição avança um pouco à direita (e leva
  // junto o aterramento e o título), senão o aterramento cobre o texto "Cabos CA"
  // da última coluna.
  const qdDistExtraDir = isMultiInv ? 25 : 0;
  const isSaidaAgrupada = isMultiInv && fv(pd.setup_configuracao_saidas) === 'agrupadas';
  // Mesmo espaçamento e largura de coluna de 2 inversores para qualquer quantidade
  // (simetria): com 3+ o desenho fica mais largo e, se preciso, a folha aumenta
  // (ver sheetTier). Antes, 3+ apertavam as colunas (vão 156/187) para caber.
  const MI_GAP = 312;
  const MI_MAX_COL_W = 130;
  const miColW = MI_MAX_COL_W;
  const miColStep = miColW + MI_GAP;
  const miSectionW = numInversores * miColStep - MI_GAP;
  const miSectionStart = (900 - miSectionW) / 2;
  const miColCX = (i: number) => Math.round(miSectionStart + miColW / 2 + i * miColStep);
  const miColBX = (i: number) => Math.round(miSectionStart + i * miColStep);

  // ── Derived values ─────────────────────────────────────────────────────────
  const modQtd    = getTotalModulosQtd(pd);
  const potTotal  = getTotalKwp(pd);
  const potKwp    = fn(potTotal, 3);

  // Strings data from new fields
  const totalStrings = parseInt(fv(pd.modulos_total_strings, '0')) || 0;
  let stringsModulos: number[] = [];
  try {
    const parsed = JSON.parse(fv(pd.modulos_strings_modulos, '[]'));
    stringsModulos = Array.isArray(parsed) ? parsed.map((v: any) => parseInt(String(v)) || 0).filter((n: number) => n > 0) : [];
  } catch { stringsModulos = []; }

  // Label "1 e 2" or "1, 2 e 3"
  const strNums = totalStrings > 0 ? Array.from({ length: totalStrings }, (_, i) => String(i + 1)) : [];
  const strLabelStr = strNums.length === 0 ? ''
    : strNums.length === 1 ? strNums[0]
    : strNums.slice(0, -1).join(', ') + ' e ' + strNums[strNums.length - 1];

  // Quantity description: "12 (2x06 módulos)" or fallback
  let qtdDescr = modQtd > 0 ? `${modQtd} módulos` : '___';
  if (modQtd > 0 && totalStrings > 0 && stringsModulos.length > 0) {
    const allSameQ = stringsModulos.every(m => m === stringsModulos[0]);
    qtdDescr = allSameQ
      ? `${modQtd} (${totalStrings}x${String(stringsModulos[0]).padStart(2, '0')} módulos)`
      : `${modQtd} (${stringsModulos.map((m, i) => `S${i + 1}: ${m}`).join(' / ')} módulos)`;
  }

  const vpmp = parseFloat(fv(pd.modulos_vpmp, '0')) || 0;
  // Corrente das strings usa Isc (curto-circuito, pior caso) — não Ipmp, que é
  // a linha separada "Corrente de saída do módulo" logo acima no diagrama.
  const corrStr = fv(pd.modulos_isc);

  // Tensão label and value per string
  let tensaoLabel = 'Tensão de operação das strings';
  let tensaoStr = vpmp > 0 && modQtd > 0 ? fn(vpmp * modQtd) : fv(pd.inversores_tensao);
  if (totalStrings > 0 && stringsModulos.length > 0 && vpmp > 0) {
    tensaoLabel = `Tensão de operação das Strings ${strLabelStr}`;
    const tensoes = stringsModulos.map(m => vpmp * m);
    const allSameT = tensoes.every(t => Math.abs(t - tensoes[0]) < 0.01);
    tensaoStr = allSameT ? fn(tensoes[0]) : tensoes.map((t, i) => `S${i + 1}: ${fn(t)}`).join(' / ');
  }

  // Corrente label
  const corrLabel = totalStrings > 0 && strLabelStr
    ? `Corrente de saída das Strings ${strLabelStr}`
    : 'Corrente de saída das strings';

  const tensaoNom  = fv(pd.tensao_atendimento, '220');
  // Tensão de linha para calcular a corrente das cargas: valores compostos
  // ("127/220"/"220/380", Bifásico/Trifásico) usam o segundo número (tensão de
  // linha); valor simples (Monofásico) usa direto.
  const tensaoNomParts = tensaoNom.split('/');
  const tensaoNomN = parseFloat(tensaoNomParts[tensaoNomParts.length - 1].replace(',', '.')) || 220;
  const cargaKw    = fv(pd.carga_declarada_kw);
  // Carga trifásica equilibrada: I = P / (√3 × V_linha). Monofásico/Bifásico: I = P / V.
  const isTriCargas = /trif/i.test(fv(pd.tipo_conexao, ''));
  const corrCargas = cargaKw !== '___'
    ? fn(parseFloat(cargaKw.replace(',', '.')) * 1000 / (tensaoNomN * (isTriCargas ? Math.sqrt(3) : 1)))
    : '___';

  const invFab     = pd.inversores_fabricante ? String(pd.inversores_fabricante).toUpperCase() : '___';
  const invMod     = fv(pd.inversores_modelo);
  const invPot     = fn(pd.inversores_potencia);
  const invVccMax  = fv(pd.inversores_vcc_max, '600');
  const invIccMax  = fv(pd.inversores_icc_max, '24');
  const invCorrOut = fv(pd.inversores_corrente_nominal);

  const caboCC     = fv(pd.cabo_cc_secao_mm2, '4,0');
  const caboCA     = fv(pd.cabo_ca_secao_mm2, '10,0');
  // Seções por condutor do cabo CA do inversor (Fase/Neutro/Terra). Cada uma
  // cai para o campo único legado cabo_ca_secao_mm2 (projeto) quando o
  // projeto ainda não tem os 3 campos novos preenchidos — mantém compatível
  // com projetos antigos.
  const caboCaFase   = fv(pd.cabo_ca_secao_fase_mm2 || pd.cabo_ca_secao_mm2, '10,0');
  const caboCaNeutro = fv(pd.cabo_ca_secao_neutro_mm2 || pd.cabo_ca_secao_mm2, '10,0');
  const caboCaTerra  = fv(pd.cabo_ca_secao_terra_mm2 || pd.cabo_ca_secao_mm2, '10,0');
  // Seção do Ramal de Ligação (não confundir com secao_fase_mm2/secao_neutro_mm2,
  // que são do Ramal de Entrada — usados no Memorial Descritivo, campo diferente).
  const secaoFase   = fv(pd.secao_fase_rl_mm2, '10,0');
  const secaoNeutro = fv(pd.secao_neutro_rl_mm2, '10,0');
  // Seção do Ramal de Entrada (mesmos campos usados no Memorial Descritivo, item 6.5).
  const secaoFaseEntrada   = fv(pd.secao_fase_mm2, '10,0');
  const secaoNeutroEntrada = fv(pd.secao_neutro_mm2, '10,0');

  const djPolos    = parseInt(fv(pd.disjuntor_polos, '1')) || 1;
  const djCorr     = fv(pd.disjuntor_corrente_a, '40');
  const djTensao   = fv(pd.disjuntor_tensao_v, '415');

  const tipoConexao = fv(pd.tipo_conexao, '');
  const isTri      = /trif/i.test(tipoConexao);
  const isBi       = /bif/i.test(tipoConexao);
  const djTipo     = isTri ? 'Tripolar' : isBi ? 'Bipolar' : 'Monopolar';
  const ramalTipo  = isTri ? 'Quadripolar' : isBi ? 'Multiplexado' : 'Concêntrico';
  const nFaseRL    = isTri ? 3 : isBi ? 2 : 1;
  const djLabel    = `${djTipo} - ${djCorr} A / ${djTensao} Vca`;

  const tipoConexaoRede  = fv(pd.tipo_conexao_rede_ca, '');
  const isRedeMono       = !/trif/i.test(tipoConexaoRede);
  const is127_220        = fv(pd.tensao_atendimento, '').includes('127');
  const caboCaFCount     = isRedeMono ? 1 : 3;
  const caboCaMidLabel   = (is127_220 && isRedeMono) ? '(F)' : '(N)';
  const djCaPolos        = fv(pd.disjuntor_ca_polos, '2');
  const d2Tipo           = djCaPolos === '3' ? 'Tripolar' : djCaPolos === '1' ? 'Monopolar' : 'Bipolar';
  const d2Corr           = fv(pd.disjuntor_ca_corrente_a, djCorr);
  const dpsLabel         = isRedeMono ? '2x DPS CA' : '4x DPS CA';
  const djGeralCorr      = fv(pd.disjuntor_quadro_ca_corrente_a, djCorr);
  const djGeralPolos     = fv(pd.disjuntor_quadro_ca_polos, djCaPolos);
  const djGeralTipo      = djGeralPolos === '3' ? 'Tripolar' : djGeralPolos === '1' ? 'Monopolar' : 'Bipolar';

  const physicalInvDisj = (() => {
    const invsList = getAllInversores(pd);
    const result: Array<{ corrente: string; tipo: string }> = [];
    for (const inv of invsList) {
      const qty = parseInt(String(inv.quantidade || '1')) || 1;
      for (let u = 0; u < qty; u++) {
        const corrente = inv.disjuntor_ca_corrente_a || fv(pd.disjuntor_ca_corrente_a, djCorr);
        const polos = inv.disjuntor_ca_polos || djCaPolos;
        const tipo = polos === '3' ? 'Tripolar' : polos === '1' ? 'Monopolar' : 'Bipolar';
        result.push({ corrente, tipo });
      }
    }
    return result;
  })();

  const physicalInvCabo = (() => {
    const invsList = getAllInversores(pd);
    const result: Array<{ secaoFase: string; secaoNeutro: string; secaoTerra: string }> = [];
    for (const inv of invsList) {
      const qty = parseInt(String(inv.quantidade || '1')) || 1;
      const secaoLegado = inv.cabo_ca_secao_mm2 || caboCA;
      for (let u = 0; u < qty; u++) {
        result.push({
          secaoFase: inv.cabo_ca_secao_fase_mm2 || secaoLegado,
          secaoNeutro: inv.cabo_ca_secao_neutro_mm2 || secaoLegado,
          secaoTerra: inv.cabo_ca_secao_terra_mm2 || secaoLegado,
        });
      }
    }
    return result;
  })();

  // Dados de módulos POR UNIDADE FÍSICA de inversor (strings_modulos de cada
  // unidade, mesmo padrão usado no Diagrama de Blocos via units_config) —
  // corrige bug em que Quantidade/Potência total/Tensão de strings da caixa
  // "Módulos Fotovoltaicos" de CADA inversor mostravam sempre o TOTAL do
  // projeto inteiro (ex: 28 módulos embaixo dos 2 inversores, em vez de 14 em
  // cada), em vez da parcela realmente configurada naquela unidade. Quando a
  // unidade não tem strings_modulos configurado (projetos antigos), cai no
  // valor global de sempre (null → fallback no render).
  const modulosListFull = getAllModulos(pd);
  const physicalInvModulos = (() => {
    const invsList = getAllInversores(pd);
    const result: Array<{ qtdDescr: string; kwpStr: string; tensaoLabel: string; tensaoStr: string; corrLabel: string } | null> = [];
    for (const inv of invsList) {
      const qty = parseInt(String(inv.quantidade || '1')) || 1;
      for (let u = 0; u < qty; u++) {
        const cfg = inv.units_config?.[u];
        const strings = cfg?.strings_modulos ? parseStringsModulos(cfg.strings_modulos, cfg.modulo_idx ?? 0) : [];
        if (strings.length === 0) {
          result.push(null);
          continue;
        }
        const unitQtys = strings.map(st => st.quantidade);
        const unitModQty = unitQtys.reduce((acc, n) => acc + n, 0);
        const unitStrNums = unitQtys.map((_, idx) => String(idx + 1));
        const unitStrLabel = unitStrNums.length <= 1 ? (unitStrNums[0] || '')
          : unitStrNums.slice(0, -1).join(', ') + ' e ' + unitStrNums[unitStrNums.length - 1];

        const allSameQ = unitQtys.every(q => q === unitQtys[0]);
        const qtdDescr = unitModQty > 0
          ? (allSameQ
            ? `${unitModQty} (${unitQtys.length}x${String(unitQtys[0]).padStart(2, '0')} módulos)`
            : `${unitModQty} (${unitQtys.map((q, idx) => `S${idx + 1}: ${q}`).join(' / ')} módulos)`)
          : '___';

        const unitKwp = strings.reduce((acc, st) => {
          const mod = modulosListFull[st.modulo_idx ?? (cfg!.modulo_idx ?? 0)];
          const wp = mod ? (parseFloat(String(mod.potencia_wp || '0').replace(',', '.')) || 0) : 0;
          return acc + (wp * st.quantidade) / 1000;
        }, 0);

        // Com modelos diferentes, cada string usa a Vmp do próprio módulo.
        const stringVpmp = (st: { modulo_idx: number }) => {
          if (!multiModelMod) return vpmp;
          const mod = modulosListFull[st.modulo_idx ?? (cfg!.modulo_idx ?? 0)];
          return (mod && parseFloat(String(mod.vpmp || '0').replace(',', '.'))) || vpmp;
        };
        const hasVpmp = strings.every(st => stringVpmp(st) > 0);
        let tensaoLabel = 'Tensão de operação das strings';
        let tensaoStr = hasVpmp && unitModQty > 0 ? fn(stringVpmp(strings[0]) * unitQtys[0]) : fv(pd.inversores_tensao);
        if (hasVpmp) {
          tensaoLabel = `Tensão de operação das Strings ${unitStrLabel}`;
          const tensoes = strings.map(st => stringVpmp(st) * st.quantidade);
          const allSameT = tensoes.every(t => Math.abs(t - tensoes[0]) < 0.01);
          tensaoStr = allSameT ? fn(tensoes[0]) : tensoes.map((t, idx) => `S${idx + 1}: ${fn(t)}`).join(' / ');
        }

        const corrLabel = unitStrLabel
          ? `Corrente de saída das Strings ${unitStrLabel}`
          : 'Corrente de saída das strings';

        result.push({ qtdDescr, kwpStr: fn(unitKwp), tensaoLabel, tensaoStr, corrLabel });
      }
    }
    return result;
  })();

  // Dados exibidos por coluna (inversor i). Um modelo só: valores de sempre.
  const invSpecAt = (i: number) => {
    const p = multiModelInv ? physicalInvs[i] : undefined;
    if (!p) return { fab: invFab, mod: invMod, pot: invPot, vccMax: invVccMax, iccMax: invIccMax, corrOut: invCorrOut, tag: '' };
    const v = p.inv;
    return {
      fab: v.fabricante ? String(v.fabricante).toUpperCase() : '___',
      mod: fv(v.modelo),
      pot: fn(v.potencia),
      vccMax: fv(v.vcc_max, '600'),
      iccMax: fv(v.icc_max, '24'),
      corrOut: fv(v.corrente_nominal),
      tag: getStatusTag([v]),
    };
  };
  const modSpecFrom = (mods: ModuloItem[]) => ({
    fab: fv(joinDistinct(mods.map(m => m.fabricante))),
    mod: fv(joinDistinct(mods.map(m => m.modelo))),
    pot: fv(joinDistinct(mods.map(m => m.potencia_wp))),
    vpmp: fv(joinDistinct(mods.map(m => m.vpmp))),
    isc: fv(joinDistinct(mods.map(m => m.isc))),
    tag: getStatusTag(mods),
  });
  const legacyModSpec = {
    fab: fv(pd.modulos_fabricante), mod: fv(pd.modulos_modelo), pot: fv(pd.modulos_potencia_wp),
    vpmp: fv(pd.modulos_vpmp), isc: fv(pd.modulos_isc), tag: '',
  };
  // Módulos da coluna i: os das strings daquele inversor; sem strings configuradas,
  // todos os modelos cadastrados (melhor do que mostrar só o primeiro).
  const modSpecAt = (i: number) => {
    if (!multiModelMod) return legacyModSpec;
    const p = physicalInvs[i];
    const mods = p ? getUnitModulos(p.inv, p.unit, modulosListFull) : [];
    return modSpecFrom(mods.length > 0 ? mods : modulosListFull);
  };
  // Inversor único com módulos diferentes: quantidade/tensão vêm das strings da
  // unidade (os campos modulos_* globais só têm as strings do 1º modelo).
  const singleUnitModulos = multiModelMod && physicalInvs.length === 1 ? physicalInvModulos[0] : null;
  const singleModSpec = !multiModelMod ? legacyModSpec
    : physicalInvs.length === 1 ? modSpecAt(0) : modSpecFrom(modulosListFull);
  const singleModCorr = multiModelMod ? singleModSpec.isc : corrStr;
  // Coluna única com modelos diferentes (só ocorre com microinversores): todos juntos.
  const singleInvSpec = !multiModelInv ? invSpecAt(0) : (() => {
    const specs = physicalInvs.map((_, i) => invSpecAt(i));
    const j = (k: keyof ReturnType<typeof invSpecAt>, fb = '___') =>
      fv(joinDistinct(specs.map(s => (s[k] === '___' ? '' : s[k]))), fb);
    return {
      fab: j('fab'), mod: j('mod'), pot: j('pot'), vccMax: j('vccMax', '600'), iccMax: j('iccMax', '24'),
      corrOut: j('corrOut'), tag: getStatusTag(physicalInvs.map(p => p.inv)),
    };
  })();

  const caboQuadroCA = fv(pd.cabo_quadro_ca_secao_mm2, caboCA);

  const owner      = fv(pd.nomeClienteFinal,  'NOME DO PROPRIETÁRIO');
  const endereco   = (fv(pd.endereco_local, 'ENDEREÇO DA OBRA') + (pd.endereco_local && pd.numero_endereco_cliente ? `, ${pd.numero_endereco_cliente}` : '')).toUpperCase();
  const cidade     = fv(pd.client_city,       'Cidade').toUpperCase();
  const uf         = fv(pd.client_state,      '');
  const cep        = fv(pd.cliente_cep,       '00.000-000');
  const respNome   = fv(pd.responsavel_nome,  'RESPONSÁVEL TÉCNICO');
  const respCft    = fv(pd.responsavel_registro, '00000000000');
  const dataDoc    = formatDataBR(fv(pd.data_documento, new Date().toLocaleDateString('pt-BR')));

  // ── Layout constants ────────────────────────────────────────────────────────
  const CX = 340;        // main vertical centerline X
  const BX = 220;        // box left X
  const BW = 240;        // box width
  const BR = BX + BW;    // box right X = 460

  // For multi-inv, center top section at QD center (always 450 with current math)
  const topCX = isMultiInv ? 450 : CX;

  // DPS no Padrão de Entrada (Setup do Projeto) — quantidade vem do Tipo de Conexão
  // do Padrão de Entrada (mesma fonte que já define o Ramal de Ligação/D1 acima),
  // Classe vem da opção escolhida no Setup (Tipo I/Tipo II).
  const dpsEntradaSetup = fv(pd.setup_dps_padrao_entrada);
  const hasDpsEntrada = dpsEntradaSetup === 'tipo1' || dpsEntradaSetup === 'tipo2';
  const dpsEntradaQtd = isTri ? 3 : isBi ? 2 : 1;
  const dpsEntradaClasse = dpsEntradaSetup === 'tipo1' ? 'Classe I' : 'Classe II';

  // O retângulo do Padrão de Entrada só cresce quando há DPS a desenhar — do
  // contrário mantém exatamente o tamanho/posição de sempre.
  const topBX = hasDpsEntrada ? topCX - 163 : topCX - 143;
  // Borda direita "original" do retângulo — usada só para ancorar a LEGENDA
  // (legendX abaixo), que não pode se mover quando o retângulo é alargado.
  const topBREntradaOriginal = hasDpsEntrada ? topCX + 183 : topCX + 128;
  // Alargado para a direita (ACESSADA/ACESSANTE passam a ficar no canto
  // superior direito do retângulo, precisam desse espaço extra).
  const PADRAO_ENTRADA_RIGHT_EXTRA = 50;
  const topBR = topBREntradaOriginal + PADRAO_ENTRADA_RIGHT_EXTRA;
  const padraoEntradaBH = hasDpsEntrada ? 215 : 165;
  // Texto do Ramal de Ligação — mais à esquerda nos dois casos (com e sem DPS)
  const ramalLigX = topCX - 125;
  const padraoEntradaBottom = 42 + padraoEntradaBH;
  // Legenda do Ramal de Entrada (Energisa) — inserida no vão entre o Padrão de
  // Entrada e o Quadro de Distribuição, que hoje fica vazio. Usa o mesmo padrão
  // visual da legenda do Ramal de Ligação (acima), com os campos do Ramal de
  // Entrada. Precisa de espaço vertical extra, somado ao YSHIFT abaixo.
  const hasRamalEntradaLegend = isEnergisa;
  // Reduzido de 58 para 50 (8 pontos mais próximo) a pedido do usuário — espaço
  // extra reservado só quando há a legenda do Ramal de Entrada (Energisa); ainda
  // sobra folga suficiente entre o fim do texto dessa legenda e o Quadro de
  // Distribuição (não sobrepõe nada).
  const RAMAL_ENTRADA_GAP = 50;
  const ramalEntradaTapY = padraoEntradaBottom + 43;
  // Tudo que fica abaixo do Padrão de Entrada (Quadro de Distribuição em diante)
  // desce a mesma quantidade que o retângulo cresceu, pra sobrar espaço lá dentro
  // sem espremer o resto do diagrama. Vira um <g transform="translate(0,Y)"> mais
  // abaixo — com YSHIFT=0 (caso sem DPS e sem legenda do Ramal de Entrada) o
  // translate não faz nada, e o restante do diagrama fica byte-a-byte igual ao
  // de sempre.
  // -9.2 = redução total de ~33% na distância entre o retângulo do Padrão de
  // Entrada e o Quadro de Distribuição (vão de 28 unidades no caso comum, sem
  // Ramal de Entrada: -4.2 do primeiro pedido do usuário + -5 do segundo pedido)
  // — desloca o Quadro de Distribuição (e tudo que vem depois, dentro do <g>
  // abaixo) a mesma quantidade mais pra cima. O Padrão de Entrada, a legenda do
  // Ramal de Entrada e a LEGENDA (glossário, fora deste <g> — ver mais abaixo,
  // agora com posição fixa alinhada à Rede de Baixa Tensão) não se alteram.
  const YSHIFT = (padraoEntradaBH - 150) + (hasRamalEntradaLegend ? RAMAL_ENTRADA_GAP : 0) - 9.2;
  // Altura "base" do viewBox, antes do YSHIFT — ajustada para acompanhar de perto
  // o conteúdo realmente desenhado (o último elemento, nas colunas do inversor,
  // termina em y=1020, ou 1095 com saídas agrupadas), em vez do valor fixo antigo
  // 1295 (dimensionado para o selo que ficava dentro do SVG — já removido nesta
  // versão A4, que usa selo padronizado fora do SVG). Isso aumenta a escala final
  // do desenho em pelo menos ~30% (testado para 1 inversor) sem cortar nada.
  const vbHBottomMax = isSaidaAgrupada ? 1095 : 1020;
  const vbHeight = vbHBottomMax + 50 + YSHIFT;
  // Com DPS, D1 sobe (fica na altura onde antes ficava a derivação do DPS, um
  // pouco abaixo dela) — sem DPS, fica exatamente onde sempre esteve (y=145).
  const d1Y = hasDpsEntrada ? 138 : 145;
  // Derivação do DPS agora sai do trecho ABAIXO do D1 (não mais acima).
  const dpsTapY = d1Y + 7 + 8;
  // Só a linha horizontal que sai da linha central desce 15% (do trecho vertical
  // até o símbolo do DPS) — o símbolo, texto e Terra do DPS continuam no lugar.
  const dpsTapLineY = dpsTapY + 5;
  // Placa de Advertência (2ª ocorrência, dentro do Padrão de Entrada): sem DPS
  // continua exatamente onde sempre esteve (ao lado do D1, alinhada ao Ramal de
  // Ligação); com DPS, o lado esquerdo passa a ser ocupado pelo DPS, então ela
  // vai para o lado direito (acima do MEDIDOR), mais para baixo (a caixa cresceu
  // e sobrou espaço) e levemente à esquerda, para otimizar o espaço.
  // Energisa: placa de advertência um pouco mais para baixo e levemente para a
  // esquerda (ajuste fino de posição).
  const placa2XEnergisaShift = isEnergisa ? -20 : 0;
  // Sem DPS, a placa ficava muito na beirada esquerda do retângulo do Padrão
  // de Entrada — ajuste fino sutil para a direita e para cima.
  const placa2X = (hasDpsEntrada ? topCX + 112 : topCX - 86) + placa2XEnergisaShift;
  const placa2YEnergisaShift = isEnergisa ? 10 : 0;
  const placa2Y = (hasDpsEntrada ? 146 : 124) + placa2YEnergisaShift;
  const cargasX = isMultiInv ? Math.max(Math.round(miColBX(0)) - 55, numInversores === 2 ? 100 : -Infinity) : 195;
  // Legenda deslocada para a esquerda (mais próxima do Padrão de Entrada) para
  // aproveitar melhor a largura da folha A4 — ainda sem sobrepor nada do topo do
  // diagrama (que termina em topBR); a legenda e o conteúdo mais abaixo (colunas
  // do inversor) não compartilham a mesma faixa vertical, então não colidem.
  // Gap maior (115, era 55) e caixa mais estreita (178, era 238): sem DPS no
  // Padrão de Entrada, topBR encolhe mas o Quadro de Distribuição (largura fixa,
  // não depende de DPS) continua terminando no mesmo lugar — com o gap antigo a
  // legenda ficava próxima demais e era sobrescrita pela barra do Quadro de
  // Distribuição. A borda direita da legenda (legendX + largura) foi mantida
  // igual (115+178 = 55+238), então nada mais no desenho precisa mudar.
  const legendX = topBREntradaOriginal + 115;
  const legendW = 178;
  // 2+ inversores sem DPS no Padrão de Entrada: o Quadro de Distribuição sobe
  // (YSHIFT menor) e a legenda (y 28..243) ficava por cima dele. Nesse caso ela
  // sobe até terminar 12 acima do quadro e vai 50 para a direita (ainda dentro da
  // folga que já existe à direita, legendX+238). Nos demais casos nada muda.
  const LEGEND_H = 215;
  const qdDistTopY = 220 + YSHIFT;
  const legendMove = isMultiInv && 28 + LEGEND_H > qdDistTopY - 12;
  const legendY = legendMove ? qdDistTopY - 12 - LEGEND_H : 28;
  const legendDrawX = legendX + (legendMove ? 50 : 0);
  const miInvShift = isSaidaAgrupada ? 75 : 0;
  const miQccShift = isSaidaAgrupada ? 75 : 0;
  // Com 1 só inversor o circuito (Padrão de Entrada → Gerador) fica bem mais estreito
  // que a folha, deixando um vão grande antes da legenda. Desloca esse bloco pra
  // direita, aproximando-o da legenda (que não se move) — reduzido de 50 para 30 a
  // pedido do usuário, para abrir mais espaço entre o circuito e a legenda (que
  // também se deslocou para a direita). Não afeta multi-inversor (que já usa a
  // largura toda).
  const hShift = !isMultiInv ? 30 : 0;
  const hShiftTransform = hShift ? `translate(${hShift}, 0)` : undefined;

  // Dados do inversor (texto à esquerda da caixa): quando o nome (ou outro valor)
  // é longo demais e entraria na caixa, o bloco vai para a esquerda só o
  // necessário. Limite à esquerda: no inversor 1 até 120 a mais (a área visível
  // acompanha); nos demais, o que a coluna anterior desenha nessa altura (rótulo
  // INVERSOR N e textos de cabos; com 2 inversores, os relés e o ANTI-ILHAMENTO).
  // Se nem assim couber, Marca/Modelo quebram em mais linhas (até 3 extras, as
  // linhas de baixo descem junto); só em último caso a fonte diminui (mín. 5).
  // Nomes normais: nada muda.
  const SPEC_FS = 7.5;
  const SPEC_LH = 7;
  const tw = (s: string, bold = false) => textWidth(s, SPEC_FS, bold);
  const wrapSpec = (labelW: number, value: string, avail: number, k: number): string[] => {
    const w = (s: string) => textWidth(s, SPEC_FS, false) * k;
    const tokens = String(value).match(/[^\s\-/]+[\s\-/]*|[\s\-/]+/g) || [String(value)];
    const out: string[] = [];
    let cur = '';
    const room = () => avail - (out.length === 0 ? labelW * k : 0);
    for (const tok of tokens) {
      if (w((cur + tok).trimEnd()) <= room()) { cur += tok; continue; }
      if (cur) { out.push(cur.trimEnd()); cur = ''; }
      let t = tok.trimStart();
      while (w(t.trimEnd()) > room() && t.length > 1) {
        let n = 1;
        while (n < t.length && w(t.slice(0, n + 1)) <= room()) n++;
        out.push(t.slice(0, n)); t = t.slice(n);
      }
      cur = t;
    }
    if (cur.trimEnd() || out.length === 0) out.push(cur.trimEnd());
    return out;
  };
  const specFit = (fab: any, mod: any, fabLabelW: number, modLabelW: number, otherWs: number[], fixedW: number, x0: number, boxX: number, minX: number) => {
    const rightLimit = x0 + Math.max(boxX - x0 - 2, fixedW);
    const baseW = Math.max(fixedW, ...otherWs);
    const W = Math.max(baseW, fabLabelW + tw(String(fab ?? '')), modLabelW + tw(String(mod ?? '')));
    const plain = (x: number) => ({ x, fs: SPEC_FS, fab: [fab], mod: [mod], off: [0, 0, 0] });
    if (x0 + W <= rightLimit) return plain(x0);
    if (Math.max(minX, rightLimit - W) + W <= rightLimit) return plain(rightLimit - W);
    const x = minX;
    const avail = rightLimit - x;
    let best = null as null | { x: number; fs: number; fab: string[]; mod: string[]; off: number[] };
    for (let fs = SPEC_FS; fs >= 5; fs -= 0.25) {
      const k = fs / SPEC_FS;
      if (baseW * k > avail) continue;
      const f = wrapSpec(fabLabelW, String(fab ?? ''), avail, k), m = wrapSpec(modLabelW, String(mod ?? ''), avail, k);
      best = { x, fs, fab: f, mod: m, off: [0, (f.length - 1) * SPEC_LH, (f.length + m.length - 2) * SPEC_LH] };
      if (f.length + m.length - 2 <= 3) break;
    }
    return best || { x, fs: 5, fab: [fab], mod: [mod], off: [0, 0, 0] };
  };
  const singleSpecFit = specFit(singleInvSpec.fab, singleInvSpec.mod, tw('Marca: ', true), tw('Modelo: ', true), [
    tw('Potência: ', true) + tw(`${singleInvSpec.pot} kW`),
    tw('Entrada - Tensão max: ', true) + tw(`${singleInvSpec.vccMax} Vcc`),
    tw('  ') + tw('- Corrente max: ', true) + tw(`${singleInvSpec.iccMax} A`),
    tw('Saída - Tensão: ', true) + tw(`${tensaoNom} Vca`),
    tw('  ') + tw('- Corrente: ', true) + tw(`${singleInvSpec.corrOut} A`),
    singleInvSpec.tag ? tw(String(singleInvSpec.tag), true) : 0,
  ], tw('Ver datasheet para mais detalhes', true), 150, 280, 0);
  const invSpecFit = isMultiInv ? Array.from({ length: numInversores }, (_, i) => {
    const s = invSpecAt(i);
    const prevBR = i > 0 ? miColBX(i - 1) + miColW : 0;
    const minX = i === 0 ? miColBX(0) - 118 - 120 : prevBR + (numInversores <= 2 ? 178 : 45);
    return specFit(s.fab, s.mod, tw('Marca: '), tw('Modelo: '), [
      tw(`Potência: ${s.pot} kW`),
      tw(`Entrada - Tensão max: ${s.vccMax} Vcc`),
      tw(`  - Corrente max: ${s.iccMax} A`),
      tw(`Saída - Tensão: ${tensaoNom} Vca`),
      tw(`  - Corrente: ${s.corrOut} A`),
      s.tag ? tw(String(s.tag), true) : 0,
    ], tw('Ver datasheet para mais detalhes'), miColBX(i) - 118, miColBX(i), minX);
  }) : [];

  // Área visível acompanha o conteúdo: com colunas largas (3+ inversores) o desenho
  // começa antes de x=0 (dados do inversor 1, 118 à esquerda da caixa). 1-2: 0.
  const vbMinX = isMultiInv ? Math.min(0, miColBX(0) - 133, Math.floor(invSpecFit[0].x) - 15) : 0;
  // vbWidth acompanha de perto o conteúdo realmente desenhado: a legenda
  // (legendX+238) ou, se for maior, a caixa ANTI-ILHAMENTO da última coluna no
  // multi-inversor — em vez do valor fixo antigo, bem mais largo que o desenho
  // real.
  const rightAI = isMultiInv ? (miColBX(numInversores - 1) + miColW + 170) : 0;
  const vbWidth = Math.max(legendX + 238, rightAI) + 15 - vbMinX;

  // Moldura NBR 10068 + selo padronizado. 1-2 inversores continuam em A4
  // retrato (nada muda); a pedido do usuário, 3 inversores passam a usar A2
  // paisagem e 4+ inversores A1 paisagem — mesma convenção do PDF (selo
  // ocupando a metade direita da folha nessas duas, como no Padrão de
  // Entrada em A3 paisagem).
  // 2 inversores volta para A3 (A2 ficava grande demais só para 2) — a pedido
  // do usuário: 1->A4, 2->A3, 3->A2, 4+->A1.
  type SheetTier = 'A4' | 'A3' | 'A2' | 'A1' | 'A0';
  const SHEET_MM: Record<SheetTier, [number, number]> = { A4: [210, 297], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] };
  const frameOf = (t: SheetTier) => t === 'A4'
    ? { x: 25, y: 10, w: 175, h: 277 } // inalterado
    : { x: 25, y: 10, w: SHEET_MM[t][0] - 35, h: SHEET_MM[t][1] - 20 };
  const seloOf = (t: SheetTier, F: { x: number; y: number; w: number; h: number }) => t === 'A4'
    ? { x: 25, y: 251.3, w: 175, h: 35.7 } // full-width (inalterado)
    : { x: F.x + F.w / 2, y: F.y + F.h - 35.7, w: F.w / 2, h: 35.7 }; // metade direita
  // mm de papel por unidade do desenho numa folha (mesma conta da escala do PDF).
  const drawScaleOf = (t: SheetTier) => {
    const F = frameOf(t), S = seloOf(t, F);
    return Math.min((F.w - 2) / vbWidth, (S.y - F.y - 2) / vbHeight);
  };
  const SHEET_ORDER: SheetTier[] = ['A4', 'A3', 'A2', 'A1', 'A0'];
  // 3+ inversores: se o desenho ficaria menor que o de 2 inversores em A3 (onde a
  // altura é o limite), a folha sobe até caber nesse tamanho (no máximo A0).
  const sheetTier: SheetTier = (() => {
    let t: SheetTier = numInversores >= 4 ? 'A1' : (numInversores >= 3 ? 'A2' : (numInversores >= 2 ? 'A3' : 'A4'));
    if (numInversores < 3) return t;
    const refScale = (seloOf('A3', frameOf('A3')).y - frameOf('A3').y - 2) / vbHeight;
    while (drawScaleOf(t) < refScale && t !== 'A0') t = SHEET_ORDER[SHEET_ORDER.indexOf(t) + 1];
    return t;
  })();
  const PAGE_W_MM = SHEET_MM[sheetTier][0];
  const PAGE_H_MM = SHEET_MM[sheetTier][1];
  const FRAME = frameOf(sheetTier);
  const SELO = seloOf(sheetTier, FRAME);

  // Escala-para-caber da pré-visualização — a folha (até 841mm de largura, no
  // caso A1) não cabia na tela. A primeira versão só considerava a LARGURA
  // disponível, então a folha ainda podia ficar mais alta que a área visível
  // do cartão (que tem altura máxima própria, com rolagem vertical) — ainda
  // exigindo rolagem (vertical, e às vezes horizontal também, por causa da
  // barra de rolagem vertical reduzindo o espaço). Agora mede largura E
  // altura realmente disponíveis (a altura é calculada a partir do cartão
  // com rolagem própria — o ancestral mais próximo com overflow-y
  // auto/scroll — descontando o que já foi ocupado acima da folha dentro
  // dele: botão "Gerar PDF", avisos etc.) e usa a MENOR das duas escalas,
  // garantindo que a folha sempre caiba inteira, sem nenhuma rolagem.
  const previewWrapRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const [previewScale, setPreviewScale] = useState(1);
  useEffect(() => {
    const el = previewWrapRef.current;
    if (!el) return;
    const MM_TO_PX = 96 / 25.4;
    const sheetWidthPx = PAGE_W_MM * MM_TO_PX;
    const sheetHeightPx = PAGE_H_MM * MM_TO_PX;

    const findScrollAncestor = (node: HTMLElement | null): HTMLElement | null => {
      let cur = node?.parentElement ?? null;
      while (cur) {
        const oy = getComputedStyle(cur).overflowY;
        if (oy === 'auto' || oy === 'scroll') return cur;
        cur = cur.parentElement;
      }
      return null;
    };

    const updateScale = () => {
      const availableWidth = el.clientWidth;
      const scrollAncestor = findScrollAncestor(el);
      // Reserva o espaço do botão "Gerar PDF" que fica ABAIXO da folha
      // (altura + margem própria, invariável independente da escala atual)
      // e o padding inferior do próprio cartão com rolagem, para que a
      // escala calculada já deixe espaço pra eles e não sobre scroll.
      const bottomBar = bottomBarRef.current;
      const bottomBarHeight = bottomBar
        ? bottomBar.getBoundingClientRect().height + parseFloat(getComputedStyle(bottomBar).marginTop || '0')
        : 0;
      // Soma o padding inferior do próprio cartão com rolagem E de qualquer
      // wrapper intermediário entre a folha e esse cartão (ex.: a div
      // "bg-white rounded-lg p-4" que envolve o preview), já que o padding
      // deles também ocupa espaço dentro da área com rolagem.
      let wrapperPaddingBottom = 0;
      let wrapperNode = el.parentElement;
      while (wrapperNode && wrapperNode !== scrollAncestor) {
        wrapperPaddingBottom += parseFloat(getComputedStyle(wrapperNode).paddingBottom || '0');
        wrapperNode = wrapperNode.parentElement;
      }
      const scrollAncestorPaddingBottom = scrollAncestor
        ? parseFloat(getComputedStyle(scrollAncestor).paddingBottom || '0')
        : 0;
      const availableHeight = scrollAncestor
        ? scrollAncestor.getBoundingClientRect().bottom - el.getBoundingClientRect().top - scrollAncestorPaddingBottom - wrapperPaddingBottom - bottomBarHeight
        : window.innerHeight * 0.8;
      if (availableWidth <= 0 || availableHeight <= 0) return;
      const scale = Math.min(1, availableWidth / sheetWidthPx, availableHeight / sheetHeightPx);
      setPreviewScale(Math.max(0.1, scale));
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    window.addEventListener('resize', updateScale);
    return () => { ro.disconnect(); window.removeEventListener('resize', updateScale); };
  }, [PAGE_W_MM, PAGE_H_MM]);

  const handleGeneratePdf = async () => {
    setGenerating(true);
    try {
      const { pdf } = await import('@react-pdf/renderer');
      const { DiagramaUnifilarA4PDF } = await import('./DiagramaUnifilarA4PDF');
      const React = await import('react');
      const clientName = pd?.nomeClienteFinal || 'projeto';
      const filename = `Diagrama Unifilar - ${clientName}.pdf`;
      const blob = await pdf(React.createElement(DiagramaUnifilarA4PDF, { projectData, placaAdvertencia })).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Erro ao gerar PDF:', err);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <>
      {/* PDF download button */}
      <div className="mb-6 flex justify-center">
        <Button
          onClick={handleGeneratePdf}
          disabled={generating}
          size="lg"
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 text-base font-semibold shadow-lg"
        >
          {generating ? (
            <><Loader2 className="mr-2 h-5 w-5 animate-spin" />Gerando PDF...</>
          ) : (
            <><FileDown className="mr-2 h-5 w-5" />Gerar PDF Diagrama Unifilar</>
          )}
        </Button>
      </div>

      {/* ═══ FOLHA — mesma estrutura de moldura/selo padronizada usada no
          Diagrama de Blocos. O diagrama original (viewBox dinâmico) fica
          dentro da área de conteúdo, com rolagem se necessário — a
          escala-para-caber de fato é aplicada apenas no PDF. O wrapper abaixo
          só encolhe a EXIBIÇÃO da folha pra caber na tela (via CSS transform),
          sem alterar nada do conteúdo/tamanho real usado no PDF. ═══ */}
      <div ref={previewWrapRef} style={{ width: '100%', height: `${PAGE_H_MM * previewScale}mm`, overflow: 'hidden' }}>
      <div style={{ position: 'relative', width: `${PAGE_W_MM}mm`, height: `${PAGE_H_MM}mm`, background: '#ffffff', margin: '0 auto', fontFamily: 'Arial, sans-serif', transform: `scale(${previewScale})`, transformOrigin: 'top center' }}>
        {sheetTier === 'A4' ? (
        <>
        {/* borda de corte */}
        <div style={{ position: 'absolute', left: '0.5mm', top: '0.5mm', width: '209mm', height: '296mm', border: '0.6mm solid #161513', boxSizing: 'border-box' }} />
        {/* quadro NBR 10068 (margem esq. 25mm p/ encadernação) */}
        <div style={{ position: 'absolute', left: '25mm', top: '10mm', width: '175mm', height: '277mm', border: '0.6mm solid #161513', boxSizing: 'border-box' }} />
        {/* marcas de centragem */}
        <div style={{ position: 'absolute', left: '112.15mm', top: '0.5mm', width: '0.7mm', height: '9.5mm', background: '#161513' }} />
        <div style={{ position: 'absolute', left: '112.15mm', top: '287mm', width: '0.7mm', height: '9.5mm', background: '#161513' }} />
        <div style={{ position: 'absolute', left: '0.5mm', top: '148.15mm', width: '24.5mm', height: '0.7mm', background: '#161513' }} />
        <div style={{ position: 'absolute', left: '200mm', top: '148.15mm', width: '9.5mm', height: '0.7mm', background: '#161513' }} />
        </>
        ) : (
        <>
        {/* borda de corte — A2/A1 paisagem */}
        <div style={{ position: 'absolute', left: '0.5mm', top: '0.5mm', width: `${PAGE_W_MM - 1}mm`, height: `${PAGE_H_MM - 1}mm`, border: '0.6mm solid #161513', boxSizing: 'border-box' }} />
        {/* quadro NBR 10068 (margem esq. 25mm p/ encadernação) */}
        <div style={{ position: 'absolute', left: `${FRAME.x}mm`, top: `${FRAME.y}mm`, width: `${FRAME.w}mm`, height: `${FRAME.h}mm`, border: '0.6mm solid #161513', boxSizing: 'border-box' }} />
        {/* marcas de centragem — no ponto médio real do quadro */}
        <div style={{ position: 'absolute', left: `${FRAME.x + FRAME.w / 2}mm`, top: '0.5mm', width: '0.7mm', height: '9.5mm', background: '#161513' }} />
        <div style={{ position: 'absolute', left: `${FRAME.x + FRAME.w / 2}mm`, top: `${FRAME.y + FRAME.h}mm`, width: '0.7mm', height: '9.5mm', background: '#161513' }} />
        <div style={{ position: 'absolute', left: '0.5mm', top: `${FRAME.y + FRAME.h / 2}mm`, width: `${FRAME.x - 0.5}mm`, height: '0.7mm', background: '#161513' }} />
        <div style={{ position: 'absolute', left: `${FRAME.x + FRAME.w}mm`, top: `${FRAME.y + FRAME.h / 2}mm`, width: `${PAGE_W_MM - 0.5 - (FRAME.x + FRAME.w)}mm`, height: '0.7mm', background: '#161513' }} />
        </>
        )}

      {/* Diagrama — área de conteúdo entre o topo do quadro e o selo */}
      <div style={{ position: 'absolute', left: `${FRAME.x}mm`, top: `${FRAME.y}mm`, width: `${FRAME.w}mm`, height: `${SELO.y - FRAME.y}mm`, overflow: 'auto', boxSizing: 'border-box' }}>
      {/* "Jogar todo o desenho 5 unidades pra cima", a pedido do usuário — leve
          ajuste de posição (a área acima tem rolagem própria, então isso nunca
          corta nada, só muda o ponto de partida do scroll). */}
      <div style={{ padding: '4px', marginTop: '-1mm' }}>
        <svg
          viewBox={`${vbMinX} -34.2 ${vbWidth} ${vbHeight}`}
          width="100%"
          style={{ maxWidth: sheetTier === 'A4' ? vbWidth : undefined, display: 'block', margin: '0 auto' }}
          xmlns="http://www.w3.org/2000/svg"
          fontFamily="Arial, Helvetica, sans-serif"
        >

          {/* Com 1 inversor, todo o circuito (menos a placa CPFL do canto, que fica
              sempre fixa no canto esquerdo da folha) desloca hShift px pra direita —
              com hShift=0 (multi-inversor) o transform não faz nada. */}
          <g transform={hShiftTransform}>
          {/* ═══════════════ REDE DE BAIXA TENSÃO ═══════════════ — com 2+
              inversores, o fim da linha (antes fixo em 756) podia passar do
              início da legenda (legendX), encostando nela; agora para sempre
              antes, com uma folga de 15. */}
          <line
            x1={isMultiInv ? 144 : 90} y1="8"
            x2={isMultiInv ? Math.min(756, legendX - 15) : 490} y2="8"
            stroke="#000" strokeWidth="1.8"
          />
          <text x={topCX} y="1" fontSize="10" fontWeight="bold" textAnchor="middle">REDE DE BAIXA TENSÃO</text>

          {/* Ponto de entrega — linha vertical contínua até o retângulo do Padrão
              de Entrada (antes parava em y=24, deixando um vão até a caixa
              começar em y=42). A seta continua marcando o ponto de entrega, só
              a linha embaixo dela que agora emenda com a caixa. */}
          <line    x1={topCX} y1="8" x2={topCX} y2="42" stroke="#000" strokeWidth="1" />
          <polygon points={`${topCX - 5},8 ${topCX + 5},8 ${topCX},20`} fill="#000" />
          <text x={topCX + 8} y="24" fontSize="8.5">PONTO DE ENTREGA</text>

          {/* ═══════════════ PADRÃO DE ENTRADA ═══════════════ */}
          <rect x={topBX} y="42" width={topBR - topBX} height={padraoEntradaBH} fill="white" stroke="#000" strokeWidth="1.2" />
          <text x={topCX + 66} y="57" fontSize="9.5" fontWeight="bold" textAnchor="middle">PADRÃO DE ENTRADA</text>
          <text x={topCX + 66} y="67" fontSize="8"   textAnchor="middle">(caixa de medição)</text>
          {/* ACESSADA/ACESSANTE — em cima do retângulo (acima da borda superior,
              não dentro da caixa), coladas na borda direita */}
          <text x={topBR - 6} y="39" fontSize="7" textAnchor="end">ACESSADA</text>
          <text x={topBR - 6} y="50" fontSize="7" textAnchor="end">ACESSANTE</text>
          </g>

          {/* ═══════════════ PLACA DE ADVERTÊNCIA (CPFL) — ao lado esquerdo do PADRÃO DE ENTRADA (fixa, não desloca) ═══════════════ */}
          {isCPFL && placaAdvertencia && (
            <g>
              <image
                href={placaAdvertencia.imagem_url}
                x={14} y={44} width={42} height={45}
                preserveAspectRatio="xMidYMid meet"
              />
              {PLACA_ADVERTENCIA_CPFL_LINES.map((line, i) => (
                <text key={i} x={14} y={103 + i * 8} fontSize="5.5">{line}</text>
              ))}
            </g>
          )}

          <g transform={hShiftTransform}>
          {/* Main vertical — starts at box top (y=42) to close the small gap */}
          <line x1={topCX} y1="42" x2={topCX} y2={d1Y - 7} stroke="#000" strokeWidth="1" />

          {/* Horizontal tap to MEDIDOR (branch right) */}
          <line x1={topCX} y1="85" x2={topCX + 15} y2="85" stroke="#000" strokeWidth="1" />

          {/* MEDIDOR box — right of main line */}
          <rect x={topCX + 15} y="71" width="95" height="28" fill="white" stroke="#000" strokeWidth="1" />
          <text x={topCX + 62} y="88" fontSize="11" fontWeight="bold" textAnchor="middle">MEDIDOR</text>

          {/* Ramal de Ligação — drawn AFTER rects so it's visible over white fills */}
          <text x={ramalLigX} y="78"  fontSize="7.8" fontWeight="bold">Ramal de Ligação</text>
          <text x={ramalLigX} y="87"  fontSize="7.8" fontWeight="bold">{`Alumínio ${ramalTipo} - 1,0 kV`}</text>
          <text x={ramalLigX} y="96"  fontSize="7.8">{`${nFaseRL} #${secaoFase}mm² (F)`}</text>
          <text x={ramalLigX} y="105" fontSize="7.8">{`1 #${secaoNeutro}mm² (N)`}</text>

          {/* Placa de Advertência (CPFL/Equatorial/Energisa) — dentro do Padrão de
              Entrada. Sem DPS, ao lado esquerdo do D1 (posição de sempre); com DPS,
              ao lado direito (acima do MEDIDOR), já que o lado esquerdo passa a ser
              do DPS. */}
          {hasPlacaInterna && placaAdvertencia && (
            <image
              href={placaAdvertencia.imagem_url}
              x={placa2X} y={placa2Y} width={42 * placaInternaSize} height={45 * placaInternaSize}
              preserveAspectRatio="xMidYMid meet"
            />
          )}

          {/* D1 on main vertical line — com DPS, sobe para a altura de onde antes
              ficava a derivação do DPS (um pouco abaixo dela). */}
          <Disjuntor x={topCX} y={d1Y} />
          <text x={topCX + 15} y={d1Y - 2} fontSize="8.5">D1</text>
          <text x={topCX + 15} y={d1Y + 7} fontSize="7.5">{djLabel}</text>

          {/* DPS no Padrão de Entrada (Setup do Projeto) — mesmo padrão visual do DPS do
              Quadro de Proteção CA (derivação da linha principal + símbolo + Terra), do
              lado esquerdo do D1, com a derivação saindo do trecho da linha principal
              ABAIXO do D1 (não acima). */}
          {hasDpsEntrada && (
            <>
              <line x1={topCX} y1={dpsTapLineY} x2={topCX - 70} y2={dpsTapLineY} stroke="#000" strokeWidth="0.8" />
              <line x1={topCX - 70} y1={dpsTapLineY} x2={topCX - 70} y2={dpsTapY + 34} stroke="#000" strokeWidth="0.8" />
              <DPSSymbol x={topCX - 70} y={dpsTapY + 43} />
              <line x1={topCX - 70} y1={dpsTapY + 52} x2={topCX - 70} y2={dpsTapY + 64} stroke="#000" strokeWidth="0.8" />
              <Terra x={topCX - 70} y={dpsTapY + 64} />
              <text x={topCX - 145} y={dpsTapY + 10} fontSize="7.5" fontWeight="bold">{`${dpsEntradaQtd}x DPS`}</text>
              <text x={topCX - 145} y={dpsTapY + 19} fontSize="7.5">275 Vca, 20-40 kA</text>
              <text x={topCX - 145} y={dpsTapY + 28} fontSize="7.5">{dpsEntradaClasse}</text>
            </>
          )}

          {/* Wire D1 → out of PADRÃO (continuous, grounding branch removed) — desce até o
              novo topo (deslocado) do Quadro de Distribuição. A derivação do DPS (acima)
              tapeia nesta mesma linha, no ponto dpsTapY. */}
          <line x1={topCX} y1={d1Y + 7} x2={topCX} y2={220 + YSHIFT} stroke="#000" strokeWidth="1" />

          {/* Terra — lower-right corner of PADRÃO DE ENTRADA (same style as QUADRO DIST) */}
          <Terra x={topBR - 18} y={padraoEntradaBottom} />

          {/* Legenda do Ramal de Entrada (Energisa) — no vão entre o Padrão de Entrada
              e o Quadro de Distribuição, do lado direito da linha principal, mesmo
              padrão visual da derivação "Cabos CA" (linha tracejada + texto à direita). */}
          {hasRamalEntradaLegend && (
            <>
              <line x1={topCX} y1={ramalEntradaTapY} x2={topCX + 12} y2={ramalEntradaTapY} stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
              <text x={topCX + 15} y={ramalEntradaTapY - 7} fontSize="7.5" fontWeight="bold">Ramal de Entrada - HEPR/XLPE 90°C</text>
              <text x={topCX + 15} y={ramalEntradaTapY + 1} fontSize="7.5">{`${nFaseRL} #${secaoFaseEntrada}mm² (F)`}</text>
              <text x={topCX + 15} y={ramalEntradaTapY + 9} fontSize="7.5">{`1 #${secaoNeutroEntrada}mm² (N)`}</text>
            </>
          )}
          </g>

          {/* ═══ TUDO A PARTIR DAQUI (Quadro de Distribuição em diante) desce YSHIFT
              pixels — com YSHIFT=0 (sem DPS no Padrão de Entrada) o translate não
              muda nada, então nada abaixo deste ponto é afetado no caso comum. ═══ */}
          <g transform={`translate(0, ${YSHIFT})`}>
          {/* Circuito (Quadro Distribuição → Gerador) também desloca hShift px pra
              direita com 1 inversor — legenda/selo/logo (fora deste <g>) não se
              movem. */}
          <g transform={hShiftTransform}>

          {/* ═══════════════ QUADRO DE DISTRIBUIÇÃO ═══════════════ */}
          <rect
            x={isMultiInv ? miColBX(0) - 99 : 142}
            y="220"
            width={isMultiInv ? miSectionW + 168 + qdDistExtraDir : 386}
            height="82"
            fill="white" stroke="#000" strokeWidth="1.2"
          />
          <text
            x={isMultiInv ? miColBX(numInversores - 1) + miColW + 52 + qdDistExtraDir : 512}
            y="233"
            fontSize="10.5" fontWeight="bold" textAnchor="end"
          >QUADRO DE DISTRIBUIÇÃO</text>

          {/* Main vertical line through box */}
          <line x1={topCX} y1="220" x2={topCX} y2={isMultiInv ? 255 : 302} stroke="#000" strokeWidth="1" />

          {/* Barramento horizontal */}
          <line
            x1={isMultiInv ? miColBX(0) - 80 : 175} y1="255"
            x2={isMultiInv ? miColBX(numInversores - 1) + miColW + 55 : 495} y2="255"
            stroke="#000" strokeWidth="1"
          />

          {/* Terra — lower-right corner of QD */}
          <Terra x={isMultiInv ? miColBX(numInversores - 1) + miColW + 55 + qdDistExtraDir : 505} y={302} />

          {/* Cargas derivation — inside QD box */}
          <line x1={cargasX} y1="255" x2={cargasX} y2="315" stroke="#000" strokeWidth="1" />
          <polygon points={`${cargasX - 5},315 ${cargasX + 5},315 ${cargasX},325`} fill="#000" />
          <text x={cargasX + 20} y="314" fontSize="7.8">{`Cargas (${cargaKw !== '___' ? cargaKw : '--'} kW)`}</text>
          <text x={cargasX + 20} y="323" fontSize="7.8">{`Tensão Nominal: ${tensaoNom} V`}</text>
          <text x={cargasX + 20} y="332" fontSize="7.8">{`Corrente: ${corrCargas !== '___' ? corrCargas : '--'} A`}</text>

          {!isMultiInv && (<>
          {/* Wire → QUADRO CA (+10px extra gap) */}
          <line x1={CX} y1="302" x2={CX} y2="358" stroke="#000" strokeWidth="1" />

          {/* CA cables annotation — centered on main line */}
          <line x1={CX} y1="330" x2={CX + 12} y2="330" stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
          <text x={CX + 15} y="323" fontSize="7.5" fontWeight="bold">Cabos CA - PVC 70°C - 1,0 kV</text>
          <text x={CX + 15} y="331" fontSize="7.5">{`${caboCaFCount} #${physicalInvCabo[0]?.secaoFase || caboCaFase}mm² (F)`}</text>
          <text x={CX + 15} y="340" fontSize="7.5">{`1 #${physicalInvCabo[0]?.secaoNeutro || caboCaNeutro}mm² ${caboCaMidLabel}`}</text>
          <text x={CX + 15} y="349" fontSize="7.5">{`1 #${physicalInvCabo[0]?.secaoTerra || caboCaTerra}mm² (T)`}</text>

          {/* ═══════════════ QUADRO DE PROTEÇÃO CA ═══════════════ */}
          {/* Levemente mais larga para a esquerda que o QUADRO DE PROTEÇÃO CC (mantém BR fixo) */}
          <rect x={BX - 15} y="358" width={BW + 15} height="122" fill="white" stroke="#000" strokeWidth="1.2" />
          <text x={BR - 8} y="370" fontSize="10" fontWeight="bold" textAnchor="end">QUADRO DE</text>
          <text x={BR - 8} y="382" fontSize="10" fontWeight="bold" textAnchor="end">PROTEÇÃO CA</text>

          {/* DPS CA label (left inside box) */}
          <text x="218" y="396" fontSize="7.5" fontWeight="bold">{dpsLabel}</text>
          <text x="218" y="405" fontSize="7.5">275 Vca, 20-40 kA</text>
          <text x="218" y="414" fontSize="7.5">Classe II</text>

          {/* Main vertical — continuous from box top (y=358) through D2 */}
          <line x1={CX} y1="358" x2={CX} y2="408" stroke="#000" strokeWidth="1" />

          {/* Tap main wire → DPS CA (slightly lower for label clearance) */}
          <line x1={CX} y1="385" x2="290" y2="385" stroke="#000" strokeWidth="0.8" />
          <line x1="290" y1="385" x2="290" y2="420" stroke="#000" strokeWidth="0.8" />
          <DPSSymbol x={290} y={429} />
          <line x1="290" y1="438" x2="290" y2="450" stroke="#000" strokeWidth="0.8" />
          <Terra x={290} y={450} />

          {/* D2 — moved slightly lower to center in box */}
          <Disjuntor x={CX} y={415} />
          <text x={CX + 15} y="413" fontSize="8.5">D2</text>
          <text x={CX + 15} y="423" fontSize="7.5">{`${d2Tipo} - ${d2Corr} A / ${djTensao} Vca`}</text>
          <line x1={CX} y1="422" x2={CX} y2="480" stroke="#000" strokeWidth="1" />

          {/* Wire → INVERSOR */}
          <line x1={CX} y1="480" x2={CX} y2="554" stroke="#000" strokeWidth="1" />

          {/* CA cables annotation — between QUADRO CA exit and INVERSOR (same style as DIST→CA) */}
          <line x1={CX} y1="502" x2={CX + 12} y2="502" stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
          <text x={CX + 15} y="495" fontSize="7.5" fontWeight="bold">Cabos CA - PVC 70°C - 1,0 kV</text>
          <text x={CX + 15} y="503" fontSize="7.5">{`${caboCaFCount} #${physicalInvCabo[0]?.secaoFase || caboCaFase}mm² (F)`}</text>
          <text x={CX + 15} y="512" fontSize="7.5">{`1 #${physicalInvCabo[0]?.secaoNeutro || caboCaNeutro}mm² ${caboCaMidLabel}`}</text>
          <text x={CX + 15} y="521" fontSize="7.5">{`1 #${physicalInvCabo[0]?.secaoTerra || caboCaTerra}mm² (T)`}</text>

          {/* ═══════════════ INVERSOR ═══════════════ */}
          {/* Reduced to ~1/4 size (w=120, h=55), centered at CX */}
          {/* Label outside box, above upper-right corner */}
          <text x="400" y="551" fontSize="10.5" fontWeight="bold" textAnchor="end">INVERSOR</text>
          <rect x="280" y="554" width="120" height="55" fill="white" stroke="#000" strokeWidth="1.2" />

          {/* Diagonal line across inversor — corner to corner */}
          <line x1="280" y1="554" x2="400" y2="609" stroke="#000" strokeWidth="0.9" />
          {/* AC ~ symbol — lower-left corner of inversor */}
          <path
            d="M284,598 Q288,591 292,598 Q296,605 300,598"
            stroke="#000" strokeWidth="0.9" fill="none"
          />
          {/* DC = symbol — upper-right corner of inversor */}
          <line x1="374" y1="560" x2="396" y2="560" stroke="#000" strokeWidth="0.9" />
          <line x1="374" y1="564" x2="396" y2="564" stroke="#000" strokeWidth="0.9" />

          {/* Horizontal line from right side of inversor → vertical line connecting relay boxes */}
          <line x1="400" y1="581" x2="467" y2="581" stroke="#000" strokeWidth="1" />
          {/* Vertical line connecting all relay boxes — shifted up to align midpoint with y=581 */}
          <line x1="467" y1="534" x2="467" y2="651" stroke="#000" strokeWidth="1" />

          {/* Left annotation — moved closer to inversor (x=150) */}
          <text x={singleSpecFit.x} y="557" fontSize={singleSpecFit.fs}><tspan fontWeight="bold">Marca: </tspan>{singleSpecFit.fab[0]}</text>
          {singleSpecFit.fab.slice(1).map((t, j) => <text key={`sfab-${j}`} x={singleSpecFit.x} y={557 + SPEC_LH * (j + 1)} fontSize={singleSpecFit.fs}>{t}</text>)}
          <text x={singleSpecFit.x} y={564 + singleSpecFit.off[1]} fontSize={singleSpecFit.fs}><tspan fontWeight="bold">Modelo: </tspan>{singleSpecFit.mod[0]}</text>
          {singleSpecFit.mod.slice(1).map((t, j) => <text key={`smod-${j}`} x={singleSpecFit.x} y={564 + singleSpecFit.off[1] + SPEC_LH * (j + 1)} fontSize={singleSpecFit.fs}>{t}</text>)}
          <text x={singleSpecFit.x} y={571 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs}><tspan fontWeight="bold">Potência: </tspan>{singleInvSpec.pot} kW</text>
          <text x={singleSpecFit.x} y={578 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs}><tspan fontWeight="bold">Entrada - Tensão max: </tspan>{singleInvSpec.vccMax} Vcc</text>
          <text x={singleSpecFit.x} y={585 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs}>  <tspan fontWeight="bold">- Corrente max: </tspan>{singleInvSpec.iccMax} A</text>
          <text x={singleSpecFit.x} y={592 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs}><tspan fontWeight="bold">Saída - Tensão: </tspan>{tensaoNom} Vca</text>
          <text x={singleSpecFit.x} y={599 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs}>  <tspan fontWeight="bold">- Corrente: </tspan>{singleInvSpec.corrOut} A</text>
          <text x={singleSpecFit.x} y={606 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fontStyle="italic" fontWeight="bold">Ver datasheet para mais detalhes</text>
          {singleInvSpec.tag && <text x={singleSpecFit.x} y={614 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fontWeight="bold">{singleInvSpec.tag}</text>}

          {/* Protection relay boxes — raised so column midpoint aligns with inversor horizontal (y=581) */}
          {([
            { l: '25', s: '' },
            { l: '27', s: '' },
            { l: '59', s: '' },
            { l: '81', s: 'U/O' },
          ] as { l: string; s: string }[]).map(({ l, s }, i) => (
            <g key={l}>
              {/* Horizontal connection from vertical line (x=467) to box left (x=490) at box center */}
              <line x1="467" y1={544 + i * 25} x2="490" y2={544 + i * 25} stroke="#000" strokeWidth="0.8" />
              <rect x="490" y={534 + i * 25} width={26} height={20} fill="white" stroke="#000" strokeWidth="0.8" />
              <text
                x="503"
                y={s ? 545 + i * 25 : 548 + i * 25}
                fontSize="9" fontWeight="bold" textAnchor="middle"
              >{l}</text>
              {s && (
                <text x="503" y={552 + i * 25} fontSize="7.5" textAnchor="middle">{s}</text>
              )}
            </g>
          ))}
          {/* ANTI-ILHAMENTO — rectangular block, connected with horizontal line */}
          <line x1="467" y1="643" x2="490" y2="643" stroke="#000" strokeWidth="0.8" />
          <rect x="490" y="635" width="90" height="16" fill="white" stroke="#000" strokeWidth="0.8" />
          <text x="535" y="646" fontSize="8" textAnchor="middle">ANTI-ILHAMENTO</text>

          {/* Wire INVERSOR → QUADRO CC — y2 reduzido de 708 para 703 (5% menos que o
              vão de 99 unidades entre o Inversor e o Quadro CC) a pedido do usuário —
              o Quadro CC em diante foi deslocado 5 unidades pra cima (ver
              <g transform="translate(0,-5)"> abaixo). */}
          <line x1={CX} y1="609" x2={CX} y2="703" stroke="#000" strokeWidth="1" />

          {/* CC cables annotation — between INVERSOR and QUADRO CC (tap from main line) */}
          <line x1={CX} y1="644" x2={CX + 12} y2="644" stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
          <text x={CX + 15} y="636" fontSize="7.5" fontWeight="bold">Cabos CC Fotovoltaico -</text>
          <text x={CX + 15} y="644" fontSize="7.5" fontWeight="bold">HEPR/XLPO 1,8 kV:</text>
          <text x={CX + 15} y="653" fontSize="7.5">Para cada string:</text>
          <text x={CX + 15} y="661" fontSize="7.5">{`1 #${caboCC}mm² (-)`}</text>
          <text x={CX + 15} y="669" fontSize="7.5">{`1 #${caboCC}mm² (+)`}</text>
          <text x={CX + 15} y="677" fontSize="7.5" fontWeight="bold">Cabo PE - HEPR/XLPO 1,8 kV:</text>
          <text x={CX + 15} y="685" fontSize="7.5">1 #6,0mm² (T)</text>

          {/* Quadro de Proteção CC em diante (até o Gerador/Módulos) deslocado 5
              unidades pra cima — reduz em 5% a distância entre o Inversor e o
              Quadro CC (vão de 99 unidades), a pedido do usuário. */}
          <g transform="translate(0, -5)">
          {/* ═══════════════ QUADRO DE PROTEÇÃO CC ═══════════════ */}
          {/* Levemente mais larga para a esquerda (mantém BR fixo) */}
          <rect x={BX - 15} y="708" width={BW + 15} height="140" fill="white" stroke="#000" strokeWidth="1.2" />
          {/* Label — upper right (same style as QUADRO CA) */}
          <text x={BR - 8} y="720" fontSize="10" fontWeight="bold" textAnchor="end">QUADRO DE</text>
          <text x={BR - 8} y="732" fontSize="10" fontWeight="bold" textAnchor="end">PROTEÇÃO CC</text>

          {/* (ACOPLADO AO INVERSOR FV) — only when stringbox is NOT external */}
          {!hasStringbox && (
            <>
              <text x={BX - 9} y="721" fontSize="7.5">(ACOPLADO AO</text>
              <text x={BX - 9} y="730" fontSize="7.5">INVERSOR FV)</text>
            </>
          )}

          {/* DPS CC label (left inside box) */}
          <text x="218" y="758" fontSize="7.5" fontWeight="bold">DPS CC</text>
          <text x="218" y="767" fontSize="7.5">1040 Vcc, 18-40 kA</text>
          <text x="218" y="776" fontSize="7.5">Classe II</text>

          {/* Main vertical — from box top to just above upper circle of C1 (gap = switch open space) */}
          <line x1={CX} y1="708" x2={CX} y2="745" stroke="#000" strokeWidth="1" />

          {/* Tap main → DPS CC (shifted right to x=290, same as DPS CA) */}
          <line x1={CX} y1="725" x2="290" y2="725" stroke="#000" strokeWidth="0.8" />
          <line x1="290" y1="725" x2="290" y2="780" stroke="#000" strokeWidth="0.8" />
          <DPSSymbol x={290} y={789} />
          <line x1="290" y1="798" x2="290" y2="810" stroke="#000" strokeWidth="0.8" />
          <Terra x={290} y={810} />

          {/* C1 Chave Seccionadora on main wire */}
          <ChaveSeccionadora x={CX} y={766} />
          <text x={CX + 22} y="758" fontSize="7.5">C1</text>
          <text x={CX + 22} y="768" fontSize="7.5">Chave Seccionadora</text>
          <text x={CX + 22} y="777" fontSize="7.5">(4 polos)</text>
          <text x={CX + 22} y="786" fontSize="7.5">1200 Vcc 32 A</text>

          {/* Wire out of QUADRO CC — starts right after C1 bottom circle (y≈770) */}
          <line x1={CX} y1="770" x2={CX} y2="848" stroke="#000" strokeWidth="1" />

          {/* CC cables annotation — between QUADRO CC and GERADOR/modules (tap from main line) */}
          <line x1={CX} y1="872" x2={CX + 12} y2="872" stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
          <text x={CX + 15} y="865" fontSize="7.5" fontWeight="bold">Cabos CC Fotovoltaico -</text>
          <text x={CX + 15} y="873" fontSize="7.5" fontWeight="bold">HEPR/XLPO 1,8 kV:</text>
          <text x={CX + 15} y="882" fontSize="7.5">Para cada string:</text>
          <text x={CX + 15} y="890" fontSize="7.5">{`1 #${caboCC}mm² (-)`}</text>
          <text x={CX + 15} y="898" fontSize="7.5">{`1 #${caboCC}mm² (+)`}</text>
          <text x={CX + 15} y="906" fontSize="7.5" fontWeight="bold">Cabo PE - HEPR/XLPO 1,8 kV:</text>
          <text x={CX + 15} y="914" fontSize="7.5">1 #6,0mm² (T)</text>

          {/* ═══════════════ G — GERADOR ═══════════════ */}
          <line x1={CX} y1="848" x2={CX} y2="935" stroke="#000" strokeWidth="1" />
          <circle cx={CX} cy="971" r="35" fill="white" stroke="#000" strokeWidth="1.5" />
          <text x={CX} y="978" fontSize="22" fontWeight="bold" textAnchor="middle">G</text>
          <line x1={CX} y1="1006" x2={CX} y2="1020" stroke="#000" strokeWidth="1.2" />
          <Terra x={CX} y={1020} />

          {/* Module annotation (right of G) */}
          <line x1={CX + 35} y1="971" x2={CX + 52} y2="971" stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
          <text x={CX + 55} y="938" fontSize="7.5" fontWeight="bold">{`Módulos Fotovoltaicos${singleModSpec.tag ? ' ' + singleModSpec.tag : ''}:`}</text>
          <text x={CX + 55} y="948" fontSize="7.5">Marca: {singleModSpec.fab}</text>
          <text x={CX + 55} y="957" fontSize="7.5">Modelo: {singleModSpec.mod}</text>
          <text x={CX + 55} y="966" fontSize="7.5">Potência do módulo: {singleModSpec.pot} W</text>
          <text x={CX + 55} y="975" fontSize="7.5">Tensão do módulo: {singleModSpec.vpmp} V</text>
          <text x={CX + 55} y="984" fontSize="7.5">Corrente de saída do módulo: {singleModSpec.isc} A</text>
          <text x={CX + 55} y="993" fontSize="7.5">Quantidade: {singleUnitModulos?.qtdDescr ?? qtdDescr}</text>
          <text x={CX + 55} y="1002" fontSize="7.5">Potência total: {singleUnitModulos?.kwpStr ?? potKwp} kWp</text>
          <text x={CX + 55} y="1011" fontSize="7.5">{singleUnitModulos?.tensaoLabel ?? tensaoLabel}: {singleUnitModulos?.tensaoStr ?? tensaoStr} V</text>
          <text x={CX + 55} y="1020" fontSize="7.5">{singleUnitModulos?.corrLabel ?? corrLabel}: {singleModCorr} A</text>
          </g>
          </>)}

          {/* ── Multi-inverter columns ── */}
          {isMultiInv && (<>

            {/* ═══ UNIFIED QD CA — saídas agrupadas ═══ */}
            {isSaidaAgrupada && (<>
              {/* Barramento → QD CA unificado */}
              <line x1={topCX} y1={255} x2={topCX} y2={358} stroke="#000" strokeWidth="1" />
              {/* Cabos CA — barramento → QD CA (cabo geral) */}
              <line x1={topCX} y1={322} x2={topCX + 12} y2={322} stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
              <text x={topCX + 15} y={315} fontSize="7.5" fontWeight="bold">Cabos CA - PVC 70°C - 1,0 kV</text>
              <text x={topCX + 15} y={323} fontSize="7.5">{`${caboCaFCount} #${caboQuadroCA}mm² (F)`}</text>
              <text x={topCX + 15} y={331} fontSize="7.5">{`1 #${caboQuadroCA}mm² ${caboCaMidLabel}`}</text>
              <text x={topCX + 15} y={339} fontSize="7.5">{`1 #${caboQuadroCA}mm² (T)`}</text>
              {/* Retângulo unificado QD Proteção CA */}
              <rect
                x={miColBX(0) - 99}
                y={358}
                width={miSectionW + 168}
                height={185}
                fill="white" stroke="#000" strokeWidth="1.2"
              />
              <text x={miColBX(numInversores - 1) + miColW + 52} y={370} fontSize="9" fontWeight="bold" textAnchor="end">QUADRO DE</text>
              <text x={miColBX(numInversores - 1) + miColW + 52} y={380} fontSize="9" fontWeight="bold" textAnchor="end">PROTEÇÃO CA</text>
              {/* Linha central do barramento até disjuntor geral */}
              <line x1={topCX} y1={358} x2={topCX} y2={465} stroke="#000" strokeWidth="1" />
              {/* DPS lateral */}
              <text x={topCX - 130} y={372} fontSize="7.5" fontWeight="bold">{dpsLabel}</text>
              <text x={topCX - 130} y={381} fontSize="7.5">275 Vca, 20-40 kA</text>
              <text x={topCX - 130} y={390} fontSize="7.5">Classe II</text>
              <line x1={topCX} y1={375} x2={topCX - 80} y2={375} stroke="#000" strokeWidth="0.8" />
              <line x1={topCX - 80} y1={375} x2={topCX - 80} y2={400} stroke="#000" strokeWidth="0.8" />
              <DPSSymbol x={topCX - 80} y={409} />
              <line x1={topCX - 80} y1={418} x2={topCX - 80} y2={428} stroke="#000" strokeWidth="0.8" />
              <Terra x={topCX - 80} y={428} />
              {/* Disjuntor Geral */}
              <Disjuntor x={topCX} y={408} />
              <text x={topCX + 15} y={406} fontSize="8.5">D2</text>
              <text x={topCX + 15} y={416} fontSize="7.5">{`${djGeralTipo} - ${djGeralCorr} A / ${djTensao} Vca`}</text>
              <text x={topCX + 15} y={425} fontSize="7" fontStyle="italic">GERAL</text>
              {/* Barramento horizontal entre inversores */}
              <line x1={miColCX(0)} y1={465} x2={miColCX(numInversores - 1)} y2={465} stroke="#000" strokeWidth="1" />
            </>)}

            {Array.from({ length: numInversores }, (_, i) => {
              const cCX = miColCX(i);
              const cBX = miColBX(i);
              const cBR = cBX + miColW;
              const dpsX = cCX - 50;
              const invDisj = physicalInvDisj[i] || { corrente: djCorr, tipo: d2Tipo };
              const invCabo = physicalInvCabo[i] || { secaoFase: caboCaFase, secaoNeutro: caboCaNeutro, secaoTerra: caboCaTerra };
              const invSpec = invSpecAt(i);
              const sf = invSpecFit[i];
              const modSpec = modSpecAt(i);
              // Corrente das strings: Isc dos módulos desta coluna (mesmo valor de antes com um modelo só).
              const colCorrStr = multiModelMod ? modSpec.isc : corrStr;
              return (
                <g key={`inv-col-${i}`}>
                  {/* ─── Independentes: QD CA individual por inversor ─── */}
                  {!isSaidaAgrupada && (<>
                    {/* Barramento → Quadro CA */}
                    <line x1={cCX} y1={255} x2={cCX} y2={358} stroke="#000" strokeWidth="1" />
                    {/* Cabos CA — barramento → Quadro CA */}
                    <line x1={cCX} y1={330} x2={cCX + 12} y2={330} stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
                    <text x={cCX + 15} y={323} fontSize="7.5" fontWeight="bold">Cabos CA - PVC 70°C - 1,0 kV</text>
                    <text x={cCX + 15} y={331} fontSize="7.5">{`${caboCaFCount} #${invCabo.secaoFase}mm² (F)`}</text>
                    <text x={cCX + 15} y={339} fontSize="7.5">{`1 #${invCabo.secaoNeutro}mm² ${caboCaMidLabel}`}</text>
                    <text x={cCX + 15} y={347} fontSize="7.5">{`1 #${invCabo.secaoTerra}mm² (T)`}</text>
                    {/* QUADRO DE PROTEÇÃO CA */}
                    <rect x={cCX - 120} y={358} width={240} height={122} fill="white" stroke="#000" strokeWidth="1.2" />
                    <text x={cCX + 115} y={371} fontSize="9" fontWeight="bold" textAnchor="end">QUADRO DE</text>
                    <text x={cCX + 115} y={381} fontSize="9" fontWeight="bold" textAnchor="end">PROTEÇÃO CA</text>
                    <text x={cCX - 115} y={396} fontSize="7.5" fontWeight="bold">{dpsLabel}</text>
                    <text x={cCX - 115} y={405} fontSize="7.5">275 Vca, 20-40 kA</text>
                    <text x={cCX - 115} y={414} fontSize="7.5">Classe II</text>
                    <line x1={cCX} y1={358} x2={cCX} y2={408} stroke="#000" strokeWidth="1" />
                    <line x1={cCX} y1={385} x2={dpsX} y2={385} stroke="#000" strokeWidth="0.8" />
                    <line x1={dpsX} y1={385} x2={dpsX} y2={420} stroke="#000" strokeWidth="0.8" />
                    <DPSSymbol x={dpsX} y={429} />
                    <line x1={dpsX} y1={438} x2={dpsX} y2={450} stroke="#000" strokeWidth="0.8" />
                    <Terra x={dpsX} y={450} />
                    <Disjuntor x={cCX} y={415} />
                    <text x={cCX + 15} y={413} fontSize="8.5">D{i + 2}</text>
                    <text x={cCX + 15} y={423} fontSize="7.5">{`${invDisj.tipo} - ${invDisj.corrente} A / ${djTensao} Vca`}</text>
                    <line x1={cCX} y1={422} x2={cCX} y2={480} stroke="#000" strokeWidth="1" />
                  </>)}

                  {/* ─── Agrupadas: disjuntor individual dentro do QD CA unificado ─── */}
                  {isSaidaAgrupada && (<>
                    <line x1={cCX} y1={465} x2={cCX} y2={483} stroke="#000" strokeWidth="1" />
                    <Disjuntor x={cCX} y={490} />
                    <text x={cCX + 22} y={488} fontSize="8.5">D{i + 3}</text>
                    <text x={cCX + 22} y={498} fontSize="7.5">{`${invDisj.tipo} - ${invDisj.corrente} A / ${djTensao} Vca`}</text>
                    <line x1={cCX} y1={498} x2={cCX} y2={543} stroke="#000" strokeWidth="1" />
                  </>)}

                  {/* Wire → INVERSOR */}
                  <line x1={cCX} y1={isSaidaAgrupada ? 543 : 480} x2={cCX} y2={554 + miInvShift} stroke="#000" strokeWidth="1" />

                  {/* Cabos CA — QD CA → Inversor */}
                  <line x1={cCX} y1={isSaidaAgrupada ? 568 : 502} x2={cCX + 12} y2={isSaidaAgrupada ? 568 : 502} stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
                  <text x={cCX + 15} y={isSaidaAgrupada ? 561 : 495} fontSize="7.5" fontWeight="bold">Cabos CA - PVC 70°C - 1,0 kV</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 576 : 503} fontSize="7.5">{`${caboCaFCount} #${invCabo.secaoFase}mm² (F)`}</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 584 : 511} fontSize="7.5">{`1 #${invCabo.secaoNeutro}mm² ${caboCaMidLabel}`}</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 592 : 519} fontSize="7.5">{`1 #${invCabo.secaoTerra}mm² (T)`}</text>

                  {/* INVERSOR */}
                  <text x={cBR + 15} y={551 + miInvShift} fontSize="10" fontWeight="bold" textAnchor="end">INVERSOR {i + 1}</text>
                  <rect x={cBX} y={554 + miInvShift} width={miColW} height={55} fill="white" stroke="#000" strokeWidth="1.2" />
                  <line x1={cBX} y1={554 + miInvShift} x2={cBR} y2={609 + miInvShift} stroke="#000" strokeWidth="0.9" />
                  <path d={`M${cBX + 4},${598 + miInvShift} Q${cBX + 8},${591 + miInvShift} ${cBX + 12},${598 + miInvShift} Q${cBX + 16},${605 + miInvShift} ${cBX + 20},${598 + miInvShift}`} stroke="#000" strokeWidth="0.9" fill="none" />
                  <line x1={cBR - 26} y1={560 + miInvShift} x2={cBR - 4} y2={560 + miInvShift} stroke="#000" strokeWidth="0.9" />
                  <line x1={cBR - 26} y1={564 + miInvShift} x2={cBR - 4} y2={564 + miInvShift} stroke="#000" strokeWidth="0.9" />

                  {/* Specs (left of inversor box) */}
                  <text x={sf.x} y={557 + miInvShift} fontSize={sf.fs}>Marca: {sf.fab[0]}</text>
                  {sf.fab.slice(1).map((t, j) => <text key={`fab-${j}`} x={sf.x} y={557 + SPEC_LH * (j + 1) + miInvShift} fontSize={sf.fs}>{t}</text>)}
                  <text x={sf.x} y={564 + sf.off[1] + miInvShift} fontSize={sf.fs}>Modelo: {sf.mod[0]}</text>
                  {sf.mod.slice(1).map((t, j) => <text key={`mod-${j}`} x={sf.x} y={564 + sf.off[1] + SPEC_LH * (j + 1) + miInvShift} fontSize={sf.fs}>{t}</text>)}
                  <text x={sf.x} y={571 + sf.off[2] + miInvShift} fontSize={sf.fs}>Potência: {invSpec.pot} kW</text>
                  <text x={sf.x} y={578 + sf.off[2] + miInvShift} fontSize={sf.fs}>Entrada - Tensão max: {invSpec.vccMax} Vcc</text>
                  <text x={sf.x} y={585 + sf.off[2] + miInvShift} fontSize={sf.fs}>  - Corrente max: {invSpec.iccMax} A</text>
                  <text x={sf.x} y={592 + sf.off[2] + miInvShift} fontSize={sf.fs}>Saída - Tensão: {tensaoNom} Vca</text>
                  <text x={sf.x} y={599 + sf.off[2] + miInvShift} fontSize={sf.fs}>  - Corrente: {invSpec.corrOut} A</text>
                  <text x={sf.x} y={606 + sf.off[2] + miInvShift} fontSize={sf.fs} fontStyle="italic">Ver datasheet para mais detalhes</text>
                  {invSpec.tag && <text x={sf.x} y={614 + sf.off[2] + miInvShift} fontSize={sf.fs} fontWeight="bold">{invSpec.tag}</text>}

                  {/* Protection relays — only last col when N>=3 */}
                  {(numInversores <= 2 || i === numInversores - 1) && (<>
                  <line x1={cBR} y1={581 + miInvShift} x2={cBR + 67} y2={581 + miInvShift} stroke="#000" strokeWidth="1" />
                  <line x1={cBR + 67} y1={534 + miInvShift} x2={cBR + 67} y2={651 + miInvShift} stroke="#000" strokeWidth="1" />
                  {([
                    { l: '25', s: '' }, { l: '27', s: '' },
                    { l: '59', s: '' }, { l: '81', s: 'U/O' },
                  ] as { l: string; s: string }[]).map(({ l, s }, ri) => (
                    <g key={`rel-${i}-${l}`}>
                      <line x1={cBR + 67} y1={544 + ri * 25 + miInvShift} x2={cBR + 90} y2={544 + ri * 25 + miInvShift} stroke="#000" strokeWidth="0.8" />
                      <rect x={cBR + 90} y={534 + ri * 25 + miInvShift} width={26} height={20} fill="white" stroke="#000" strokeWidth="0.8" />
                      <text x={cBR + 103} y={s ? 545 + ri * 25 + miInvShift : 548 + ri * 25 + miInvShift} fontSize="9" fontWeight="bold" textAnchor="middle">{l}</text>
                      {s && <text x={cBR + 103} y={552 + ri * 25 + miInvShift} fontSize="7.5" textAnchor="middle">{s}</text>}
                    </g>
                  ))}
                  <line x1={cBR + 67} y1={643 + miInvShift} x2={cBR + 90} y2={643 + miInvShift} stroke="#000" strokeWidth="0.8" />
                  <rect x={cBR + 90} y={635 + miInvShift} width={80} height={16} fill="white" stroke="#000" strokeWidth="0.8" />
                  <text x={cBR + 130} y={646 + miInvShift} fontSize="8" textAnchor="middle">ANTI-ILHAMENTO</text>
                  </>)}

                  {/* Wire INVERSOR → QUADRO CC */}
                  <line x1={cCX} y1={609 + miInvShift} x2={cCX} y2={708 + miQccShift} stroke="#000" strokeWidth="1" />

                  {/* Cabos CC — Inversor → Quadro CC */}
                  <line x1={cCX} y1={isSaidaAgrupada ? 719 : 644} x2={cCX + 12} y2={isSaidaAgrupada ? 719 : 644} stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
                  <text x={cCX + 15} y={isSaidaAgrupada ? 712 : 636} fontSize="7.5" fontWeight="bold">Cabos CC Fotovoltaico -</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 719 : 644} fontSize="7.5" fontWeight="bold">HEPR/XLPO 1,8 kV:</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 727 : 652} fontSize="7.5">Para cada string:</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 735 : 659} fontSize="7.5">{`1 #${caboCC}mm² (-)`}</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 743 : 666} fontSize="7.5">{`1 #${caboCC}mm² (+)`}</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 751 : 674} fontSize="7.5" fontWeight="bold">Cabo PE - HEPR/XLPO 1,8 kV:</text>
                  <text x={cCX + 15} y={isSaidaAgrupada ? 759 : 681} fontSize="7.5">1 #6,0mm² (T)</text>

                  {/* QUADRO DE PROTEÇÃO CC */}
                  <rect x={cCX - 120} y={708 + miQccShift} width={240} height={140} fill="white" stroke="#000" strokeWidth="1.2" />
                  <text x={cCX + 115} y={720 + miQccShift} fontSize="9" fontWeight="bold" textAnchor="end">QUADRO DE</text>
                  <text x={cCX + 115} y={730 + miQccShift} fontSize="9" fontWeight="bold" textAnchor="end">PROTEÇÃO CC</text>
                  {!hasStringbox && (
                    <>
                      <text x={cCX - 115} y={721 + miQccShift} fontSize="7.5">(ACOPLADO AO</text>
                      <text x={cCX - 115} y={730 + miQccShift} fontSize="7.5">INVERSOR FV)</text>
                    </>
                  )}
                  <text x={cCX - 115} y={758 + miQccShift} fontSize="7.5" fontWeight="bold">DPS CC</text>
                  <text x={cCX - 115} y={767 + miQccShift} fontSize="7.5">1040 Vcc, 18-40 kA</text>
                  <text x={cCX - 115} y={776 + miQccShift} fontSize="7.5">Classe II</text>
                  <line x1={cCX} y1={708 + miQccShift} x2={cCX} y2={745 + miQccShift} stroke="#000" strokeWidth="1" />
                  <line x1={cCX} y1={725 + miQccShift} x2={dpsX} y2={725 + miQccShift} stroke="#000" strokeWidth="0.8" />
                  <line x1={dpsX} y1={725 + miQccShift} x2={dpsX} y2={780 + miQccShift} stroke="#000" strokeWidth="0.8" />
                  <DPSSymbol x={dpsX} y={789 + miQccShift} />
                  <line x1={dpsX} y1={798 + miQccShift} x2={dpsX} y2={810 + miQccShift} stroke="#000" strokeWidth="0.8" />
                  <Terra x={dpsX} y={810 + miQccShift} />
                  <ChaveSeccionadora x={cCX} y={766 + miQccShift} />
                  <text x={cCX + 22} y={758 + miQccShift} fontSize="8.5">C{i + 1}</text>
                  <text x={cCX + 22} y={768 + miQccShift} fontSize="7.5">Chave Seccionadora</text>
                  <text x={cCX + 22} y={777 + miQccShift} fontSize="7.5">(4 polos)</text>
                  <text x={cCX + 22} y={786 + miQccShift} fontSize="7.5">1200 Vcc 32 A</text>

                  {/* Wire QCC → G */}
                  <line x1={cCX} y1={770 + miQccShift} x2={cCX} y2={848 + miQccShift} stroke="#000" strokeWidth="1" />

                  {/* Cabos CC — Quadro CC → G */}
                  <line x1={cCX} y1={872 + miQccShift} x2={cCX + 12} y2={872 + miQccShift} stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
                  <text x={cCX + 15} y={865 + miQccShift} fontSize="7.5" fontWeight="bold">Cabos CC Fotovoltaico -</text>
                  <text x={cCX + 15} y={873 + miQccShift} fontSize="7.5" fontWeight="bold">HEPR/XLPO 1,8 kV:</text>
                  <text x={cCX + 15} y={881 + miQccShift} fontSize="7.5">Para cada string:</text>
                  <text x={cCX + 15} y={888 + miQccShift} fontSize="7.5">{`1 #${caboCC}mm² (-)`}</text>
                  <text x={cCX + 15} y={895 + miQccShift} fontSize="7.5">{`1 #${caboCC}mm² (+)`}</text>
                  <text x={cCX + 15} y={903 + miQccShift} fontSize="7.5" fontWeight="bold">Cabo PE - HEPR/XLPO 1,8 kV:</text>
                  <text x={cCX + 15} y={910 + miQccShift} fontSize="7.5">1 #6,0mm² (T)</text>

                  {/* G — GERADOR */}
                  <line x1={cCX} y1={848 + miQccShift} x2={cCX} y2={935 + miQccShift} stroke="#000" strokeWidth="1" />
                  <circle cx={cCX} cy={971 + miQccShift} r={32} fill="white" stroke="#000" strokeWidth="1.5" />
                  <text x={cCX} y={978 + miQccShift} fontSize="20" fontWeight="bold" textAnchor="middle">G</text>
                  <line x1={cCX} y1={1003 + miQccShift} x2={cCX} y2={1017 + miQccShift} stroke="#000" strokeWidth="1.2" />
                  <Terra x={cCX} y={1017 + miQccShift} />

                  {/* Módulos — direita do G (todas as colunas) */}
                  {(
                    <>
                      <line x1={cCX + 32} y1={971 + miQccShift} x2={cCX + 52} y2={971 + miQccShift} stroke="#000" strokeWidth="0.6" strokeDasharray="3,2" />
                      <text x={cCX + 55} y={938 + miQccShift} fontSize="7.5" fontWeight="bold">{`Módulos Fotovoltaicos${modSpec.tag ? ' ' + modSpec.tag : ''}:`}</text>
                      <text x={cCX + 55} y={948 + miQccShift} fontSize="7.5">Marca: {modSpec.fab}</text>
                      <text x={cCX + 55} y={957 + miQccShift} fontSize="7.5">Modelo: {modSpec.mod}</text>
                      <text x={cCX + 55} y={966 + miQccShift} fontSize="7.5">Potência do módulo: {modSpec.pot} W</text>
                      <text x={cCX + 55} y={975 + miQccShift} fontSize="7.5">Tensão do módulo: {modSpec.vpmp} V</text>
                      <text x={cCX + 55} y={984 + miQccShift} fontSize="7.5">Corrente de saída do módulo: {modSpec.isc} A</text>
                      <text x={cCX + 55} y={993 + miQccShift} fontSize="7.5">Quantidade: {physicalInvModulos[i]?.qtdDescr ?? qtdDescr}</text>
                      <text x={cCX + 55} y={1002 + miQccShift} fontSize="7.5">Potência total: {physicalInvModulos[i]?.kwpStr ?? potKwp} kWp</text>
                      <text x={cCX + 55} y={1011 + miQccShift} fontSize="7.5">{physicalInvModulos[i]?.tensaoLabel ?? tensaoLabel}: {physicalInvModulos[i]?.tensaoStr ?? tensaoStr} V</text>
                      <text x={cCX + 55} y={1020 + miQccShift} fontSize="7.5">{physicalInvModulos[i]?.corrLabel ?? corrLabel}: {colCorrStr} A</text>
                    </>
                  )}
                </g>
              );
            })}
          </>)}
          </g>
          </g>

          {/* ═══════════════ LEGENDA (top right) ═══════════════ — fora do <g> que
              translada por YSHIFT (posição fixa, não depende de DPS/Ramal de
              Entrada), alinhada com a linha da Rede de Baixa Tensão (y=28), onde
              começa o diagrama, a pedido do usuário. */}
          <rect x={legendDrawX} y={legendY} width={legendW} height={LEGEND_H} fill="white" stroke="#000" strokeWidth="1" />
          <text x={legendDrawX + legendW / 2} y={legendY + 16} fontSize="10" fontWeight="bold" textAnchor="middle">LEGENDA:</text>
          {[
            'D1: Disjuntor de entrada ou geral da',
            '       unidade consumidora',
            'D2: Disjuntor de proteção do inversor',
            'D3: Disjuntor de proteção do inversor',
            'C1: Chave Seccionadora CC de',
            '       proteção do gerador',
            'D: Disjuntor de proteção da carga',
            'G: Gerador fotovoltaico',
            '25: Sincronismo',
            '27: Subtensão',
            '59: Sobretensão',
            '81 U/O: Sub/sobrefrequência',
            'NP: Número de polos do disjuntor',
            'YYY A: Corrente nominal',
          ].map((ln, i) => (
            <text key={i} x={legendDrawX + 8} y={legendY + 30 + i * 13} fontSize="8.5">{ln}</text>
          ))}
        </svg>
      </div>
      </div>

        {sheetTier === 'A4' ? (
        /* ═══ SELO — mesma estrutura padronizada do Diagrama de Blocos (A4
            retrato, selo full-width 175x35,7mm). ═══ */
        <div style={{ position: 'absolute', left: '25mm', top: '251.3mm', width: '175mm', height: '35.7mm', border: '0.6mm solid #161513', display: 'flex', flexDirection: 'row', boxSizing: 'border-box', color: '#161513' }}>

          {/* Coluna 1: Produto / Data / Escala / Tamanho / Folha / Revisão */}
          <div style={{ width: '36mm', borderRight: '0.5mm solid #161513', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
            <div style={{ height: '8mm', borderBottom: '0.5mm solid #161513', padding: '0 1mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <span style={{ fontSize: '2.3mm', fontWeight: 'bold', color: '#5a5a5a' }}>PRODUTO</span>
              <span style={{ fontSize: '3.6mm', fontWeight: 'bold', textAlign: 'center' }}>GFV {potKwp} kWp</span>
            </div>
            {([['DATA', dataDoc], ['ESCALA', 'S/ ESCALA'], ['TAMANHO', 'A4'], ['FOLHA', '1/1'], ['REVISÃO', 'R0']] as const).map(([label, value], i, arr) => (
              <div key={label} style={{ height: '5.54mm', borderBottom: i < arr.length - 1 ? '0.35mm solid #161513' : undefined, padding: '0 1mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <span style={{ fontSize: '2mm', fontWeight: 'bold', color: '#5a5a5a' }}>{label}</span>
                <span style={{ fontSize: '2.2mm', textAlign: 'center' }}>{value}</span>
              </div>
            ))}
          </div>

          {/* Coluna 2: Título + Proprietário e Obra + Responsável Técnico */}
          <div style={{ width: '100mm', borderRight: '0.5mm solid #161513', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
            <div style={{ height: '8mm', borderBottom: '0.5mm solid #161513', padding: '0 1.5mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <span style={{ fontSize: '2.3mm', fontWeight: 'bold', color: '#5a5a5a', textAlign: 'center' }}>TÍTULO</span>
              <span style={{ fontSize: '3.2mm', fontWeight: 'bold', textAlign: 'center' }}>DIAGRAMA UNIFILAR</span>
            </div>
            <div style={{ height: '14.7mm', borderBottom: '0.35mm solid #161513', padding: '0 1.5mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
              <span style={{ fontSize: '2.3mm', fontWeight: 'bold', color: '#5a5a5a', lineHeight: 1.15 }}>Proprietário e Obra:</span>
              <span style={{ fontSize: '2.4mm', lineHeight: 1.15 }}>Nome: {owner}</span>
              <span style={{ fontSize: '2.4mm', lineHeight: 1.15 }}>Endereço: {endereco}</span>
              <span style={{ fontSize: '2.4mm', lineHeight: 1.15 }}>Cidade: {uf ? `${cidade} - ${uf}` : cidade}</span>
              <span style={{ fontSize: '2.4mm', lineHeight: 1.15 }}>CEP: {cep}</span>
            </div>
            <div style={{ height: '13mm', padding: '0 1.5mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
              <span style={{ fontSize: '2.3mm', fontWeight: 'bold', color: '#5a5a5a', lineHeight: 1.15 }}>Responsável Técnico:</span>
              <span style={{ fontSize: '2.6mm', fontWeight: 'bold', lineHeight: 1.15 }}>{respNome}</span>
              <span style={{ fontSize: '2.2mm', lineHeight: 1.15 }}>TÉCNICO EM ELETROTÉCNICA</span>
              <span style={{ fontSize: '2.2mm', lineHeight: 1.15 }}>CFT: {respCft}</span>
            </div>
          </div>

          {/* Coluna 3: Logo da empresa */}
          <div style={{ width: '39mm', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1mm', boxSizing: 'border-box' }}>
            {pd.logo_empresa_url
              ? <img src={pd.logo_empresa_url} alt="Logo" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              : null}
          </div>

        </div>
        ) : (
        /* ═══ SELO — A2/A1 paisagem: mesma convenção do Padrão de Entrada em
            A3 paisagem (selo ocupando a metade direita da folha, mesma altura
            de 35,7mm, só com as colunas escaladas pra largura disponível). ═══ */
        <div style={{ position: 'absolute', left: `${SELO.x}mm`, top: `${SELO.y}mm`, width: `${SELO.w}mm`, height: '35.7mm', border: '0.6mm solid #161513', display: 'flex', flexDirection: 'row', boxSizing: 'border-box', color: '#161513' }}>

          {/* Coluna 1: Produto / Data / Escala / Tamanho / Folha / Revisão */}
          <div style={{ width: `${SELO.w * 36 / 175}mm`, borderRight: '0.5mm solid #161513', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
            <div style={{ height: '8mm', borderBottom: '0.5mm solid #161513', padding: '0 1mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <span style={{ fontSize: '2.3mm', fontWeight: 'bold', color: '#5a5a5a' }}>PRODUTO</span>
              <span style={{ fontSize: '3.6mm', fontWeight: 'bold', textAlign: 'center' }}>GFV {potKwp} kWp</span>
            </div>
            {([['DATA', dataDoc], ['ESCALA', 'S/ ESCALA'], ['TAMANHO', sheetTier], ['FOLHA', '1/1'], ['REVISÃO', 'R0']] as const).map(([label, value], i, arr) => (
              <div key={label} style={{ height: '5.54mm', borderBottom: i < arr.length - 1 ? '0.35mm solid #161513' : undefined, padding: '0 1mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <span style={{ fontSize: '2mm', fontWeight: 'bold', color: '#5a5a5a' }}>{label}</span>
                <span style={{ fontSize: '2.2mm', textAlign: 'center' }}>{value}</span>
              </div>
            ))}
          </div>

          {/* Coluna 2: Título + Proprietário e Obra + Responsável Técnico */}
          <div style={{ width: `${SELO.w * 100 / 175}mm`, borderRight: '0.5mm solid #161513', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
            <div style={{ height: '8mm', borderBottom: '0.5mm solid #161513', padding: '0 1.5mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <span style={{ fontSize: '2.3mm', fontWeight: 'bold', color: '#5a5a5a', textAlign: 'center' }}>TÍTULO</span>
              <span style={{ fontSize: '3.2mm', fontWeight: 'bold', textAlign: 'center' }}>DIAGRAMA UNIFILAR</span>
            </div>
            <div style={{ height: '14.7mm', borderBottom: '0.35mm solid #161513', padding: '0 1.5mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
              <span style={{ fontSize: '2.3mm', fontWeight: 'bold', color: '#5a5a5a', lineHeight: 1.15 }}>Proprietário e Obra:</span>
              <span style={{ fontSize: '2.4mm', lineHeight: 1.15 }}>Nome: {owner}</span>
              <span style={{ fontSize: '2.4mm', lineHeight: 1.15 }}>Endereço: {endereco}</span>
              <span style={{ fontSize: '2.4mm', lineHeight: 1.15 }}>Cidade: {uf ? `${cidade} - ${uf}` : cidade}</span>
              <span style={{ fontSize: '2.4mm', lineHeight: 1.15 }}>CEP: {cep}</span>
            </div>
            <div style={{ height: '13mm', padding: '0 1.5mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}>
              <span style={{ fontSize: '2.3mm', fontWeight: 'bold', color: '#5a5a5a', lineHeight: 1.15 }}>Responsável Técnico:</span>
              <span style={{ fontSize: '2.6mm', fontWeight: 'bold', lineHeight: 1.15 }}>{respNome}</span>
              <span style={{ fontSize: '2.2mm', lineHeight: 1.15 }}>TÉCNICO EM ELETROTÉCNICA</span>
              <span style={{ fontSize: '2.2mm', lineHeight: 1.15 }}>CFT: {respCft}</span>
            </div>
          </div>

          {/* Coluna 3: Logo da empresa */}
          <div style={{ width: `${SELO.w * 39 / 175}mm`, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1mm', boxSizing: 'border-box' }}>
            {pd.logo_empresa_url
              ? <img src={pd.logo_empresa_url} alt="Logo" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              : null}
          </div>

        </div>
        )}
      </div>
      </div>

      {/* PDF download button */}
      <div ref={bottomBarRef} className="mt-6 flex justify-center">
        <Button
          onClick={handleGeneratePdf}
          disabled={generating}
          size="lg"
          className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 text-base font-semibold shadow-lg"
        >
          {generating ? (
            <><Loader2 className="mr-2 h-5 w-5 animate-spin" />Gerando PDF...</>
          ) : (
            <><FileDown className="mr-2 h-5 w-5" />Gerar PDF Diagrama Unifilar</>
          )}
        </Button>
      </div>
    </>
  );
}
