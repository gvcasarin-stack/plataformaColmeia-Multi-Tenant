// @ts-nocheck — react-pdf SVG props (x, y, fontSize, fill, etc.) não são reconhecidos pelo TS language server mas funcionam corretamente em runtime e na build
import {
  Document,
  Page,
  Svg,
  G,
  Line,
  Polygon,
  Rect,
  Circle,
  Path,
  Text,
  Tspan,
  Image,
  View,
} from '@react-pdf/renderer';
import { getTotalKwp, getTotalModulosQtd, getAllModulos, getAllInversores, parseStringsModulos, getPhysicalInversores, getUnitModulos, getStatusTag, joinDistinct, type ModuloItem } from '@/lib/utils/equipmentParser';
import { textWidth } from '@/lib/utils/textWidth';

interface DiagramaUnifilarA4PDFProps {
  projectData?: Record<string, any>;
  placaAdvertencia?: { nome: string; imagem_url: string } | null;
}

// ── Placa de Advertência (CPFL) — texto normativo fixo (sem acentos, como o
// restante deste arquivo, por limitação de fontes do react-pdf) ────────────
const PLACA_ADVERTENCIA_CPFL_LINES = [
  'Alem da tampa da caixa do medidor, onde a placa deve ser',
  'obrigatoriamente fixada atraves de rebites, esta mesma placa',
  'devera tambem ser fixada atraves de parafusos ou cintas',
  'metalicas nos seguintes locais:',
  '1) No caso de ponto de entrega aerea, no postinho, ou',
  'parede, ou cabine com buchas de passagem, do lado da via',
  'publica, na conexao do ramal de ligacao (ou servico).',
  '2) No caso de conexao de unidade consumidora (UC) em',
  'edificio com multiplas unidades (edificio de uso coletivo ou',
  'com medicao agrupada), no ponto de entrega do edificio',
  '(poste) e na caixa de distribuicao (se houver).',
  '3) No caso de ponto de entrega subterranea, na parte mais',
  'alta do duto de entrada localizado no poste da CPFL.',
];

function fv(val: any, fb = '___'): string {
  if (val === undefined || val === null || val === '') return fb;
  return String(val);
}

const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// Normaliza a data (ja em DD/MM/AAAA, ou por extenso "DD de mes de AAAA", como
// data_documento e salvo) para DD/MM/AAAA — formato exigido no selo da prancha.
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

// ── Electrical symbols — returns arrays (no G wrapper, react-pdf v4 safe) ──

function PDFTerra({ x, y }: { x: number; y: number }) {
  return (
    <>
      <Line x1={x}      y1={y}      x2={x}      y2={y + 7}  stroke="#000" strokeWidth={1} />
      <Line x1={x - 11} y1={y + 7}  x2={x + 11} y2={y + 7}  stroke="#000" strokeWidth={1.3} />
      <Line x1={x - 7}  y1={y + 11} x2={x + 7}  y2={y + 11} stroke="#000" strokeWidth={1.3} />
      <Line x1={x - 3}  y1={y + 15} x2={x + 3}  y2={y + 15} stroke="#000" strokeWidth={1.3} />
    </>
  );
}

function PDFDisjuntor({ x, y }: { x: number; y: number }) {
  return (
    <>
      <Rect x={x - 11} y={y - 7} width={22} height={14} fill="white" stroke="#000" strokeWidth={1} />
      <Line x1={x - 7} y1={y - 4} x2={x + 7} y2={y + 4} stroke="#000" strokeWidth={0.8} />
    </>
  );
}

function PDFDPSSymbol({ x, y }: { x: number; y: number }) {
  return (
    <>
      <Rect x={x - 9} y={y - 9} width={18} height={18} fill="white" stroke="#000" strokeWidth={0.8} />
      <Polygon points={`${x},${y - 5} ${x - 5},${y + 4} ${x + 5},${y + 4}`} fill="#000" />
      <Line x1={x - 5} y1={y + 5} x2={x + 5} y2={y + 5} stroke="#000" strokeWidth={0.8} />
    </>
  );
}

function PDFChaveSeccionadora({ x, y }: { x: number; y: number }) {
  return (
    <>
      <Circle cx={x}      cy={y}      r={3.5} fill="white" stroke="#000" strokeWidth={0.9} />
      <Line   x1={x}      y1={y - 3.5} x2={x + 14} y2={y - 17} stroke="#000" strokeWidth={1} />
      <Circle cx={x + 14} cy={y - 17}  r={3.5} fill="white" stroke="#000" strokeWidth={0.9} />
    </>
  );
}

// ── PDF Component ───────────────────────────────────────────────────────────

export function DiagramaUnifilarA4PDF({ projectData, placaAdvertencia }: DiagramaUnifilarA4PDFProps) {
  const pd = projectData || {};
  const distribuidoraStr = String(pd.distribuidora || '').toLowerCase();
  const isCPFL = distribuidoraStr.includes('cpfl');
  const isEquatorial = distribuidoraStr.includes('equatorial');
  const isEnergisa = distribuidoraStr.includes('energisa');
  // Mesma logica da pre-visualizacao: "(ACOPLADO AO INVERSOR FV)" so aparece
  // quando NAO ha Quadro de Protecao CC (Stringbox) configurado no Setup do Projeto.
  const hasStringbox = fv(pd.setup_quadro_cc, 'nao') !== 'nao';
  // Placa interna (dentro do retangulo do Padrao de Entrada) tambem aparece
  // para Equatorial e Energisa, seguindo o mesmo padrao da CPFL — so a placa
  // externa (com o texto normativo) e exclusiva CPFL.
  const hasPlacaInterna = isCPFL || isEquatorial || isEnergisa;
  // Placa interna 30% maior para Equatorial/Energisa (CPFL mantém o tamanho original)
  const placaInternaSize = (isEquatorial || isEnergisa) ? 1.3 : 1;

  // Ampliacao/modelos diferentes: inversores_* e modulos_* guardam so o 1o item da
  // lista, entao com mais de um modelo os dados de cada coluna vem da lista. Com um
  // modelo so, tudo continua saindo dos campos de sempre.
  const physicalInvs = getPhysicalInversores(pd);
  const multiModelInv = getAllInversores(pd).length > 1;
  const multiModelMod = getAllModulos(pd).length > 1;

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

  // Quantity description: "12 (2x06 modulos)" or fallback
  let qtdDescr = modQtd > 0 ? `${modQtd} modulos` : '___';
  if (modQtd > 0 && totalStrings > 0 && stringsModulos.length > 0) {
    const allSameQ = stringsModulos.every(m => m === stringsModulos[0]);
    qtdDescr = allSameQ
      ? `${modQtd} (${totalStrings}x${String(stringsModulos[0]).padStart(2, '0')} modulos)`
      : `${modQtd} (${stringsModulos.map((m, i) => `S${i + 1}: ${m}`).join(' / ')} modulos)`;
  }

  const vpmp = parseFloat(fv(pd.modulos_vpmp, '0')) || 0;
  // Corrente das strings usa Isc (curto-circuito, pior caso) — nao Ipmp, que e
  // a linha separada "Corrente de saida do modulo" logo acima no diagrama.
  const corrStr = fv(pd.modulos_isc);

  // Tensao label and value per string (sem acentos para PDF)
  let tensaoLabel = 'Tensao de operacao das strings';
  let tensaoStr = vpmp > 0 && modQtd > 0 ? fn(vpmp * modQtd) : fv(pd.inversores_tensao);
  if (totalStrings > 0 && stringsModulos.length > 0 && vpmp > 0) {
    tensaoLabel = `Tensao de operacao das Strings ${strLabelStr}`;
    const tensoes = stringsModulos.map(m => vpmp * m);
    const allSameT = tensoes.every(t => Math.abs(t - tensoes[0]) < 0.01);
    tensaoStr = allSameT ? fn(tensoes[0]) : tensoes.map((t, i) => `S${i + 1}: ${fn(t)}`).join(' / ');
  }

  // Corrente label (sem acentos para PDF)
  const corrLabel = totalStrings > 0 && strLabelStr
    ? `Corrente de saida das Strings ${strLabelStr}`
    : 'Corrente de saida das strings';

  const tensaoNom  = fv(pd.tensao_atendimento, '220');
  // Tensao de linha para calcular a corrente das cargas: valores compostos
  // ("127/220"/"220/380", Bifasico/Trifasico) usam o segundo numero (tensao de
  // linha); valor simples (Monofasico) usa direto.
  const tensaoNomParts = tensaoNom.split('/');
  const tensaoNomN = parseFloat(tensaoNomParts[tensaoNomParts.length - 1].replace(',', '.')) || 220;
  const cargaKw    = fv(pd.carga_declarada_kw);
  // Carga trifasica equilibrada: I = P / (√3 × V_linha). Monofasico/Bifasico: I = P / V.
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
  // Secoes por condutor do cabo CA do inversor (Fase/Neutro/Terra). Cada uma
  // cai para o campo unico legado cabo_ca_secao_mm2 (projeto) quando o
  // projeto ainda nao tem os 3 campos novos preenchidos — mantem compativel
  // com projetos antigos.
  const caboCaFase   = fv(pd.cabo_ca_secao_fase_mm2 || pd.cabo_ca_secao_mm2, '10,0');
  const caboCaNeutro = fv(pd.cabo_ca_secao_neutro_mm2 || pd.cabo_ca_secao_mm2, '10,0');
  const caboCaTerra  = fv(pd.cabo_ca_secao_terra_mm2 || pd.cabo_ca_secao_mm2, '10,0');
  // Secao do Ramal de Ligacao (nao confundir com secao_fase_mm2/secao_neutro_mm2,
  // que sao do Ramal de Entrada — usados no Memorial Descritivo, campo diferente).
  const secaoFase   = fv(pd.secao_fase_rl_mm2, '10,0');
  const secaoNeutro = fv(pd.secao_neutro_rl_mm2, '10,0');
  // Secao do Ramal de Entrada (mesmos campos usados no Memorial Descritivo, item 6.5).
  const secaoFaseEntrada   = fv(pd.secao_fase_mm2, '10,0');
  const secaoNeutroEntrada = fv(pd.secao_neutro_mm2, '10,0');

  const djPolos    = parseInt(fv(pd.disjuntor_polos, '1')) || 1;
  const djCorr     = fv(pd.disjuntor_corrente_a, '40');
  const djTensao   = fv(pd.disjuntor_tensao_v, '415');

  const tipoConexao = fv(pd.tipo_conexao, '');
  const isTri      = /trif/i.test(tipoConexao);
  const isBi       = /bif/i.test(tipoConexao);
  const djTipo     = isTri ? 'Tripolar' : isBi ? 'Bipolar' : 'Monopolar';
  const ramalTipo  = isTri ? 'Quadripolar' : isBi ? 'Multiplexado' : 'Concentrico';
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

  // Dados de modulos POR UNIDADE FISICA de inversor (strings_modulos de cada
  // unidade, mesmo padrao usado no Diagrama de Blocos via units_config) —
  // corrige bug em que Quantidade/Potencia total/Tensao de strings da caixa
  // "Modulos Fotovoltaicos" de CADA inversor mostravam sempre o TOTAL do
  // projeto inteiro (ex: 28 modulos embaixo dos 2 inversores, em vez de 14 em
  // cada), em vez da parcela realmente configurada naquela unidade. Quando a
  // unidade nao tem strings_modulos configurado (projetos antigos), cai no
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
            ? `${unitModQty} (${unitQtys.length}x${String(unitQtys[0]).padStart(2, '0')} modulos)`
            : `${unitModQty} (${unitQtys.map((q, idx) => `S${idx + 1}: ${q}`).join(' / ')} modulos)`)
          : '___';

        const unitKwp = strings.reduce((acc, st) => {
          const mod = modulosListFull[st.modulo_idx ?? (cfg!.modulo_idx ?? 0)];
          const wp = mod ? (parseFloat(String(mod.potencia_wp || '0').replace(',', '.')) || 0) : 0;
          return acc + (wp * st.quantidade) / 1000;
        }, 0);

        // Com modelos diferentes, cada string usa a Vmp do proprio modulo.
        const stringVpmp = (st: { modulo_idx: number }) => {
          if (!multiModelMod) return vpmp;
          const mod = modulosListFull[st.modulo_idx ?? (cfg!.modulo_idx ?? 0)];
          return (mod && parseFloat(String(mod.vpmp || '0').replace(',', '.'))) || vpmp;
        };
        const hasVpmp = strings.every(st => stringVpmp(st) > 0);
        let tensaoLabel = 'Tensao de operacao das strings';
        let tensaoStr = hasVpmp && unitModQty > 0 ? fn(stringVpmp(strings[0]) * unitQtys[0]) : fv(pd.inversores_tensao);
        if (hasVpmp) {
          tensaoLabel = `Tensao de operacao das Strings ${unitStrLabel}`;
          const tensoes = strings.map(st => stringVpmp(st) * st.quantidade);
          const allSameT = tensoes.every(t => Math.abs(t - tensoes[0]) < 0.01);
          tensaoStr = allSameT ? fn(tensoes[0]) : tensoes.map((t, idx) => `S${idx + 1}: ${fn(t)}`).join(' / ');
        }

        const corrLabel = unitStrLabel
          ? `Corrente de saida das Strings ${unitStrLabel}`
          : 'Corrente de saida das strings';

        result.push({ qtdDescr, kwpStr: fn(unitKwp), tensaoLabel, tensaoStr, corrLabel });
      }
    }
    return result;
  })();

  // Dados exibidos por coluna (inversor i). Um modelo so: valores de sempre.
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
  // Modulos da coluna i: os das strings daquele inversor; sem strings configuradas,
  // todos os modelos cadastrados (melhor do que mostrar so o primeiro).
  const modSpecAt = (i: number) => {
    if (!multiModelMod) return legacyModSpec;
    const p = physicalInvs[i];
    const mods = p ? getUnitModulos(p.inv, p.unit, modulosListFull) : [];
    return modSpecFrom(mods.length > 0 ? mods : modulosListFull);
  };
  // Inversor unico com modulos diferentes: quantidade/tensao vem das strings da
  // unidade (os campos modulos_* globais so tem as strings do 1o modelo).
  const singleUnitModulos = multiModelMod && physicalInvs.length === 1 ? physicalInvModulos[0] : null;
  const singleModSpec = !multiModelMod ? legacyModSpec
    : physicalInvs.length === 1 ? modSpecAt(0) : modSpecFrom(modulosListFull);
  const singleModCorr = multiModelMod ? singleModSpec.isc : corrStr;
  // Coluna unica com modelos diferentes (so ocorre com microinversores): todos juntos.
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

  const owner      = fv(pd.nomeClienteFinal,    'NOME DO PROPRIETARIO');
  const endereco   = (fv(pd.endereco_local, 'ENDERECO DA OBRA') + (pd.endereco_local && pd.numero_endereco_cliente ? `, ${pd.numero_endereco_cliente}` : '')).toUpperCase();
  const cidade     = fv(pd.client_city,          'Cidade').toUpperCase();
  const uf         = fv(pd.client_state,         '');
  const cep        = fv(pd.cliente_cep,          '00.000-000');
  const respNome   = fv(pd.responsavel_nome,     'RESPONSAVEL TECNICO');
  const respCft    = fv(pd.responsavel_registro, '00000000000');
  const dataDoc    = formatDataBR(fv(pd.data_documento, new Date().toLocaleDateString('pt-BR')));

  const CX = 340;
  const BX = 220;
  const BW = 240;
  const BR = BX + BW;

  const isMicroinversor = pd.setup_tipo_inversor === 'microinversor';
  const setupNumInversores = (pd.setup_mais_de_um_inversor === 'sim' && !isMicroinversor)
    ? (parseInt(String(pd.setup_total_inversores || '2')) || 2) : 1;
  // Com modelos diferentes cadastrados, cada inversor fisico ganha sua coluna mesmo
  // que o Setup diga um so (senao o existente ou o novo some do diagrama).
  const numInversores = multiModelInv && !isMicroinversor
    ? Math.max(setupNumInversores, physicalInvs.length) : setupNumInversores;
  const isMultiInv = numInversores > 1;
  // Com 2+ inversores o Quadro de Distribuição avança um pouco à direita (e leva
  // junto o aterramento e o título), senão o aterramento cobre o texto "Cabos CA"
  // da última coluna.
  const qdDistExtraDir = isMultiInv ? 25 : 0;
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

  const topCX = isMultiInv ? 450 : CX;

  // DPS no Padrao de Entrada (Setup do Projeto) — quantidade vem do Tipo de Conexao
  // do Padrao de Entrada (mesma fonte que ja define o Ramal de Ligacao/D1), Classe
  // vem da opcao escolhida no Setup (Tipo I/Tipo II).
  const dpsEntradaSetup = fv(pd.setup_dps_padrao_entrada);
  const hasDpsEntrada = dpsEntradaSetup === 'tipo1' || dpsEntradaSetup === 'tipo2';
  const dpsEntradaQtd = isTri ? 3 : isBi ? 2 : 1;
  const dpsEntradaClasse = dpsEntradaSetup === 'tipo1' ? 'Classe I' : 'Classe II';

  // O retangulo do Padrao de Entrada so cresce quando ha DPS a desenhar — do
  // contrario mantem exatamente o tamanho/posicao de sempre.
  const topBX = hasDpsEntrada ? topCX - 163 : topCX - 143;
  // Borda direita "original" do retangulo — usada so para ancorar a LEGENDA
  // (legendX abaixo), que nao pode se mover quando o retangulo e alargado.
  const topBREntradaOriginal = hasDpsEntrada ? topCX + 183 : topCX + 128;
  // Alargado para a direita (ACESSADA/ACESSANTE passam a ficar no canto
  // superior direito do retangulo, precisam desse espaco extra).
  const PADRAO_ENTRADA_RIGHT_EXTRA = 50;
  const topBR = topBREntradaOriginal + PADRAO_ENTRADA_RIGHT_EXTRA;
  const padraoEntradaBH = hasDpsEntrada ? 215 : 165;
  // Texto do Ramal de Ligacao — mais a esquerda nos dois casos (com e sem DPS)
  const ramalLigX = topCX - 125;
  const padraoEntradaBottom = 42 + padraoEntradaBH;
  // Legenda do Ramal de Entrada (Energisa) — inserida no vao entre o Padrao de
  // Entrada e o Quadro de Distribuicao, que hoje fica vazio. Usa o mesmo padrao
  // visual da legenda do Ramal de Ligacao (acima), com os campos do Ramal de
  // Entrada. Precisa de espaco vertical extra, somado ao YSHIFT abaixo.
  const hasRamalEntradaLegend = isEnergisa;
  // Reduzido de 58 para 50 (8 pontos mais proximo) a pedido do usuario — espaco
  // extra reservado so quando ha a legenda do Ramal de Entrada (Energisa); ainda
  // sobra folga suficiente entre o fim do texto dessa legenda e o Quadro de
  // Distribuicao (nao sobrepoe nada).
  const RAMAL_ENTRADA_GAP = 50;
  const ramalEntradaTapY = padraoEntradaBottom + 43;
  // Tudo que fica abaixo do Padrao de Entrada (Quadro de Distribuicao em diante)
  // desce a mesma quantidade que o retangulo cresceu — com YSHIFT=0 (sem DPS e
  // sem legenda do Ramal de Entrada) o translate nao faz nada e o resto do
  // diagrama fica igual ao de sempre.
  // -9.2 = reducao total de ~33% na distancia entre o retangulo do Padrao de
  // Entrada e o Quadro de Distribuicao (vao de 28 unidades no caso comum, sem
  // Ramal de Entrada: -4.2 do primeiro pedido do usuario + -5 do segundo pedido)
  // — desloca o Quadro de Distribuicao (e tudo que vem depois, dentro do <G>
  // abaixo) a mesma quantidade mais pra cima. O Padrao de Entrada, a legenda do
  // Ramal de Entrada e a LEGENDA (glossario, fora deste <G> — ver mais abaixo,
  // agora com posicao fixa alinhada a Rede de Baixa Tensao) nao se alteram.
  const YSHIFT = (padraoEntradaBH - 150) + (hasRamalEntradaLegend ? RAMAL_ENTRADA_GAP : 0) - 9.2;
  // Altura "base" do viewBox, antes do YSHIFT — ajustada para acompanhar de perto
  // o conteudo realmente desenhado (o ultimo elemento, nas colunas do inversor,
  // termina em y=1020, ou 1095 com saidas agrupadas), em vez do valor fixo antigo
  // 1295 (dimensionado para o selo que ficava dentro do SVG — ja removido nesta
  // versao A4, que usa selo padronizado fora do Svg). Isso aumenta a escala final
  // do desenho em pelo menos ~30% (testado para 1 inversor) sem cortar nada.
  const vbHBottomMax = (isMultiInv && fv(pd.setup_configuracao_saidas) === 'agrupadas') ? 1095 : 1020;
  const VB_H = vbHBottomMax + 50 + YSHIFT;
  // Com DPS, D1 sobe (fica na altura onde antes ficava a derivacao do DPS, um
  // pouco abaixo dela) — sem DPS, fica exatamente onde sempre esteve (y=145).
  const d1Y = hasDpsEntrada ? 138 : 145;
  // Derivacao do DPS agora sai do trecho ABAIXO do D1 (nao mais acima).
  const dpsTapY = d1Y + 7 + 8;
  // So a linha horizontal que sai da linha central desce 15% (do trecho vertical
  // ate o simbolo do DPS) — o simbolo, texto e Terra do DPS continuam no lugar.
  const dpsTapLineY = dpsTapY + 5;
  const cargasX = isMultiInv ? Math.max(Math.round(miColBX(0)) - 55, numInversores === 2 ? 100 : -Infinity) : 195;
  // Legenda deslocada para a esquerda (mais proxima do Padrao de Entrada) para
  // aproveitar melhor a largura da folha A4 — ainda sem sobrepor nada do topo do
  // diagrama (que termina em topBR); a legenda e o conteudo mais abaixo (colunas
  // do inversor) nao compartilham a mesma faixa vertical, entao nao colidem.
  // Gap maior (115, era 55) e caixa mais estreita (178, era 238): sem DPS no
  // Padrao de Entrada, topBR encolhe mas o Quadro de Distribuicao (largura fixa,
  // nao depende de DPS) continua terminando no mesmo lugar — com o gap antigo a
  // legenda ficava proxima demais e era sobrescrita pela barra do Quadro de
  // Distribuicao. A borda direita da legenda (legendX + largura) foi mantida
  // igual (115+178 = 55+238), entao nada mais no desenho precisa mudar.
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
  const isSaidaAgrupada = isMultiInv && fv(pd.setup_configuracao_saidas) === 'agrupadas';
  const miInvShift = isSaidaAgrupada ? 75 : 0;
  const miQccShift = isSaidaAgrupada ? 75 : 0;
  // Com 1 so inversor o circuito (Padrao de Entrada -> Gerador) fica bem mais estreito
  // que a folha, deixando um vao grande antes da legenda. Desloca esse bloco pra
  // direita, aproximando-o da legenda (que nao se move) — reduzido de 50 para 30 a
  // pedido do usuario, para abrir mais espaco entre o circuito e a legenda (que
  // tambem se deslocou para a direita). Nao afeta multi-inversor (que ja usa a
  // largura toda).
  const hShift = !isMultiInv ? 30 : 0;
  const hShiftTransform = hShift ? `translate(${hShift}, 0)` : undefined;

  // ── Folha em escala real (1mm = 72/25.4pt) — moldura NBR 10068 + selo
  // padronizado. 1-2 inversores continuam em A4 retrato (nao muda nada do que
  // ja estava); a pedido do usuario, 3 inversores passam a usar A2 paisagem e
  // 4+ inversores A1 paisagem — mais espaco pra cada coluna de inversor
  // extra, com a mesma moldura/selo (selo ocupando a metade direita da folha
  // nessas duas, convencao NBR ja usada no Padrao de Entrada em A3 paisagem).
  const PT_PER_MM = 72 / 25.4;
  const mm = (v: number) => v * PT_PER_MM;
  // 2 inversores volta para A3 (A2 ficava grande demais só para 2) — a pedido
  // do usuario: 1->A4, 2->A3, 3->A2, 4+->A1.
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
    tw('Potencia: ', true) + tw(`${singleInvSpec.pot} kW`),
    tw('Entrada - Tensao max: ', true) + tw(`${singleInvSpec.vccMax} Vcc`),
    tw('  ') + tw('- Corrente max: ', true) + tw(`${singleInvSpec.iccMax} A`),
    tw('Saida - Tensao: ', true) + tw(`${tensaoNom} Vca`),
    tw('  ') + tw('- Corrente: ', true) + tw(`${singleInvSpec.corrOut} A`),
    singleInvSpec.tag ? tw(String(singleInvSpec.tag), true) : 0,
  ], tw('Ver datasheet para mais detalhes', true), 150, 280, 0);
  const invSpecFit = isMultiInv ? Array.from({ length: numInversores }, (_, i) => {
    const s = invSpecAt(i);
    const prevBR = i > 0 ? miColBX(i - 1) + miColW : 0;
    const minX = i === 0 ? miColBX(0) - 118 - 120 : prevBR + (numInversores <= 2 ? 178 : 45);
    return specFit(s.fab, s.mod, tw('Marca: '), tw('Modelo: '), [
      tw(`Potencia: ${s.pot} kW`),
      tw(`Ent - V max: ${s.vccMax} Vcc`),
      tw(`  - I max: ${s.iccMax} A`),
      tw(`Saida - V: ${tensaoNom} Vca`),
      tw(`  - I: ${s.corrOut} A`),
      s.tag ? tw(String(s.tag), true) : 0,
    ], tw('Ver datasheet'), miColBX(i) - 118, miColBX(i), minX);
  }) : [];

  // Área visível acompanha o conteúdo: com colunas largas (3+ inversores) o desenho
  // começa antes de x=0 (dados do inversor 1, 118 à esquerda da caixa). 1-2: 0.
  const VB_MINX = isMultiInv ? Math.min(0, miColBX(0) - 133, Math.floor(invSpecFit[0].x) - 15) : 0;
  // VB_W acompanha de perto o conteudo realmente desenhado: a legenda (legendX+238)
  // ou, se for maior, a caixa ANTI-ILHAMENTO da ultima coluna no multi-inversor —
  // em vez do valor fixo antigo, bem mais largo que o desenho real.
  const rightAI = isMultiInv ? (miColBX(numInversores - 1) + miColW + 170) : 0;
  const VB_W = Math.max(legendX + 238, rightAI) + 15 - VB_MINX;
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
    return Math.min((F.w - 2) / VB_W, (S.y - F.y - 2) / VB_H);
  };
  const SHEET_ORDER: SheetTier[] = ['A4', 'A3', 'A2', 'A1', 'A0'];
  // 3+ inversores: se o desenho ficaria menor que o de 2 inversores em A3 (onde a
  // altura é o limite), a folha sobe até caber nesse tamanho (no máximo A0).
  const sheetTier: SheetTier = (() => {
    let t: SheetTier = numInversores >= 4 ? 'A1' : (numInversores >= 3 ? 'A2' : (numInversores >= 2 ? 'A3' : 'A4'));
    if (numInversores < 3) return t;
    const refScale = (seloOf('A3', frameOf('A3')).y - frameOf('A3').y - 2) / VB_H;
    while (drawScaleOf(t) < refScale && t !== 'A0') t = SHEET_ORDER[SHEET_ORDER.indexOf(t) + 1];
    return t;
  })();
  const PAGE_W_MM = SHEET_MM[sheetTier][0];
  const PAGE_H_MM = SHEET_MM[sheetTier][1];
  const FRAME = frameOf(sheetTier);
  const SELO = seloOf(sheetTier, FRAME);
  const SC = '#161513';

  // -34.2 = -25 (original) - 9.2 (mesmo ajuste do YSHIFT acima). A LEGENDA
  // (glossario) agora tem posicao fixa, fora do <G> que translada por YSHIFT,
  // entao essa folga extra ficou sem uso critico — mantida mesmo assim, sem
  // nenhum efeito colateral (nao influencia a escala) e so da mais respiro no
  // topo do quadro.
  const VB_MINY = -34.2;

  const CONTENT_PAD_MM = 1;
  const CONTENT_W_MM = FRAME.w - CONTENT_PAD_MM * 2;
  const CONTENT_H_MM = (SELO.y - FRAME.y) - CONTENT_PAD_MM * 2;
  const SVG_SCALE = Math.min(mm(CONTENT_W_MM) / VB_W, mm(CONTENT_H_MM) / VB_H);
  const SVG_W = VB_W * SVG_SCALE;
  const SVG_H = VB_H * SVG_SCALE;
  const CONTENT_LEFT = mm(FRAME.x + CONTENT_PAD_MM) + (mm(CONTENT_W_MM) - SVG_W) / 2;
  // "Jogar todo o desenho 5 unidades pra cima", a pedido do usuario — desloca a
  // posicao do Svg inteiro (e das imagens sobrepostas, que usam CONTENT_TOP) um
  // pouco mais pra cima dentro da area de conteudo, sem tocar no viewBox (zero
  // risco de corte). Limitado pela folga vertical realmente disponivel (quando o
  // desenho ja usa quase toda a altura do quadro, o deslocamento aplicado fica
  // menor que 5 unidades, nunca ultrapassando o limite superior do quadro).
  const TOP_SHIFT_PT = Math.max(0, Math.min(5 * SVG_SCALE, (mm(CONTENT_H_MM) - SVG_H) / 2));
  const CONTENT_TOP = mm(FRAME.y + CONTENT_PAD_MM) + (mm(CONTENT_H_MM) - SVG_H) / 2 - TOP_SHIFT_PT;

  const placaImgLeft = CONTENT_LEFT + (14 - VB_MINX) * SVG_SCALE;
  const placaImgTop = CONTENT_TOP + (44 - VB_MINY) * SVG_SCALE;
  const placaImgW = 42 * SVG_SCALE;
  const placaImgH = 45 * SVG_SCALE;
  const placaImg2W = placaImgW * placaInternaSize;
  const placaImg2H = placaImgH * placaInternaSize;

  // Segunda ocorrência da placa — dentro do Padrão de Entrada. Sem DPS, ao lado
  // esquerdo do D1 (posição de sempre); com DPS, ao lado direito (acima do
  // MEDIDOR), mais para baixo (a caixa cresceu e sobrou espaço) e levemente à
  // esquerda, já que o lado esquerdo passa a ser do DPS.
  // Energisa: placa de advertencia um pouco mais para baixo e levemente para a
  // esquerda (ajuste fino de posicao).
  const placa2XEnergisaShift = isEnergisa ? -20 : 0;
  // Sem DPS, a placa ficava muito na beirada esquerda do retângulo do Padrão
  // de Entrada — ajuste fino sutil para a direita e para cima.
  const placa2X = (hasDpsEntrada ? topCX + 112 : topCX - 86) + placa2XEnergisaShift;
  const placa2YEnergisaShift = isEnergisa ? 10 : 0;
  const placa2Y = (hasDpsEntrada ? 146 : 124) + placa2YEnergisaShift;
  // Na pré-visualização esta 2ª placa fica dentro do <g transform={hShiftTransform}>
  // (desloca hShift pts com 1 só inversor) — como aqui ela é desenhada fora do Svg
  // (imagem sobreposta em posição absoluta), precisa somar esse mesmo deslocamento
  // manualmente, senão a posição diverge da pré-visualização quando há 1 inversor.
  const placaImg2Left = CONTENT_LEFT + (placa2X + hShift - VB_MINX) * SVG_SCALE;
  const placaImg2Top = CONTENT_TOP + (placa2Y - VB_MINY) * SVG_SCALE;

  return (
    <Document>
      <Page size={sheetTier} orientation={sheetTier === 'A4' ? undefined : 'landscape'} style={{ backgroundColor: '#FFFFFF' }}>
        <View style={{ position: 'relative', width: '100%', height: '100%' }}>
          {sheetTier === 'A4' ? (
          <>
          {/* borda de corte */}
          <View style={{ position: 'absolute', left: mm(0.5), top: mm(0.5), width: mm(209), height: mm(296), borderWidth: 0.75, borderColor: SC }} />
          {/* quadro NBR 10068 (margem esq. 25mm p/ encadernação) */}
          <View style={{ position: 'absolute', left: mm(FRAME.x), top: mm(FRAME.y), width: mm(FRAME.w), height: mm(FRAME.h), borderWidth: 0.75, borderColor: SC }} />
          {/* marcas de centragem */}
          <View style={{ position: 'absolute', left: mm(112.15), top: mm(0.5), width: 0.75, height: mm(9.5), backgroundColor: SC }} />
          <View style={{ position: 'absolute', left: mm(112.15), top: mm(287), width: 0.75, height: mm(9.5), backgroundColor: SC }} />
          <View style={{ position: 'absolute', left: mm(0.5), top: mm(148.15), width: mm(24.5), height: 0.75, backgroundColor: SC }} />
          <View style={{ position: 'absolute', left: mm(200), top: mm(148.15), width: mm(9.5), height: 0.75, backgroundColor: SC }} />
          </>
          ) : (
          <>
          {/* borda de corte — A2/A1 paisagem */}
          <View style={{ position: 'absolute', left: mm(0.5), top: mm(0.5), width: mm(PAGE_W_MM - 1), height: mm(PAGE_H_MM - 1), borderWidth: 0.75, borderColor: SC }} />
          {/* quadro NBR 10068 (margem esq. 25mm p/ encadernação) */}
          <View style={{ position: 'absolute', left: mm(FRAME.x), top: mm(FRAME.y), width: mm(FRAME.w), height: mm(FRAME.h), borderWidth: 0.75, borderColor: SC }} />
          {/* marcas de centragem — no ponto medio real do quadro */}
          <View style={{ position: 'absolute', left: mm(FRAME.x + FRAME.w / 2), top: mm(0.5), width: 0.75, height: mm(9.5), backgroundColor: SC }} />
          <View style={{ position: 'absolute', left: mm(FRAME.x + FRAME.w / 2), top: mm(FRAME.y + FRAME.h), width: 0.75, height: mm(9.5), backgroundColor: SC }} />
          <View style={{ position: 'absolute', left: mm(0.5), top: mm(FRAME.y + FRAME.h / 2), width: mm(FRAME.x - 0.5), height: 0.75, backgroundColor: SC }} />
          <View style={{ position: 'absolute', left: mm(FRAME.x + FRAME.w), top: mm(FRAME.y + FRAME.h / 2), width: mm(PAGE_W_MM - 0.5 - (FRAME.x + FRAME.w)), height: 0.75, backgroundColor: SC }} />
          </>
          )}

        <Svg style={{ position: 'absolute', left: CONTENT_LEFT, top: CONTENT_TOP }} width={SVG_W} height={SVG_H} viewBox={`${VB_MINX} ${VB_MINY} ${VB_W} ${VB_H}`}>

          {/* Com 1 inversor, todo o circuito (menos o texto da placa CPFL do canto,
              que fica sempre fixo no canto esquerdo da folha) desloca hShift pts pra
              direita — com hShift=0 (multi-inversor) o transform nao faz nada. */}
          <G transform={hShiftTransform}>
          {/* ═══ REDE DE BAIXA TENSÃO ═══ — com 2+ inversores, o fim da linha
              (antes fixo em 756) podia passar do inicio da legenda (legendX),
              encostando nela; agora para sempre antes, com uma folga de 15. */}
          <Line
            x1={isMultiInv ? 144 : 90} y1={8}
            x2={isMultiInv ? Math.min(756, legendX - 15) : 490} y2={8}
            stroke="#000" strokeWidth={1.8}
          />
          <Text x={topCX} y={1} fontSize={10} fontFamily="Helvetica-Bold" textAnchor="middle" fill="#000">REDE DE BAIXA TENSAO</Text>

          {/* Linha vertical continua da Rede ate o retangulo do Padrao de Entrada —
              sem interrupcao visual (antes parava em y=24, deixando um vao ate a
              caixa comecar em y=42). A seta (triangulo) continua marcando o ponto
              de entrega, so a linha embaixo dela que agora emenda com a caixa. */}
          <Line x1={topCX} y1={8} x2={topCX} y2={42} stroke="#000" strokeWidth={1} />
          <Polygon points={`${topCX - 5},8 ${topCX + 5},8 ${topCX},20`} fill="#000" />
          <Text x={topCX + 8} y={24} fontSize={8.5} fill="#000">PONTO DE ENTREGA</Text>

          {/* ═══ PADRÃO DE ENTRADA ═══ */}
          <Rect x={topBX} y={42} width={topBR - topBX} height={padraoEntradaBH} fill="white" stroke="#000" strokeWidth={1.2} />
          <Text x={topCX + 66} y={57} fontSize={9.5} fontFamily="Helvetica-Bold" textAnchor="middle" fill="#000">PADRAO DE ENTRADA</Text>
          <Text x={topCX + 66} y={67} fontSize={8} textAnchor="middle" fill="#000">(caixa de medicao)</Text>
          {/* ACESSADA/ACESSANTE — em cima do retangulo (acima da borda superior,
              nao dentro da caixa), coladas na borda direita */}
          <Text x={topBR - 6} y={39} fontSize={7} textAnchor="end" fill="#000">ACESSADA</Text>
          <Text x={topBR - 6} y={50} fontSize={7} textAnchor="end" fill="#000">ACESSANTE</Text>
          </G>

          {/* ═══ PLACA DE ADVERTENCIA (CPFL) — fixa, não desloca — texto ao lado esquerdo do PADRAO DE ENTRADA (imagem fica fora do Svg, ver bloco de posicionamento absoluto abaixo) ═══ */}
          {isCPFL && placaAdvertencia && PLACA_ADVERTENCIA_CPFL_LINES.map((line, i) => (
            <Text key={i} x={14} y={103 + i * 8} fontSize={5.5} fill="#000">{line}</Text>
          ))}

          <G transform={hShiftTransform}>
          {/* Main vertical — starts at box top (y=42) to close the small gap */}
          <Line x1={topCX} y1={42} x2={topCX} y2={d1Y - 7} stroke="#000" strokeWidth={1} />

          {/* Horizontal tap to MEDIDOR (branch right) */}
          <Line x1={topCX} y1={85} x2={topCX + 15} y2={85} stroke="#000" strokeWidth={1} />

          {/* MEDIDOR box — right of main line */}
          <Rect x={topCX + 15} y={71} width={95} height={28} fill="white" stroke="#000" strokeWidth={1} />
          <Text x={topCX + 62} y={88} fontSize={11} fontFamily="Helvetica-Bold" textAnchor="middle" fill="#000">MEDIDOR</Text>

          {/* Ramal de Ligação — drawn AFTER rects so visible over white fills */}
          <Text x={ramalLigX} y={78}  fontSize={7.8} fontFamily="Helvetica-Bold" fill="#000">Ramal de Ligacao</Text>
          <Text x={ramalLigX} y={87}  fontSize={7.8} fontFamily="Helvetica-Bold" fill="#000">{`Aluminio ${ramalTipo} - 1,0 kV`}</Text>
          <Text x={ramalLigX} y={96}  fontSize={7.8} fill="#000">{`${nFaseRL} #${secaoFase}mm² (F)`}</Text>
          <Text x={ramalLigX} y={105} fontSize={7.8} fill="#000">{`1 #${secaoNeutro}mm² (N)`}</Text>

          {/* D1 on main vertical line — com DPS, sobe para a altura de onde antes
              ficava a derivacao do DPS (um pouco abaixo dela). */}
          <PDFDisjuntor x={topCX} y={d1Y} />
          <Text x={topCX + 15} y={d1Y - 2} fontSize={8.5} fill="#000">D1</Text>
          <Text x={topCX + 15} y={d1Y + 7} fontSize={7.5} fill="#000">{djLabel}</Text>

          {/* DPS no Padrao de Entrada (Setup do Projeto) — mesmo padrao visual do DPS do
              Quadro de Protecao CA (derivacao da linha principal + simbolo + Terra), do
              lado esquerdo do D1, com a derivacao saindo do trecho da linha principal
              ABAIXO do D1 (nao acima). */}
          {hasDpsEntrada && (
            <>
              <Line x1={topCX} y1={dpsTapLineY} x2={topCX - 70} y2={dpsTapLineY} stroke="#000" strokeWidth={0.8} />
              <Line x1={topCX - 70} y1={dpsTapLineY} x2={topCX - 70} y2={dpsTapY + 34} stroke="#000" strokeWidth={0.8} />
              <PDFDPSSymbol x={topCX - 70} y={dpsTapY + 43} />
              <Line x1={topCX - 70} y1={dpsTapY + 52} x2={topCX - 70} y2={dpsTapY + 64} stroke="#000" strokeWidth={0.8} />
              <PDFTerra x={topCX - 70} y={dpsTapY + 64} />
              <Text x={topCX - 145} y={dpsTapY + 10} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">{`${dpsEntradaQtd}x DPS`}</Text>
              <Text x={topCX - 145} y={dpsTapY + 19} fontSize={7.5} fill="#000">275 Vca, 20-40 kA</Text>
              <Text x={topCX - 145} y={dpsTapY + 28} fontSize={7.5} fill="#000">{dpsEntradaClasse}</Text>
            </>
          )}

          {/* D1 exit → out of PADRÃO — desce ate o novo topo (deslocado) do Quadro de
              Distribuicao. A derivacao do DPS tapeia nesta mesma linha, no ponto dpsTapY. */}
          <Line x1={topCX} y1={d1Y + 7} x2={topCX} y2={220 + YSHIFT} stroke="#000" strokeWidth={1} />

          {/* Terra — lower-right corner of PADRAO DE ENTRADA */}
          <PDFTerra x={topBR - 18} y={padraoEntradaBottom} />

          {/* Legenda do Ramal de Entrada (Energisa) — no vao entre o Padrao de Entrada
              e o Quadro de Distribuicao, do lado direito da linha principal, mesmo
              padrao visual da derivacao "Cabos CA" (linha tracejada + texto a direita). */}
          {hasRamalEntradaLegend && (
            <>
              <Line x1={topCX} y1={ramalEntradaTapY} x2={topCX + 12} y2={ramalEntradaTapY} stroke="#000" strokeWidth={0.6} strokeDasharray="3,2" />
              <Text x={topCX + 15} y={ramalEntradaTapY - 7} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Ramal de Entrada - HEPR/XLPE 90°C</Text>
              <Text x={topCX + 15} y={ramalEntradaTapY + 1} fontSize={7.5} fill="#000">{`${nFaseRL} #${secaoFaseEntrada}mm² (F)`}</Text>
              <Text x={topCX + 15} y={ramalEntradaTapY + 9} fontSize={7.5} fill="#000">{`1 #${secaoNeutroEntrada}mm² (N)`}</Text>
            </>
          )}
          </G>

          {/* ═══ TUDO A PARTIR DAQUI (Quadro de Distribuicao em diante) desce YSHIFT
              pontos — com YSHIFT=0 (sem DPS no Padrao de Entrada) o translate nao
              muda nada, entao nada abaixo deste ponto e afetado no caso comum. ═══ */}
          <G transform={`translate(0, ${YSHIFT})`}>
          {/* Circuito (Quadro Distribuicao -> Gerador) tambem desloca hShift pts pra
              direita com 1 inversor — legenda/selo/logo (fora deste <G>) nao se movem. */}
          <G transform={hShiftTransform}>

          {/* ═══ QUADRO DE DISTRIBUIÇÃO ═══ */}
          <Rect
            x={isMultiInv ? miColBX(0) - 99 : 142}
            y={220}
            width={isMultiInv ? miSectionW + 168 + qdDistExtraDir : 386}
            height={82}
            fill="white" stroke="#000" strokeWidth={1.2}
          />
          <Text
            x={isMultiInv ? miColBX(numInversores - 1) + miColW + 52 + qdDistExtraDir : 512}
            y={233}
            fontSize={10.5} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000"
          >QUADRO DE DISTRIBUICAO</Text>

          {/* Main vertical line through box */}
          <Line x1={topCX} y1={220} x2={topCX} y2={isMultiInv ? 255 : 302} stroke="#000" strokeWidth={1} />

          {/* Barramento horizontal */}
          <Line
            x1={isMultiInv ? miColBX(0) - 80 : 175} y1={255}
            x2={isMultiInv ? miColBX(numInversores - 1) + miColW + 55 : 495} y2={255}
            stroke="#000" strokeWidth={1}
          />

          {/* Terra — lower-right corner of QD */}
          <PDFTerra x={isMultiInv ? miColBX(numInversores - 1) + miColW + 55 + qdDistExtraDir : 505} y={302} />

          {/* Cargas derivation — inside QD box */}
          <Line x1={cargasX} y1={255} x2={cargasX} y2={315} stroke="#000" strokeWidth={1} />
          <Polygon points={`${cargasX - 5},315 ${cargasX + 5},315 ${cargasX},325`} fill="#000" />
          <Text x={cargasX + 20} y={314} fontSize={7.8} fill="#000">{`Cargas (${cargaKw !== '___' ? cargaKw : '--'} kW)`}</Text>
          <Text x={cargasX + 20} y={323} fontSize={7.8} fill="#000">{`Tensao Nominal: ${tensaoNom} V`}</Text>
          <Text x={cargasX + 20} y={332} fontSize={7.8} fill="#000">{`Corrente: ${corrCargas !== '___' ? corrCargas : '--'} A`}</Text>

          {!isMultiInv && (<>
          <Line x1={CX} y1={302} x2={CX} y2={358} stroke="#000" strokeWidth={1} />

          {/* CA cables annotation — centered on main line */}
          <Line x1={CX} y1={330} x2={CX + 12} y2={330} stroke="#000" strokeWidth={0.6} />
          <Text x={CX + 15} y={323} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CA - PVC 70ºC - 1,0 kV</Text>
          <Text x={CX + 15} y={331} fontSize={7.5} fill="#000">{`${caboCaFCount} #${physicalInvCabo[0]?.secaoFase || caboCaFase}mm² (F)`}</Text>
          <Text x={CX + 15} y={340} fontSize={7.5} fill="#000">{`1 #${physicalInvCabo[0]?.secaoNeutro || caboCaNeutro}mm² ${caboCaMidLabel}`}</Text>
          <Text x={CX + 15} y={349} fontSize={7.5} fill="#000">{`1 #${physicalInvCabo[0]?.secaoTerra || caboCaTerra}mm² (T)`}</Text>

          {/* ═══ QUADRO DE PROTEÇÃO CA ═══ */}
          {/* Levemente mais larga para a esquerda que o QUADRO DE PROTEÇÃO CC (mantém BR fixo) */}
          <Rect x={BX - 15} y={358} width={BW + 15} height={122} fill="white" stroke="#000" strokeWidth={1.2} />
          <Text x={BR - 8} y={370} fontSize={10} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">QUADRO DE</Text>
          <Text x={BR - 8} y={382} fontSize={10} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">PROTECAO CA</Text>
          <Text x={218} y={396} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">{dpsLabel}</Text>
          <Text x={218} y={405} fontSize={7.5} fill="#000">275 Vca, 20-40 kA</Text>
          <Text x={218} y={414} fontSize={7.5} fill="#000">Classe II</Text>

          {/* Main vertical — continuous from box top (y=358) through D2 */}
          <Line x1={CX} y1={358} x2={CX} y2={408} stroke="#000" strokeWidth={1} />

          {/* DPS CA — slightly lower tap */}
          <Line x1={CX} y1={385} x2={290} y2={385} stroke="#000" strokeWidth={0.8} />
          <Line x1={290} y1={385} x2={290} y2={420} stroke="#000" strokeWidth={0.8} />
          <PDFDPSSymbol x={290} y={429} />
          <Line x1={290} y1={438} x2={290} y2={450} stroke="#000" strokeWidth={0.8} />
          <PDFTerra x={290} y={450} />

          {/* D2 — moved slightly lower to center in box */}
          <PDFDisjuntor x={CX} y={415} />
          <Text x={CX + 15} y={413} fontSize={8.5} fill="#000">D2</Text>
          <Text x={CX + 15} y={423} fontSize={7.5} fill="#000">{`${d2Tipo} - ${d2Corr} A / ${djTensao} Vca`}</Text>
          <Line x1={CX} y1={422} x2={CX} y2={554} stroke="#000" strokeWidth={1} />

          {/* CA cables annotation — between QUADRO CA exit and INVERSOR (same style as DIST→CA) */}
          <Line x1={CX} y1={502} x2={CX + 12} y2={502} stroke="#000" strokeWidth={0.6} />
          <Text x={CX + 15} y={495} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CA - PVC 70ºC - 1,0 kV</Text>
          <Text x={CX + 15} y={503} fontSize={7.5} fill="#000">{`${caboCaFCount} #${physicalInvCabo[0]?.secaoFase || caboCaFase}mm² (F)`}</Text>
          <Text x={CX + 15} y={512} fontSize={7.5} fill="#000">{`1 #${physicalInvCabo[0]?.secaoNeutro || caboCaNeutro}mm² ${caboCaMidLabel}`}</Text>
          <Text x={CX + 15} y={521} fontSize={7.5} fill="#000">{`1 #${physicalInvCabo[0]?.secaoTerra || caboCaTerra}mm² (T)`}</Text>

          {/* ═══ INVERSOR ═══ */}
          {/* Label outside box, above upper-right corner */}
          <Text x={400} y={551} fontSize={10.5} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">INVERSOR</Text>
          {/* Reduced to ~1/4 size (w=120, h=55), centered at CX */}
          <Rect x={280} y={554} width={120} height={55} fill="white" stroke="#000" strokeWidth={1.2} />
          {/* Diagonal line across inversor — corner to corner */}
          <Line x1={280} y1={554} x2={400} y2={609} stroke="#000" strokeWidth={0.9} />
          {/* AC ~ symbol — lower-left corner of inversor */}
          <Path d="M284 598 Q288 591 292 598 Q296 605 300 598"
                stroke="#000" strokeWidth={0.9} fill="none" />
          {/* DC = symbol — upper-right corner of inversor */}
          <Line x1={374} y1={560} x2={396} y2={560} stroke="#000" strokeWidth={0.9} />
          <Line x1={374} y1={564} x2={396} y2={564} stroke="#000" strokeWidth={0.9} />

          {/* Horizontal line from right side of inversor → vertical line connecting relay boxes */}
          <Line x1={400} y1={581} x2={467} y2={581} stroke="#000" strokeWidth={1} />
          {/* Vertical line — raised to align column midpoint with inversor horizontal (y=581) */}
          <Line x1={467} y1={534} x2={467} y2={651} stroke="#000" strokeWidth={1} />

          {/* Left annotation — moved closer to inversor (x=150) */}
          <Text x={singleSpecFit.x} y={557} fontSize={singleSpecFit.fs} fill="#000"><Tspan style={{ fontFamily: 'Helvetica-Bold' }}>Marca: </Tspan>{singleSpecFit.fab[0]}</Text>
          {singleSpecFit.fab.slice(1).map((t, j) => <Text key={`sfab-${j}`} x={singleSpecFit.x} y={557 + SPEC_LH * (j + 1)} fontSize={singleSpecFit.fs} fill="#000">{t}</Text>)}
          <Text x={singleSpecFit.x} y={564 + singleSpecFit.off[1]} fontSize={singleSpecFit.fs} fill="#000"><Tspan style={{ fontFamily: 'Helvetica-Bold' }}>Modelo: </Tspan>{singleSpecFit.mod[0]}</Text>
          {singleSpecFit.mod.slice(1).map((t, j) => <Text key={`smod-${j}`} x={singleSpecFit.x} y={564 + singleSpecFit.off[1] + SPEC_LH * (j + 1)} fontSize={singleSpecFit.fs} fill="#000">{t}</Text>)}
          <Text x={singleSpecFit.x} y={571 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fill="#000"><Tspan style={{ fontFamily: 'Helvetica-Bold' }}>Potencia: </Tspan>{singleInvSpec.pot} kW</Text>
          <Text x={singleSpecFit.x} y={578 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fill="#000"><Tspan style={{ fontFamily: 'Helvetica-Bold' }}>Entrada - Tensao max: </Tspan>{singleInvSpec.vccMax} Vcc</Text>
          <Text x={singleSpecFit.x} y={585 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fill="#000">  <Tspan style={{ fontFamily: 'Helvetica-Bold' }}>- Corrente max: </Tspan>{singleInvSpec.iccMax} A</Text>
          <Text x={singleSpecFit.x} y={592 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fill="#000"><Tspan style={{ fontFamily: 'Helvetica-Bold' }}>Saida - Tensao: </Tspan>{tensaoNom} Vca</Text>
          <Text x={singleSpecFit.x} y={599 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fill="#000">  <Tspan style={{ fontFamily: 'Helvetica-Bold' }}>- Corrente: </Tspan>{singleInvSpec.corrOut} A</Text>
          <Text x={singleSpecFit.x} y={606 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fontFamily="Helvetica-Bold" fill="#000">Ver datasheet para mais detalhes</Text>
          {singleInvSpec.tag ? <Text x={singleSpecFit.x} y={614 + singleSpecFit.off[2]} fontSize={singleSpecFit.fs} fontFamily="Helvetica-Bold" fill="#000">{singleInvSpec.tag}</Text> : null}

          {/* Protection relay boxes — raised so column midpoint aligns with inversor horizontal (y=581) */}
          {[
            { l: '25', s: '' }, { l: '27', s: '' },
            { l: '59', s: '' }, { l: '81', s: 'U/O' },
          ].map(({ l, s }, i) => (
            <>
              <Line key={`ln${l}`} x1={467} y1={544 + i * 25} x2={490} y2={544 + i * 25} stroke="#000" strokeWidth={0.8} />
              <Rect key={`r${l}`} x={490} y={534 + i * 25} width={26} height={20} fill="white" stroke="#000" strokeWidth={0.8} />
              <Text key={`t${l}`} x={503} y={s ? 545 + i * 25 : 548 + i * 25}
                    fontSize={9} fontFamily="Helvetica-Bold" textAnchor="middle" fill="#000">{l}</Text>
              {s ? <Text key={`s${l}`} x={503} y={552 + i * 25} fontSize={7.5} textAnchor="middle" fill="#000">{s}</Text> : null}
            </>
          ))}
          {/* ANTI-ILHAMENTO — rectangular block with horizontal connection */}
          <Line x1={467} y1={643} x2={490} y2={643} stroke="#000" strokeWidth={0.8} />
          <Rect x={490} y={635} width={90} height={16} fill="white" stroke="#000" strokeWidth={0.8} />
          <Text x={535} y={646} fontSize={8} textAnchor="middle" fill="#000">ANTI-ILHAMENTO</Text>

          {/* y2 reduzido de 708 para 703 (5% menos que o vao de 99 unidades entre o
              Inversor e o Quadro CC) a pedido do usuario — o Quadro CC em diante foi
              deslocado 5 unidades pra cima (ver <G transform="translate(0,-5)"> abaixo). */}
          <Line x1={CX} y1={609} x2={CX} y2={703} stroke="#000" strokeWidth={1} />

          {/* CC cables annotation — between INVERSOR and QUADRO CC (tap from main line) */}
          <Line x1={CX} y1={644} x2={CX + 12} y2={644} stroke="#000" strokeWidth={0.6} />
          <Text x={CX + 15} y={636} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CC Fotovoltaico -</Text>
          <Text x={CX + 15} y={644} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">HEPR/XLPO 1,8 kV:</Text>
          <Text x={CX + 15} y={653} fontSize={7.5} fill="#000">Para cada string:</Text>
          <Text x={CX + 15} y={661} fontSize={7.5} fill="#000">{`1 #${caboCC}mm² (-)`}</Text>
          <Text x={CX + 15} y={669} fontSize={7.5} fill="#000">{`1 #${caboCC}mm² (+)`}</Text>
          <Text x={CX + 15} y={677} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabo PE - HEPR/XLPO 1,8 kV:</Text>
          <Text x={CX + 15} y={685} fontSize={7.5} fill="#000">1 #6,0mm² (T)</Text>

          {/* Quadro de Protecao CC em diante (ate o Gerador/Modulos) deslocado 5
              unidades pra cima — reduz em 5% a distancia entre o Inversor e o
              Quadro CC (vao de 99 unidades), a pedido do usuario. */}
          <G transform="translate(0, -5)">
          {/* ═══ QUADRO DE PROTEÇÃO CC ═══ */}
          {/* Levemente mais larga para a esquerda (mantém BR fixo) */}
          <Rect x={BX - 15} y={708} width={BW + 15} height={140} fill="white" stroke="#000" strokeWidth={1.2} />
          {/* Label — upper right (same style as QUADRO CA) */}
          <Text x={BR - 8} y={720} fontSize={10} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">QUADRO DE</Text>
          <Text x={BR - 8} y={732} fontSize={10} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">PROTECAO CC</Text>

          {/* (ACOPLADO AO INVERSOR FV) — inside box, upper-left corner — so quando NAO ha Stringbox */}
          {!hasStringbox && (
            <>
              <Text x={BX - 9} y={721} fontSize={7.5} fill="#000">(ACOPLADO AO</Text>
              <Text x={BX - 9} y={730} fontSize={7.5} fill="#000">INVERSOR FV)</Text>
            </>
          )}

          <Text x={218} y={758} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">DPS CC</Text>
          <Text x={218} y={767} fontSize={7.5} fill="#000">1040 Vcc, 18-40 kA</Text>
          <Text x={218} y={776} fontSize={7.5} fill="#000">Classe II</Text>

          {/* Main vertical — from box top to just above upper circle of C1 (gap = switch open space) */}
          <Line x1={CX} y1={708} x2={CX} y2={745} stroke="#000" strokeWidth={1} />

          {/* Tap main → DPS CC (shifted right to x=290, same as DPS CA) */}
          <Line x1={CX} y1={725} x2={290} y2={725} stroke="#000" strokeWidth={0.8} />
          <Line x1={290} y1={725} x2={290} y2={780} stroke="#000" strokeWidth={0.8} />
          <PDFDPSSymbol x={290} y={789} />
          <Line x1={290} y1={798} x2={290} y2={810} stroke="#000" strokeWidth={0.8} />
          <PDFTerra x={290} y={810} />
          <PDFChaveSeccionadora x={CX} y={766} />
          <Text x={CX + 22} y={758} fontSize={7.5} fill="#000">C1</Text>
          <Text x={CX + 22} y={768} fontSize={7.5} fill="#000">Chave Seccionadora</Text>
          <Text x={CX + 22} y={777} fontSize={7.5} fill="#000">(4 polos)</Text>
          <Text x={CX + 22} y={786} fontSize={7.5} fill="#000">1200 Vcc 32 A</Text>
          {/* Continuous line — starts right after C1 bottom circle (y≈770) */}
          <Line x1={CX} y1={770} x2={CX} y2={848} stroke="#000" strokeWidth={1} />

          {/* CC cables annotation — between QUADRO CC and GERADOR/modules (tap from main line) */}
          <Line x1={CX} y1={872} x2={CX + 12} y2={872} stroke="#000" strokeWidth={0.6} />
          <Text x={CX + 15} y={865} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CC Fotovoltaico -</Text>
          <Text x={CX + 15} y={873} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">HEPR/XLPO 1,8 kV:</Text>
          <Text x={CX + 15} y={882} fontSize={7.5} fill="#000">Para cada string:</Text>
          <Text x={CX + 15} y={890} fontSize={7.5} fill="#000">{`1 #${caboCC}mm² (-)`}</Text>
          <Text x={CX + 15} y={898} fontSize={7.5} fill="#000">{`1 #${caboCC}mm² (+)`}</Text>
          <Text x={CX + 15} y={906} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabo PE - HEPR/XLPO 1,8 kV:</Text>
          <Text x={CX + 15} y={914} fontSize={7.5} fill="#000">1 #6,0mm² (T)</Text>

          {/* ═══ G — GERADOR ═══ */}
          <Line x1={CX} y1={848} x2={CX} y2={935} stroke="#000" strokeWidth={1} />
          <Circle cx={CX} cy={971} r={35} fill="white" stroke="#000" strokeWidth={1.5} />
          <Text x={CX} y={978} fontSize={22} fontFamily="Helvetica-Bold" textAnchor="middle" fill="#000">G</Text>
          <Line x1={CX} y1={1006} x2={CX} y2={1020} stroke="#000" strokeWidth={1.2} />
          <PDFTerra x={CX} y={1020} />

          <Line x1={CX + 35} y1={971} x2={CX + 52} y2={971} stroke="#000" strokeWidth={0.6} />
          <Text x={CX + 55} y={938} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">{`Modulos Fotovoltaicos${singleModSpec.tag ? ' ' + singleModSpec.tag : ''}:`}</Text>
          <Text x={CX + 55} y={948} fontSize={7.5} fill="#000">Marca: {singleModSpec.fab}</Text>
          <Text x={CX + 55} y={957} fontSize={7.5} fill="#000">Modelo: {singleModSpec.mod}</Text>
          <Text x={CX + 55} y={966} fontSize={7.5} fill="#000">Potencia do modulo: {singleModSpec.pot} W</Text>
          <Text x={CX + 55} y={975} fontSize={7.5} fill="#000">Tensao do modulo: {singleModSpec.vpmp} V</Text>
          <Text x={CX + 55} y={984} fontSize={7.5} fill="#000">Corrente de saida do modulo: {singleModSpec.isc} A</Text>
          <Text x={CX + 55} y={993} fontSize={7.5} fill="#000">Quantidade: {singleUnitModulos?.qtdDescr ?? qtdDescr}</Text>
          <Text x={CX + 55} y={1002} fontSize={7.5} fill="#000">Potencia total: {singleUnitModulos?.kwpStr ?? potKwp} kWp</Text>
          <Text x={CX + 55} y={1011} fontSize={7.5} fill="#000">{singleUnitModulos?.tensaoLabel ?? tensaoLabel}: {singleUnitModulos?.tensaoStr ?? tensaoStr} V</Text>
          <Text x={CX + 55} y={1020} fontSize={7.5} fill="#000">{singleUnitModulos?.corrLabel ?? corrLabel}: {singleModCorr} A</Text>
          </G>
          </>)}

          {/* ── Multi-inverter columns ── */}
          {isMultiInv && (<>

            {/* ═══ UNIFIED QD CA — saidas agrupadas ═══ */}
            {isSaidaAgrupada && (<>
              <Line x1={topCX} y1={255} x2={topCX} y2={358} stroke="#000" strokeWidth={1} />
              <Line x1={topCX} y1={322} x2={topCX + 12} y2={322} stroke="#000" strokeWidth={0.6} />
              <Text x={topCX + 15} y={315} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CA - PVC 70{'º'}C - 1,0 kV</Text>
              <Text x={topCX + 15} y={323} fontSize={7.5} fill="#000">{`${caboCaFCount} #${caboQuadroCA}mm² (F)`}</Text>
              <Text x={topCX + 15} y={331} fontSize={7.5} fill="#000">{`1 #${caboQuadroCA}mm² ${caboCaMidLabel}`}</Text>
              <Text x={topCX + 15} y={339} fontSize={7.5} fill="#000">{`1 #${caboQuadroCA}mm² (T)`}</Text>
              <Rect
                x={miColBX(0) - 99}
                y={358}
                width={miSectionW + 168}
                height={185}
                fill="white" stroke="#000" strokeWidth={1.2}
              />
              <Text x={miColBX(numInversores - 1) + miColW + 52} y={370} fontSize={9} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">QUADRO DE</Text>
              <Text x={miColBX(numInversores - 1) + miColW + 52} y={380} fontSize={9} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">PROTECAO CA</Text>
              <Line x1={topCX} y1={358} x2={topCX} y2={465} stroke="#000" strokeWidth={1} />
              <Text x={topCX - 130} y={372} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">{dpsLabel}</Text>
              <Text x={topCX - 130} y={381} fontSize={7.5} fill="#000">275 Vca, 20-40 kA</Text>
              <Text x={topCX - 130} y={390} fontSize={7.5} fill="#000">Classe II</Text>
              <Line x1={topCX} y1={375} x2={topCX - 80} y2={375} stroke="#000" strokeWidth={0.8} />
              <Line x1={topCX - 80} y1={375} x2={topCX - 80} y2={400} stroke="#000" strokeWidth={0.8} />
              <PDFDPSSymbol x={topCX - 80} y={409} />
              <Line x1={topCX - 80} y1={418} x2={topCX - 80} y2={428} stroke="#000" strokeWidth={0.8} />
              <PDFTerra x={topCX - 80} y={428} />
              <PDFDisjuntor x={topCX} y={408} />
              <Text x={topCX + 15} y={406} fontSize={8.5} fill="#000">D2</Text>
              <Text x={topCX + 15} y={416} fontSize={7.5} fill="#000">{`${djGeralTipo} - ${djGeralCorr} A / ${djTensao} Vca`}</Text>
              <Text x={topCX + 15} y={425} fontSize={7} fill="#000">GERAL</Text>
              <Line x1={miColCX(0)} y1={465} x2={miColCX(numInversores - 1)} y2={465} stroke="#000" strokeWidth={1} />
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
              // Corrente das strings: Isc dos modulos desta coluna (mesmo valor de antes com um modelo so).
              const colCorrStr = multiModelMod ? modSpec.isc : corrStr;
              return (
                <>
                  {/* Independente: QD CA individual */}
                  {!isSaidaAgrupada && (<>
                    <Line key={`vl-${i}`} x1={cCX} y1={255} x2={cCX} y2={358} stroke="#000" strokeWidth={1} />
                    <Line key={`ca1-ln-${i}`} x1={cCX} y1={330} x2={cCX + 12} y2={330} stroke="#000" strokeWidth={0.6} />
                    <Text key={`ca1-t0-${i}`} x={cCX + 15} y={323} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CA - PVC 70{'º'}C - 1,0 kV</Text>
                    <Text key={`ca1-t1-${i}`} x={cCX + 15} y={331} fontSize={7.5} fill="#000">{`${caboCaFCount} #${invCabo.secaoFase}mm² (F)`}</Text>
                    <Text key={`ca1-t2-${i}`} x={cCX + 15} y={339} fontSize={7.5} fill="#000">{`1 #${invCabo.secaoNeutro}mm² ${caboCaMidLabel}`}</Text>
                    <Text key={`ca1-t3-${i}`} x={cCX + 15} y={347} fontSize={7.5} fill="#000">{`1 #${invCabo.secaoTerra}mm² (T)`}</Text>
                    <Rect key={`qca-r-${i}`} x={cCX - 120} y={358} width={240} height={122} fill="white" stroke="#000" strokeWidth={1.2} />
                    <Text key={`qca-t1-${i}`} x={cCX + 115} y={371} fontSize={9} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">QUADRO DE</Text>
                    <Text key={`qca-t2-${i}`} x={cCX + 115} y={381} fontSize={9} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">PROTECAO CA</Text>
                    <Text key={`dpsca-l0-${i}`} x={cCX - 115} y={396} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">{dpsLabel}</Text>
                    <Text key={`dpsca-l1-${i}`} x={cCX - 115} y={405} fontSize={7.5} fill="#000">275 Vca, 20-40 kA</Text>
                    <Text key={`dpsca-l2-${i}`} x={cCX - 115} y={414} fontSize={7.5} fill="#000">Classe II</Text>
                    <Line key={`qca-v1-${i}`} x1={cCX} y1={358} x2={cCX} y2={408} stroke="#000" strokeWidth={1} />
                    <Line key={`dpsca-h-${i}`} x1={cCX} y1={385} x2={dpsX} y2={385} stroke="#000" strokeWidth={0.8} />
                    <Line key={`dpsca-v-${i}`} x1={dpsX} y1={385} x2={dpsX} y2={420} stroke="#000" strokeWidth={0.8} />
                    <PDFDPSSymbol key={`dpsca-sym-${i}`} x={dpsX} y={429} />
                    <Line key={`dpsca-bt-${i}`} x1={dpsX} y1={438} x2={dpsX} y2={450} stroke="#000" strokeWidth={0.8} />
                    <PDFTerra key={`dpsca-t-${i}`} x={dpsX} y={450} />
                    <PDFDisjuntor key={`d2-${i}`} x={cCX} y={415} />
                    <Text key={`d2-lbl-${i}`} x={cCX + 15} y={413} fontSize={8.5} fill="#000">{`D${i + 2}`}</Text>
                    <Text key={`d2-typ-${i}`} x={cCX + 15} y={423} fontSize={7.5} fill="#000">{`${invDisj.tipo} - ${invDisj.corrente} A / ${djTensao} Vca`}</Text>
                    <Line key={`qca-v2-${i}`} x1={cCX} y1={422} x2={cCX} y2={480} stroke="#000" strokeWidth={1} />
                  </>)}

                  {/* Agrupadas: disjuntor individual dentro do QD CA unificado */}
                  {isSaidaAgrupada && (<>
                    <Line key={`agr-v1-${i}`} x1={cCX} y1={465} x2={cCX} y2={483} stroke="#000" strokeWidth={1} />
                    <PDFDisjuntor key={`agr-d-${i}`} x={cCX} y={490} />
                    <Text key={`agr-dlbl-${i}`} x={cCX + 22} y={488} fontSize={8.5} fill="#000">{`D${i + 3}`}</Text>
                    <Text key={`agr-dtyp-${i}`} x={cCX + 22} y={498} fontSize={7.5} fill="#000">{`${invDisj.tipo} - ${invDisj.corrente} A / ${djTensao} Vca`}</Text>
                    <Line key={`agr-v2-${i}`} x1={cCX} y1={498} x2={cCX} y2={543} stroke="#000" strokeWidth={1} />
                  </>)}

                  {/* Wire → INVERSOR */}
                  <Line key={`inv-up-${i}`} x1={cCX} y1={isSaidaAgrupada ? 543 : 480} x2={cCX} y2={554 + miInvShift} stroke="#000" strokeWidth={1} />

                  {/* Cabos CA — QD CA → Inversor */}
                  <Line key={`ca2-ln-${i}`} x1={cCX} y1={isSaidaAgrupada ? 568 : 502} x2={cCX + 12} y2={isSaidaAgrupada ? 568 : 502} stroke="#000" strokeWidth={0.6} />
                  <Text key={`ca2-t0-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 561 : 495} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CA - PVC 70{'º'}C - 1,0 kV</Text>
                  <Text key={`ca2-t1-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 576 : 503} fontSize={7.5} fill="#000">{`${caboCaFCount} #${invCabo.secaoFase}mm² (F)`}</Text>
                  <Text key={`ca2-t2-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 584 : 511} fontSize={7.5} fill="#000">{`1 #${invCabo.secaoNeutro}mm² ${caboCaMidLabel}`}</Text>
                  <Text key={`ca2-t3-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 592 : 519} fontSize={7.5} fill="#000">{`1 #${invCabo.secaoTerra}mm² (T)`}</Text>

                  {/* INVERSOR */}
                  <Text key={`inv-lbl-${i}`} x={cBR + 15} y={551 + miInvShift} fontSize={10} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">{`INVERSOR ${i + 1}`}</Text>
                  <Rect key={`inv-r-${i}`} x={cBX} y={554 + miInvShift} width={miColW} height={62} fill="white" stroke="#000" strokeWidth={1.2} />
                  <Line key={`inv-diag-${i}`} x1={cBX} y1={554 + miInvShift} x2={cBR} y2={616 + miInvShift} stroke="#000" strokeWidth={0.9} />
                  <Path key={`inv-ac-${i}`} d={`M${cBX + 4} ${598 + miInvShift} Q${cBX + 8} ${591 + miInvShift} ${cBX + 12} ${598 + miInvShift} Q${cBX + 16} ${605 + miInvShift} ${cBX + 20} ${598 + miInvShift}`} stroke="#000" strokeWidth={0.9} fill="none" />
                  <Line key={`inv-dc1-${i}`} x1={cBR - 26} y1={560 + miInvShift} x2={cBR - 4} y2={560 + miInvShift} stroke="#000" strokeWidth={0.9} />
                  <Line key={`inv-dc2-${i}`} x1={cBR - 26} y1={564 + miInvShift} x2={cBR - 4} y2={564 + miInvShift} stroke="#000" strokeWidth={0.9} />

                  {/* Specs */}
                  <Text key={`spec-t0-${i}`} x={sf.x} y={557 + miInvShift} fontSize={sf.fs} fill="#000">Marca: {sf.fab[0]}</Text>
                  {sf.fab.slice(1).map((t, j) => <Text key={`spec-fab-${i}-${j}`} x={sf.x} y={557 + SPEC_LH * (j + 1) + miInvShift} fontSize={sf.fs} fill="#000">{t}</Text>)}
                  <Text key={`spec-t1-${i}`} x={sf.x} y={564 + sf.off[1] + miInvShift} fontSize={sf.fs} fill="#000">Modelo: {sf.mod[0]}</Text>
                  {sf.mod.slice(1).map((t, j) => <Text key={`spec-mod-${i}-${j}`} x={sf.x} y={564 + sf.off[1] + SPEC_LH * (j + 1) + miInvShift} fontSize={sf.fs} fill="#000">{t}</Text>)}
                  <Text key={`spec-t2-${i}`} x={sf.x} y={571 + sf.off[2] + miInvShift} fontSize={sf.fs} fill="#000">Potencia: {invSpec.pot} kW</Text>
                  <Text key={`spec-t3-${i}`} x={sf.x} y={578 + sf.off[2] + miInvShift} fontSize={sf.fs} fill="#000">Ent - V max: {invSpec.vccMax} Vcc</Text>
                  <Text key={`spec-t4-${i}`} x={sf.x} y={585 + sf.off[2] + miInvShift} fontSize={sf.fs} fill="#000">  - I max: {invSpec.iccMax} A</Text>
                  <Text key={`spec-t5-${i}`} x={sf.x} y={592 + sf.off[2] + miInvShift} fontSize={sf.fs} fill="#000">Saida - V: {tensaoNom} Vca</Text>
                  <Text key={`spec-t6-${i}`} x={sf.x} y={599 + sf.off[2] + miInvShift} fontSize={sf.fs} fill="#000">  - I: {invSpec.corrOut} A</Text>
                  <Text key={`spec-t7-${i}`} x={sf.x} y={606 + sf.off[2] + miInvShift} fontSize={sf.fs} fill="#000">Ver datasheet</Text>
                  {invSpec.tag ? <Text key={`spec-t8-${i}`} x={sf.x} y={614 + sf.off[2] + miInvShift} fontSize={sf.fs} fontFamily="Helvetica-Bold" fill="#000">{invSpec.tag}</Text> : null}

                  {/* Relays — only last col when N>=3 */}
                  {(numInversores <= 2 || i === numInversores - 1) && (<>
                    <Line key={`rel-h-${i}`} x1={cBR} y1={581 + miInvShift} x2={cBR + 67} y2={581 + miInvShift} stroke="#000" strokeWidth={1} />
                    <Line key={`rel-v-${i}`} x1={cBR + 67} y1={534 + miInvShift} x2={cBR + 67} y2={651 + miInvShift} stroke="#000" strokeWidth={1} />
                    {[{ l: '25', s: '' }, { l: '27', s: '' }, { l: '59', s: '' }, { l: '81', s: 'U/O' }].map(({ l, s }, ri) => (
                      <>
                        <Line key={`rl-${i}-${l}`} x1={cBR + 67} y1={544 + ri * 25 + miInvShift} x2={cBR + 90} y2={544 + ri * 25 + miInvShift} stroke="#000" strokeWidth={0.8} />
                        <Rect key={`rr-${i}-${l}`} x={cBR + 90} y={534 + ri * 25 + miInvShift} width={26} height={20} fill="white" stroke="#000" strokeWidth={0.8} />
                        <Text key={`rt-${i}-${l}`} x={cBR + 103} y={s ? 545 + ri * 25 + miInvShift : 548 + ri * 25 + miInvShift} fontSize={9} fontFamily="Helvetica-Bold" textAnchor="middle" fill="#000">{l}</Text>
                        {s ? <Text key={`rs-${i}-${l}`} x={cBR + 103} y={552 + ri * 25 + miInvShift} fontSize={7.5} textAnchor="middle" fill="#000">{s}</Text> : null}
                      </>
                    ))}
                    <Line key={`ai-h-${i}`} x1={cBR + 67} y1={643 + miInvShift} x2={cBR + 90} y2={643 + miInvShift} stroke="#000" strokeWidth={0.8} />
                    <Rect key={`ai-r-${i}`} x={cBR + 90} y={635 + miInvShift} width={80} height={16} fill="white" stroke="#000" strokeWidth={0.8} />
                    <Text key={`ai-t-${i}`} x={cBR + 130} y={646 + miInvShift} fontSize={8} textAnchor="middle" fill="#000">ANTI-ILHAMENTO</Text>
                  </>)}

                  {/* Wire INVERSOR → QUADRO CC */}
                  <Line key={`inv-dn-${i}`} x1={cCX} y1={616 + miInvShift} x2={cCX} y2={708 + miQccShift} stroke="#000" strokeWidth={1} />

                  {/* Cabos CC — Inversor → Quadro CC */}
                  <Line key={`cc1-ln-${i}`} x1={cCX} y1={isSaidaAgrupada ? 719 : 644} x2={cCX + 12} y2={isSaidaAgrupada ? 719 : 644} stroke="#000" strokeWidth={0.6} />
                  <Text key={`cc1-t0-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 712 : 636} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CC Fotovoltaico -</Text>
                  <Text key={`cc1-t1-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 719 : 644} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">HEPR/XLPO 1,8 kV:</Text>
                  <Text key={`cc1-t2-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 727 : 652} fontSize={7.5} fill="#000">Para cada string:</Text>
                  <Text key={`cc1-t3-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 735 : 659} fontSize={7.5} fill="#000">{`1 #${caboCC}mm² (-)`}</Text>
                  <Text key={`cc1-t4-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 743 : 666} fontSize={7.5} fill="#000">{`1 #${caboCC}mm² (+)`}</Text>
                  <Text key={`cc1-t5-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 751 : 674} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabo PE - HEPR/XLPO 1,8 kV:</Text>
                  <Text key={`cc1-t6-${i}`} x={cCX + 15} y={isSaidaAgrupada ? 759 : 681} fontSize={7.5} fill="#000">1 #6,0mm² (T)</Text>

                  {/* QUADRO DE PROTECAO CC */}
                  <Rect key={`qcc-r-${i}`} x={cCX - 120} y={708 + miQccShift} width={240} height={140} fill="white" stroke="#000" strokeWidth={1.2} />
                  <Text key={`qcc-t1-${i}`} x={cCX + 115} y={720 + miQccShift} fontSize={9} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">QUADRO DE</Text>
                  <Text key={`qcc-t2-${i}`} x={cCX + 115} y={730 + miQccShift} fontSize={9} fontFamily="Helvetica-Bold" textAnchor="end" fill="#000">PROTECAO CC</Text>
                  {!hasStringbox && (
                    <>
                      <Text key={`dpscc-la-${i}`} x={cCX - 115} y={721 + miQccShift} fontSize={7.5} fill="#000">(ACOPLADO AO</Text>
                      <Text key={`dpscc-lb-${i}`} x={cCX - 115} y={730 + miQccShift} fontSize={7.5} fill="#000">INVERSOR FV)</Text>
                    </>
                  )}
                  <Text key={`dpscc-l0-${i}`} x={cCX - 115} y={758 + miQccShift} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">DPS CC</Text>
                  <Text key={`dpscc-l1-${i}`} x={cCX - 115} y={767 + miQccShift} fontSize={7.5} fill="#000">1040 Vcc, 18-40 kA</Text>
                  <Text key={`dpscc-l2-${i}`} x={cCX - 115} y={776 + miQccShift} fontSize={7.5} fill="#000">Classe II</Text>
                  <Line key={`qcc-v1-${i}`} x1={cCX} y1={708 + miQccShift} x2={cCX} y2={745 + miQccShift} stroke="#000" strokeWidth={1} />
                  <Line key={`dpscc-h-${i}`} x1={cCX} y1={725 + miQccShift} x2={dpsX} y2={725 + miQccShift} stroke="#000" strokeWidth={0.8} />
                  <Line key={`dpscc-v-${i}`} x1={dpsX} y1={725 + miQccShift} x2={dpsX} y2={780 + miQccShift} stroke="#000" strokeWidth={0.8} />
                  <PDFDPSSymbol key={`dpscc-sym-${i}`} x={dpsX} y={789 + miQccShift} />
                  <Line key={`dpscc-bt-${i}`} x1={dpsX} y1={798 + miQccShift} x2={dpsX} y2={810 + miQccShift} stroke="#000" strokeWidth={0.8} />
                  <PDFTerra key={`dpscc-t-${i}`} x={dpsX} y={810 + miQccShift} />
                  <PDFChaveSeccionadora key={`c1-${i}`} x={cCX} y={766 + miQccShift} />
                  <Text key={`c1-n-${i}`} x={cCX + 22} y={758 + miQccShift} fontSize={8.5} fill="#000">{`C${i + 1}`}</Text>
                  <Text key={`c1-l1-${i}`} x={cCX + 22} y={768 + miQccShift} fontSize={7.5} fill="#000">Chave Seccionadora</Text>
                  <Text key={`c1-l2-${i}`} x={cCX + 22} y={777 + miQccShift} fontSize={7.5} fill="#000">(4 polos)</Text>
                  <Text key={`c1-l3-${i}`} x={cCX + 22} y={786 + miQccShift} fontSize={7.5} fill="#000">1200 Vcc 32 A</Text>

                  {/* Wire QCC → G */}
                  <Line key={`qcc-v2-${i}`} x1={cCX} y1={770 + miQccShift} x2={cCX} y2={848 + miQccShift} stroke="#000" strokeWidth={1} />

                  {/* Cabos CC — Quadro CC → G */}
                  <Line key={`cc2-ln-${i}`} x1={cCX} y1={872 + miQccShift} x2={cCX + 12} y2={872 + miQccShift} stroke="#000" strokeWidth={0.6} />
                  <Text key={`cc2-t0-${i}`} x={cCX + 15} y={865 + miQccShift} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabos CC Fotovoltaico -</Text>
                  <Text key={`cc2-t1-${i}`} x={cCX + 15} y={873 + miQccShift} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">HEPR/XLPO 1,8 kV:</Text>
                  <Text key={`cc2-t2-${i}`} x={cCX + 15} y={881 + miQccShift} fontSize={7.5} fill="#000">Para cada string:</Text>
                  <Text key={`cc2-t3-${i}`} x={cCX + 15} y={888 + miQccShift} fontSize={7.5} fill="#000">{`1 #${caboCC}mm² (-)`}</Text>
                  <Text key={`cc2-t4-${i}`} x={cCX + 15} y={895 + miQccShift} fontSize={7.5} fill="#000">{`1 #${caboCC}mm² (+)`}</Text>
                  <Text key={`cc2-t5-${i}`} x={cCX + 15} y={903 + miQccShift} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">Cabo PE - HEPR/XLPO 1,8 kV:</Text>
                  <Text key={`cc2-t6-${i}`} x={cCX + 15} y={910 + miQccShift} fontSize={7.5} fill="#000">1 #6,0mm² (T)</Text>

                  {/* G — GERADOR */}
                  <Line key={`g-up-${i}`} x1={cCX} y1={848 + miQccShift} x2={cCX} y2={935 + miQccShift} stroke="#000" strokeWidth={1} />
                  <Circle key={`g-c-${i}`} cx={cCX} cy={971 + miQccShift} r={32} fill="white" stroke="#000" strokeWidth={1.5} />
                  <Text key={`g-t-${i}`} x={cCX} y={978 + miQccShift} fontSize={20} fontFamily="Helvetica-Bold" textAnchor="middle" fill="#000">G</Text>
                  <Line key={`g-v-${i}`} x1={cCX} y1={1003 + miQccShift} x2={cCX} y2={1017 + miQccShift} stroke="#000" strokeWidth={1.2} />
                  <PDFTerra key={`g-terra-${i}`} x={cCX} y={1017 + miQccShift} />

                  {/* Modulos — direita do G */}
                  <Line key={`mod-ln-${i}`} x1={cCX + 32} y1={971 + miQccShift} x2={cCX + 52} y2={971 + miQccShift} stroke="#000" strokeWidth={0.6} />
                  <Text key={`mod-t0-${i}`} x={cCX + 55} y={938 + miQccShift} fontSize={7.5} fontFamily="Helvetica-Bold" fill="#000">{`Modulos Fotovoltaicos${modSpec.tag ? ' ' + modSpec.tag : ''}:`}</Text>
                  <Text key={`mod-t1-${i}`} x={cCX + 55} y={948 + miQccShift} fontSize={7.5} fill="#000">Marca: {modSpec.fab}</Text>
                  <Text key={`mod-t2-${i}`} x={cCX + 55} y={957 + miQccShift} fontSize={7.5} fill="#000">Modelo: {modSpec.mod}</Text>
                  <Text key={`mod-t3-${i}`} x={cCX + 55} y={966 + miQccShift} fontSize={7.5} fill="#000">Potencia do modulo: {modSpec.pot} W</Text>
                  <Text key={`mod-t4-${i}`} x={cCX + 55} y={975 + miQccShift} fontSize={7.5} fill="#000">Tensao do modulo: {modSpec.vpmp} V</Text>
                  <Text key={`mod-t5-${i}`} x={cCX + 55} y={984 + miQccShift} fontSize={7.5} fill="#000">Corrente de saida do modulo: {modSpec.isc} A</Text>
                  <Text key={`mod-t6-${i}`} x={cCX + 55} y={993 + miQccShift} fontSize={7.5} fill="#000">Quantidade: {physicalInvModulos[i]?.qtdDescr ?? qtdDescr}</Text>
                  <Text key={`mod-t7-${i}`} x={cCX + 55} y={1002 + miQccShift} fontSize={7.5} fill="#000">Potencia total: {physicalInvModulos[i]?.kwpStr ?? potKwp} kWp</Text>
                  <Text key={`mod-t8-${i}`} x={cCX + 55} y={1011 + miQccShift} fontSize={7.5} fill="#000">{physicalInvModulos[i]?.tensaoLabel ?? tensaoLabel}: {physicalInvModulos[i]?.tensaoStr ?? tensaoStr} V</Text>
                  <Text key={`mod-t9-${i}`} x={cCX + 55} y={1020 + miQccShift} fontSize={7.5} fill="#000">{physicalInvModulos[i]?.corrLabel ?? corrLabel}: {colCorrStr} A</Text>
                </>
              );
            })}
          </>)}
          </G>
          </G>

          {/* ═══ LEGENDA ═══ — fora do <G> que translada por YSHIFT (posicao fixa,
              nao depende de DPS/Ramal de Entrada), alinhada com a linha da Rede de
              Baixa Tensao (y=28), onde comeca o diagrama, a pedido do usuario. */}
          <Rect x={legendDrawX} y={legendY} width={legendW} height={LEGEND_H} fill="white" stroke="#000" strokeWidth={1} />
          <Text x={legendDrawX + legendW / 2} y={legendY + 16} fontSize={10} fontFamily="Helvetica-Bold" textAnchor="middle" fill="#000">LEGENDA:</Text>
          {[
            'D1: Disjuntor de entrada ou geral da',
            '       unidade consumidora',
            'D2: Disjuntor de protecao do inversor',
            'D3: Disjuntor de protecao do inversor',
            'C1: Chave Seccionadora CC de',
            '       protecao do gerador',
            'D: Disjuntor de protecao da carga',
            'G: Gerador fotovoltaico',
            '25: Sincronismo',
            '27: Subtensao',
            '59: Sobretensao',
            '81 U/O: Sub/sobrefrequencia',
            'NP: Numero de polos do disjuntor',
            'YYY A: Corrente nominal',
          ].map((ln, i) => (
            <Text key={i} x={legendDrawX + 8} y={legendY + 30 + i * 13} fontSize={8.5} fill="#000">{ln}</Text>
          ))}
        </Svg>

        {sheetTier === 'A4' ? (
        /* ═══ SELO — mesma estrutura padronizada do Diagrama de Blocos
            (A4 retrato, selo full-width 175x35,7mm). ═══ */
        <View style={{ position: 'absolute', left: mm(SELO.x), top: mm(SELO.y), width: mm(SELO.w), height: mm(SELO.h), borderWidth: 0.75, borderColor: SC, flexDirection: 'row' }}>
          {/* Coluna 1: Produto / Data / Escala / Tamanho / Folha / Revisão */}
          <View style={{ width: mm(36), borderRightWidth: 0.5, borderRightColor: SC }}>
            <View style={{ height: mm(8), borderBottomWidth: 0.5, borderBottomColor: SC, justifyContent: 'center', paddingHorizontal: 3 }}>
              <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: '#5a5a5a' }}>PRODUTO</Text>
              <Text style={{ fontSize: 10, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 1 }}>GFV {potKwp} kWp</Text>
            </View>
            {([['DATA', dataDoc], ['ESCALA', 'S/ ESCALA'], ['TAMANHO', 'A4'], ['FOLHA', '1/1'], ['REVISÃO', 'R0']] as const).map(([lbl, val], i, arr) => (
              <View key={lbl} style={{ height: mm(5.54), borderBottomWidth: i < arr.length - 1 ? 0.35 : 0, borderBottomColor: SC, justifyContent: 'center', paddingHorizontal: 3 }}>
                <Text style={{ fontSize: 5.6, fontFamily: 'Helvetica-Bold', color: '#5a5a5a' }}>{lbl}</Text>
                <Text style={{ fontSize: 6.2, textAlign: 'center' }}>{val}</Text>
              </View>
            ))}
          </View>

          {/* Coluna 2: Título + Proprietário e Obra + Responsável Técnico */}
          <View style={{ width: mm(100), borderRightWidth: 0.5, borderRightColor: SC }}>
            <View style={{ height: mm(8), borderBottomWidth: 0.5, borderBottomColor: SC, justifyContent: 'center', paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: '#5a5a5a', textAlign: 'center' }}>TÍTULO</Text>
              <Text style={{ fontSize: 9, fontFamily: 'Helvetica-Bold', textAlign: 'center' }}>DIAGRAMA UNIFILAR</Text>
            </View>
            <View style={{ height: mm(14.7), borderBottomWidth: 0.35, borderBottomColor: SC, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: '#5a5a5a' }}>Proprietário e Obra:</Text>
              <Text style={{ fontSize: 6.8, textAlign: 'center', marginTop: 2 }}>Nome: {owner}</Text>
              <Text style={{ fontSize: 6.8, textAlign: 'center', marginTop: 1.6 }}>Endereço: {endereco}</Text>
              <Text style={{ fontSize: 6.8, textAlign: 'center', marginTop: 1.6 }}>Cidade: {uf ? `${cidade} - ${uf}` : cidade}</Text>
              <Text style={{ fontSize: 6.8, textAlign: 'center', marginTop: 1.6 }}>CEP: {cep}</Text>
            </View>
            <View style={{ height: mm(13), justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: '#5a5a5a' }}>Responsável Técnico:</Text>
              <Text style={{ fontSize: 7.3, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 2 }}>{respNome}</Text>
              <Text style={{ fontSize: 6.2, textAlign: 'center', marginTop: 1.6 }}>TÉCNICO EM ELETROTÉCNICA</Text>
              <Text style={{ fontSize: 6.2, textAlign: 'center', marginTop: 1.6 }}>CFT: {respCft}</Text>
            </View>
          </View>

          {/* Coluna 3: Logo da empresa */}
          <View style={{ width: mm(39), alignItems: 'center', justifyContent: 'center', padding: 3 }}>
            {pd.logo_empresa_url
              ? <Image src={pd.logo_empresa_url} style={{ width: '100%', maxHeight: mm(27), objectFit: 'contain' }} />
              : null}
          </View>
        </View>
        ) : (
        /* ═══ SELO — A2/A1 paisagem: mesma convenção do Padrão de Entrada em
            A3 paisagem (selo ocupando a metade direita da folha, mesma altura
            de 35,7mm e mesmas proporções de coluna, só escaladas pra largura
            disponível). ═══ */
        <View style={{ position: 'absolute', left: mm(SELO.x), top: mm(SELO.y), width: mm(SELO.w), height: mm(SELO.h), borderWidth: 0.75, borderColor: SC, flexDirection: 'row' }}>
          {/* Coluna 1: Produto / Data / Escala / Tamanho / Folha / Revisão */}
          <View style={{ width: mm(SELO.w * 36 / 175), borderRightWidth: 0.5, borderRightColor: SC }}>
            <View style={{ height: mm(8), borderBottomWidth: 0.5, borderBottomColor: SC, justifyContent: 'center', paddingHorizontal: 3 }}>
              <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: '#5a5a5a' }}>PRODUTO</Text>
              <Text style={{ fontSize: 10, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 1 }}>GFV {potKwp} kWp</Text>
            </View>
            {([['DATA', dataDoc], ['ESCALA', 'S/ ESCALA'], ['TAMANHO', sheetTier], ['FOLHA', '1/1'], ['REVISÃO', 'R0']] as const).map(([lbl, val], i, arr) => (
              <View key={lbl} style={{ height: mm(5.54), borderBottomWidth: i < arr.length - 1 ? 0.35 : 0, borderBottomColor: SC, justifyContent: 'center', paddingHorizontal: 3 }}>
                <Text style={{ fontSize: 5.6, fontFamily: 'Helvetica-Bold', color: '#5a5a5a' }}>{lbl}</Text>
                <Text style={{ fontSize: 6.2, textAlign: 'center' }}>{val}</Text>
              </View>
            ))}
          </View>

          {/* Coluna 2: Título + Proprietário e Obra + Responsável Técnico */}
          <View style={{ width: mm(SELO.w * 100 / 175), borderRightWidth: 0.5, borderRightColor: SC }}>
            <View style={{ height: mm(8), borderBottomWidth: 0.5, borderBottomColor: SC, justifyContent: 'center', paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: '#5a5a5a', textAlign: 'center' }}>TÍTULO</Text>
              <Text style={{ fontSize: 9, fontFamily: 'Helvetica-Bold', textAlign: 'center' }}>DIAGRAMA UNIFILAR</Text>
            </View>
            <View style={{ height: mm(14.7), borderBottomWidth: 0.35, borderBottomColor: SC, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: '#5a5a5a' }}>Proprietário e Obra:</Text>
              <Text style={{ fontSize: 6.8, textAlign: 'center', marginTop: 2 }}>Nome: {owner}</Text>
              <Text style={{ fontSize: 6.8, textAlign: 'center', marginTop: 1.6 }}>Endereço: {endereco}</Text>
              <Text style={{ fontSize: 6.8, textAlign: 'center', marginTop: 1.6 }}>Cidade: {uf ? `${cidade} - ${uf}` : cidade}</Text>
              <Text style={{ fontSize: 6.8, textAlign: 'center', marginTop: 1.6 }}>CEP: {cep}</Text>
            </View>
            <View style={{ height: mm(13), justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 }}>
              <Text style={{ fontSize: 6.5, fontFamily: 'Helvetica-Bold', color: '#5a5a5a' }}>Responsável Técnico:</Text>
              <Text style={{ fontSize: 7.3, fontFamily: 'Helvetica-Bold', textAlign: 'center', marginTop: 2 }}>{respNome}</Text>
              <Text style={{ fontSize: 6.2, textAlign: 'center', marginTop: 1.6 }}>TÉCNICO EM ELETROTÉCNICA</Text>
              <Text style={{ fontSize: 6.2, textAlign: 'center', marginTop: 1.6 }}>CFT: {respCft}</Text>
            </View>
          </View>

          {/* Coluna 3: Logo da empresa */}
          <View style={{ width: mm(SELO.w * 39 / 175), alignItems: 'center', justifyContent: 'center', padding: 3 }}>
            {pd.logo_empresa_url
              ? <Image src={pd.logo_empresa_url} style={{ width: '100%', maxHeight: mm(27), objectFit: 'contain' }} />
              : null}
          </View>
        </View>
        )}

        {/* Placa de Advertência (CPFL) — mesma técnica do logo acima (imagem fora do Svg, posição absoluta escalada) */}
        {isCPFL && placaAdvertencia && (
          <View style={{
            position: 'absolute',
            left: placaImgLeft,
            top: placaImgTop,
            width: placaImgW,
            height: placaImgH,
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <Image
              src={placaAdvertencia.imagem_url}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </View>
        )}

        {/* Placa de Advertência (CPFL/Equatorial/Energisa) — segunda ocorrência, dentro do Padrão de Entrada */}
        {hasPlacaInterna && placaAdvertencia && (
          <View style={{
            position: 'absolute',
            left: placaImg2Left,
            top: placaImg2Top,
            width: placaImg2W,
            height: placaImg2H,
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <Image
              src={placaAdvertencia.imagem_url}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </View>
        )}
        </View>
      </Page>
    </Document>
  );
}
