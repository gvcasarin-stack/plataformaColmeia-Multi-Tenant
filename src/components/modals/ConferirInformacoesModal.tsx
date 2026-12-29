'use client';

import { Fragment, useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup, SelectLabel } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';
import {
  CheckCircle2, AlertCircle, MinusCircle, Save, X,
  User, CreditCard, MapPin, Factory, Zap, Plug, Info,
  Package, Settings, Building, Upload, ImageIcon, FolderArchive, Calendar,
  ClipboardList, Search, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp,
  HelpCircle, Eye, EyeOff, ArrowRight, Copy, CloudUpload, Check, Loader2
} from 'lucide-react';
import { toast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { EquipamentoListEditor } from './EquipamentoListEditor';
import { RelacaoCargasEditor } from './RelacaoCargasEditor';
import { LevantamentoCargaEditor, CARGA_LEVANTAMENTO_TEMPLATE, type CargaRow } from './LevantamentoCargaEditor';
import { getAllModulos, getAllInversores, parseStringsModulos, getAllCargas, isModuloPreenchido, isInversorPreenchido } from '@/lib/utils/equipmentParser';
import type { ModuloItem, InversorItem, InversorUnitConfig, CargaItem } from '@/lib/utils/equipmentParser';
import { validarEmail, validarCEP, validarTelefone, validarCPForCNPJ } from '@/lib/utils/validators';
import { buscarEnderecoPorCEP } from '@/lib/utils/cep';
import { DISTRIBUIDORAS } from '@/lib/constants/distribuidoras';
import { SearchableSelect } from '@/components/ui/searchable-select';

const ESTADOS_BR = [
  { value: 'AC', label: 'Acre (AC)' },
  { value: 'AL', label: 'Alagoas (AL)' },
  { value: 'AP', label: 'Amapá (AP)' },
  { value: 'AM', label: 'Amazonas (AM)' },
  { value: 'BA', label: 'Bahia (BA)' },
  { value: 'CE', label: 'Ceará (CE)' },
  { value: 'DF', label: 'Distrito Federal (DF)' },
  { value: 'ES', label: 'Espírito Santo (ES)' },
  { value: 'GO', label: 'Goiás (GO)' },
  { value: 'MA', label: 'Maranhão (MA)' },
  { value: 'MT', label: 'Mato Grosso (MT)' },
  { value: 'MS', label: 'Mato Grosso do Sul (MS)' },
  { value: 'MG', label: 'Minas Gerais (MG)' },
  { value: 'PA', label: 'Pará (PA)' },
  { value: 'PB', label: 'Paraíba (PB)' },
  { value: 'PR', label: 'Paraná (PR)' },
  { value: 'PE', label: 'Pernambuco (PE)' },
  { value: 'PI', label: 'Piauí (PI)' },
  { value: 'RJ', label: 'Rio de Janeiro (RJ)' },
  { value: 'RN', label: 'Rio Grande do Norte (RN)' },
  { value: 'RS', label: 'Rio Grande do Sul (RS)' },
  { value: 'RO', label: 'Rondônia (RO)' },
  { value: 'RR', label: 'Roraima (RR)' },
  { value: 'SC', label: 'Santa Catarina (SC)' },
  { value: 'SP', label: 'São Paulo (SP)' },
  { value: 'SE', label: 'Sergipe (SE)' },
  { value: 'TO', label: 'Tocantins (TO)' },
];

// Estados onde a Energisa opera — usado para restringir o seletor de Estado
// quando a Distribuidora do projeto for Energisa, evitando mostrar estados
// irrelevantes para essa distribuidora.
const ESTADOS_ENERGISA = ['AC', 'MG', 'MS', 'MT', 'PB', 'PR', 'RJ', 'RO', 'SP', 'SE', 'TO'];

type FieldType = 'text' | 'number' | 'select' | 'select_or_custom' | 'date' | 'image' | 'acervo_select' | 'default_with_custom' | 'strings_config' | 'cpfl_padrao_select' | 'logo_picker';

interface FieldDef {
  key: string;
  label: string;
  icon?: React.ReactNode;
  type: FieldType;
  required: boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  suffix?: string;
  group: string;
  acervoCategoria?: string;
  defaultValue?: string | ((fields: Record<string, any>) => string);
  onlyForDistribuidoras?: string[];
  hideForDistribuidoras?: string[];
  span2?: boolean;
  help?: string;
  validate?: 'cep' | 'cpf' | 'email' | 'phone';
}

// Documentos aos quais cada grupo de campos está associado, usado no filtro por documento.
const GROUP_DOCS: Record<string, string[]> = {
  'Dados do Cliente': ['memorial', 'unifilar', 'acesso'],
  'Responsável Legal': ['memorial', 'acesso'],
  'Dados do Projeto': ['memorial', 'unifilar', 'acesso'],
  'Responsável Técnico': ['memorial', 'unifilar', 'acesso'],
  'Módulos Fotovoltaicos': ['memorial', 'unifilar'],
  'Inversores Fotovoltaicos': ['memorial', 'unifilar'],
  'Padrão de Entrada': ['unifilar', 'acesso'],
  'Dados da Unidade Consumidora': ['acesso'],
  'Coordenadas UTM (Padrão de Entrada)': ['planta', 'acesso'],
  'Planta de Situação': ['planta'],
  'Dimensionamento dos Cabos CC': ['unifilar'],
  'Energisa GD': ['energisa-gd'],
  'Logo nas Pranchas': ['unifilar', 'planta'],
};

const DOC_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: 'memorial', label: 'Memorial Descritivo' },
  { value: 'unifilar', label: 'Diagrama Unifilar' },
  { value: 'planta', label: 'Planta de Situação' },
  { value: 'acesso', label: 'Acesso à Rede' },
  { value: 'energisa-gd', label: 'Formulário GD Energisa' },
];

// Cabos CC fotovoltaicos são sempre HEPR/XLPO 1,8 kV (não há mais escolha de
// material de isolação nesta seção).
const CABO_CC_ISOLACAO_FIXO = 'Cabos CC Fotovoltaico - Cobre HEPR/XLPO 1,8 kV';

const AGRUPAMENTO_OPTIONS = [
  { value: '1', label: '1 (sem agrupamento)' },
  { value: '0,8', label: '0,8 (2 circuitos agrupados)' },
  { value: '0,7', label: '0,7 (3 circuitos)' },
  { value: '0,65', label: '0,65 (4 circuitos)' },
  { value: '0,6', label: '0,6 (5 circuitos)' },
  { value: '0,57', label: '0,57 (6 circuitos)' },
  { value: '0,54', label: '0,54 (7 circuitos)' },
  { value: '0,52', label: '0,52 (8 circuitos)' },
  { value: '0,5', label: '0,5 (de 9 a 11 circuitos)' },
  { value: '0,45', label: '0,45 (de 12 a 15 circuitos)' },
  { value: '0,41', label: '0,41 (de 16 a 19 circuitos)' },
  { value: '0,38', label: '0,38 (>= 20 circuitos)' },
];

// Tabela C.1 (NBR 5410) — Capacidade de condução de corrente (A) para cabos CC
// instalados ao livre, Método C1, temperatura ambiente de 20ºC, condutor a 90ºC.
// Índices do array = modo 1 a 4 (arranjo dos cabos unipolares), na ordem em que
// aparecem no seletor "Arranjo dos Cabos Unipolares — Método C1".
const TABELA_CAPACIDADE_C1_20C: Record<string, { protegido: number[]; exposto: number[] }> = {
  '1,5': { protegido: [29, 28, 33, 29], exposto: [26, 25, 30, 26] },
  '2,5': { protegido: [39, 38, 44, 39], exposto: [35, 34, 41, 35] },
  '4,00': { protegido: [51, 51, 58, 52], exposto: [46, 45, 54, 46] },
  '6,00': { protegido: [65, 65, 74, 66], exposto: [58, 57, 69, 59] },
  '10,00': { protegido: [91, 90, 104, 93], exposto: [80, 80, 95, 82] },
  '16,00': { protegido: [120, 120, 137, 124], exposto: [106, 106, 125, 110] },
  '25,00': { protegido: [160, 161, 182, 166], exposto: [139, 140, 165, 146] },
  '35,00': { protegido: [199, 201, 226, 208], exposto: [172, 174, 205, 183] },
  '50,00': { protegido: [251, 254, 285, 264], exposto: [215, 219, 256, 231] },
  '70,00': { protegido: [313, 318, 356, 330], exposto: [267, 273, 319, 288] },
  '95,00': { protegido: [376, 383, 428, 399], exposto: [319, 327, 382, 347] },
  '120,00': { protegido: [441, 450, 502, 470], exposto: [373, 383, 447, 408] },
  '150,00': { protegido: [508, 518, 577, 543], exposto: [426, 440, 512, 470] },
  '185,00': { protegido: [580, 592, 657, 621], exposto: [483, 499, 580, 535] },
  '240,00': { protegido: [694, 710, 787, 746], exposto: [575, 595, 692, 641] },
  '300,00': { protegido: [802, 821, 910, 864], exposto: [662, 685, 797, 741] },
  '400,00': { protegido: [965, 987, 1093, 1042], exposto: [790, 819, 953, 890] },
};

// Tabela C.2 (NBR 5410) — mesmo Método C1, temperatura ambiente de 30ºC,
// condutor a 90ºC. Mesma estrutura e mesma ordem de modo 1 a 4 da Tabela C.1.
const TABELA_CAPACIDADE_C1_30C: Record<string, { protegido: number[]; exposto: number[] }> = {
  '1,5': { protegido: [26, 26, 30, 26], exposto: [23, 22, 27, 23] },
  '2,5': { protegido: [35, 35, 40, 35], exposto: [31, 30, 36, 31] },
  '4,00': { protegido: [47, 46, 53, 47], exposto: [41, 40, 48, 41] },
  '6,00': { protegido: [60, 59, 68, 60], exposto: [51, 51, 61, 52] },
  '10,00': { protegido: [83, 82, 95, 84], exposto: [71, 71, 85, 73] },
  '16,00': { protegido: [110, 110, 125, 113], exposto: [93, 93, 112, 97] },
  '25,00': { protegido: [146, 147, 166, 151], exposto: [123, 124, 147, 129] },
  '35,00': { protegido: [181, 183, 207, 189], exposto: [151, 153, 182, 161] },
  '50,00': { protegido: [229, 232, 260, 240], exposto: [189, 193, 228, 204] },
  '70,00': { protegido: [285, 290, 325, 301], exposto: [234, 239, 283, 254] },
  '95,00': { protegido: [343, 349, 390, 364], exposto: [279, 287, 339, 306] },
  '120,00': { protegido: [402, 410, 458, 428], exposto: [325, 335, 396, 359] },
  '150,00': { protegido: [463, 473, 527, 495], exposto: [371, 384, 453, 413] },
  '185,00': { protegido: [528, 540, 600, 566], exposto: [420, 435, 513, 470] },
  '240,00': { protegido: [633, 647, 719, 681], exposto: [499, 518, 612, 563] },
  '300,00': { protegido: [732, 749, 831, 789], exposto: [573, 596, 705, 650] },
  '400,00': { protegido: [880, 901, 998, 952], exposto: [682, 710, 842, 780] },
};

// Tabela C.3 (NBR 5410) — mesmo Método C1, temperatura ambiente de 40ºC,
// condutor a 90ºC. Mesma estrutura e mesma ordem de modo 1 a 4 da Tabela C.1.
const TABELA_CAPACIDADE_C1_40C: Record<string, { protegido: number[]; exposto: number[] }> = {
  '1,5': { protegido: [24, 23, 27, 23], exposto: [20, 19, 24, 20] },
  '2,5': { protegido: [32, 31, 36, 32], exposto: [26, 26, 32, 26] },
  '4,00': { protegido: [42, 41, 48, 42], exposto: [35, 34, 42, 35] },
  '6,00': { protegido: [53, 53, 61, 54], exposto: [44, 43, 53, 45] },
  '10,00': { protegido: [74, 74, 85, 76], exposto: [61, 60, 74, 62] },
  '16,00': { protegido: [98, 98, 112, 101], exposto: [79, 79, 97, 83] },
  '25,00': { protegido: [131, 131, 149, 136], exposto: [104, 105, 127, 110] },
  '35,00': { protegido: [163, 164, 185, 170], exposto: [128, 130, 157, 137] },
  '50,00': { protegido: [205, 208, 233, 215], exposto: [159, 163, 197, 173] },
  '70,00': { protegido: [255, 259, 291, 270], exposto: [196, 201, 244, 216] },
  '95,00': { protegido: [307, 313, 350, 326], exposto: [233, 241, 291, 259] },
  '120,00': { protegido: [360, 367, 411, 384], exposto: [271, 281, 340, 304] },
  '150,00': { protegido: [415, 424, 473, 444], exposto: [308, 321, 388, 349] },
  '185,00': { protegido: [474, 484, 539, 508], exposto: [347, 363, 439, 397] },
  '240,00': { protegido: [568, 581, 645, 611], exposto: [411, 431, 523, 475] },
  '300,00': { protegido: [656, 671, 746, 708], exposto: [471, 494, 601, 547] },
  '400,00': { protegido: [790, 808, 897, 854], exposto: [558, 586, 716, 656] },
};

// Tabela C.4 (NBR 5410) — mesmo Método C1, temperatura ambiente de 50ºC,
// condutor a 90ºC. Mesma estrutura e mesma ordem de modo 1 a 4 da Tabela C.1.
const TABELA_CAPACIDADE_C1_50C: Record<string, { protegido: number[]; exposto: number[] }> = {
  '1,5': { protegido: [21, 20, 23, 20], exposto: [16, 16, 20, 16] },
  '2,5': { protegido: [28, 27, 32, 28], exposto: [22, 21, 27, 21] },
  '4,00': { protegido: [37, 36, 42, 37], exposto: [28, 27, 35, 28] },
  '6,00': { protegido: [47, 46, 53, 47], exposto: [36, 35, 44, 36] },
  '10,00': { protegido: [65, 64, 74, 66], exposto: [49, 48, 61, 50] },
  '16,00': { protegido: [86, 86, 98, 88], exposto: [63, 63, 80, 67] },
  '25,00': { protegido: [114, 115, 130, 118], exposto: [82, 83, 105, 88] },
  '35,00': { protegido: [142, 143, 162, 148], exposto: [100, 102, 129, 109] },
  '50,00': { protegido: [179, 181, 204, 188], exposto: [123, 127, 160, 137] },
  '70,00': { protegido: [223, 227, 255, 236], exposto: [151, 156, 198, 171] },
  '95,00': { protegido: [268, 273, 307, 285], exposto: [178, 186, 236, 205] },
  '120,00': { protegido: [315, 321, 360, 336], exposto: [205, 216, 274, 239] },
  '150,00': { protegido: [363, 371, 414, 389], exposto: [232, 245, 313, 274] },
  '185,00': { protegido: [414, 424, 472, 445], exposto: [259, 275, 352, 310] },
  '240,00': { protegido: [497, 508, 565, 535], exposto: [303, 324, 418, 370] },
  '300,00': { protegido: [574, 588, 654, 620], exposto: [344, 369, 479, 425] },
  '400,00': { protegido: [691, 708, 786, 749], exposto: [402, 433, 568, 506] },
};

// Tabelas de capacidade de corrente disponíveis para o Método C1, por
// temperatura ambiente — agora cobre 20ºC (Tabela C.1), 30ºC (Tabela C.2),
// 40ºC (Tabela C.3) e 50ºC (Tabela C.4); as demais temperaturas do seletor
// não têm tabela e por isso são ocultadas (ver filtro de opções mais abaixo).
const TABELAS_CAPACIDADE_C1: Record<string, Record<string, { protegido: number[]; exposto: number[] }>> = {
  '20': TABELA_CAPACIDADE_C1_20C,
  '30': TABELA_CAPACIDADE_C1_30C,
  '40': TABELA_CAPACIDADE_C1_40C,
  '50': TABELA_CAPACIDADE_C1_50C,
};

// Deduz automaticamente a Capacidade de Corrente Básica (A) do cabo CC quando
// Método de Instalação = C1, a Temperatura Ambiente tiver tabela disponível
// (20ºC, 30ºC ou 40ºC) e Seção + Arranjo (que já inclui a exposição ao sol)
// estiverem selecionados. Fora dessas condições retorna '' e o campo
// permanece em preenchimento manual normal.
function getCapacidadeCorrenteC1(fields: Record<string, any>): string {
  if (fields.cabo_cc_metodo_instalacao !== 'C1') return '';
  const tabela = TABELAS_CAPACIDADE_C1[String(fields.cabo_cc_fator_temperatura || '')];
  if (!tabela) return '';
  const arranjo = String(fields.cabo_cc_metodo_instalacao_arranjo || '');
  const match = arranjo.match(/^([1-4])_(protegido|exposto)$/);
  if (!match) return '';
  const modoIdx = parseInt(match[1], 10) - 1;
  const exposicao = match[2] as 'protegido' | 'exposto';
  const row = tabela[String(fields.cabo_cc_secao_mm2 || '')];
  if (!row) return '';
  const val = row[exposicao][modoIdx];
  return val === undefined ? '' : String(val);
}

// Tabela C.6 (NBR 5410) — Capacidade de condução de corrente (A) para cabos CC
// diretamente enterrados, Método C2, temperatura ambiente de 20ºC, condutor
// a 90ºC. Índice interno = profundidade de instalação (0,5m a 1,00m), na
// mesma notação do seletor "Profundidade — Método C2".
const TABELA_CAPACIDADE_C2_20C: Record<string, Record<string, number>> = {
  '1,5': { '0,5': 27, '0,6': 27, '0,7': 26, '0,8': 26, '0,9': 26, '1,00': 26 },
  '2,5': { '0,5': 35, '0,6': 35, '0,7': 35, '0,8': 34, '0,9': 34, '1,00': 34 },
  '4,00': { '0,5': 46, '0,6': 45, '0,7': 45, '0,8': 44, '0,9': 44, '1,00': 43 },
  '6,00': { '0,5': 57, '0,6': 56, '0,7': 55, '0,8': 55, '0,9': 54, '1,00': 54 },
  '10,00': { '0,5': 77, '0,6': 75, '0,7': 75, '0,8': 74, '0,9': 73, '1,00': 73 },
  '16,00': { '0,5': 98, '0,6': 96, '0,7': 95, '0,8': 94, '0,9': 93, '1,00': 93 },
  '25,00': { '0,5': 125, '0,6': 123, '0,7': 121, '0,8': 120, '0,9': 119, '1,00': 118 },
  '35,00': { '0,5': 150, '0,6': 148, '0,7': 146, '0,8': 144, '0,9': 143, '1,00': 142 },
  '50,00': { '0,5': 183, '0,6': 180, '0,7': 178, '0,8': 176, '0,9': 174, '1,00': 172 },
  '70,00': { '0,5': 222, '0,6': 218, '0,7': 215, '0,8': 212, '0,9': 210, '1,00': 208 },
  '95,00': { '0,5': 259, '0,6': 254, '0,7': 250, '0,8': 247, '0,9': 244, '1,00': 242 },
  '120,00': { '0,5': 296, '0,6': 291, '0,7': 287, '0,8': 283, '0,9': 280, '1,00': 277 },
  '150,00': { '0,5': 334, '0,6': 328, '0,7': 323, '0,8': 319, '0,9': 315, '1,00': 312 },
  '185,00': { '0,5': 374, '0,6': 366, '0,7': 361, '0,8': 356, '0,9': 352, '1,00': 348 },
  '240,00': { '0,5': 436, '0,6': 427, '0,7': 420, '0,8': 415, '0,9': 410, '1,00': 405 },
  '300,00': { '0,5': 493, '0,6': 483, '0,7': 475, '0,8': 469, '0,9': 463, '1,00': 458 },
  '400,00': { '0,5': 577, '0,6': 565, '0,7': 555, '0,8': 547, '0,9': 540, '1,00': 534 },
};

// Tabela C.7 (NBR 5410) — mesmo Método C2, temperatura ambiente de 30ºC,
// condutor a 90ºC. Mesma estrutura e mesma notação de profundidade da
// Tabela C.6.
const TABELA_CAPACIDADE_C2_30C: Record<string, Record<string, number>> = {
  '1,5': { '0,5': 25, '0,6': 25, '0,7': 24, '0,8': 24, '0,9': 24, '1,00': 24 },
  '2,5': { '0,5': 33, '0,6': 32, '0,7': 32, '0,8': 32, '0,9': 31, '1,00': 31 },
  '4,00': { '0,5': 42, '0,6': 42, '0,7': 41, '0,8': 41, '0,9': 41, '1,00': 40 },
  '6,00': { '0,5': 53, '0,6': 52, '0,7': 51, '0,8': 51, '0,9': 50, '1,00': 50 },
  '10,00': { '0,5': 71, '0,6': 70, '0,7': 69, '0,8': 68, '0,9': 68, '1,00': 67 },
  '16,00': { '0,5': 91, '0,6': 89, '0,7': 88, '0,8': 87, '0,9': 86, '1,00': 86 },
  '25,00': { '0,5': 115, '0,6': 114, '0,7': 112, '0,8': 111, '0,9': 110, '1,00': 109 },
  '35,00': { '0,5': 139, '0,6': 137, '0,7': 135, '0,8': 133, '0,9': 132, '1,00': 131 },
  '50,00': { '0,5': 170, '0,6': 167, '0,7': 164, '0,8': 163, '0,9': 161, '1,00': 159 },
  '70,00': { '0,5': 205, '0,6': 202, '0,7': 199, '0,8': 196, '0,9': 194, '1,00': 193 },
  '95,00': { '0,5': 240, '0,6': 235, '0,7': 232, '0,8': 229, '0,9': 226, '1,00': 224 },
  '120,00': { '0,5': 274, '0,6': 269, '0,7': 265, '0,8': 262, '0,9': 259, '1,00': 256 },
  '150,00': { '0,5': 309, '0,6': 303, '0,7': 299, '0,8': 295, '0,9': 292, '1,00': 289 },
  '185,00': { '0,5': 346, '0,6': 339, '0,7': 334, '0,8': 329, '0,9': 326, '1,00': 322 },
  '240,00': { '0,5': 404, '0,6': 396, '0,7': 389, '0,8': 384, '0,9': 379, '1,00': 375 },
  '300,00': { '0,5': 457, '0,6': 447, '0,7': 440, '0,8': 434, '0,9': 429, '1,00': 424 },
  '400,00': { '0,5': 534, '0,6': 523, '0,7': 514, '0,8': 506, '0,9': 500, '1,00': 495 },
};

// Tabela C.8 (NBR 5410) — mesmo Método C2, temperatura ambiente de 40ºC,
// condutor a 90ºC. Mesma estrutura e mesma notação de profundidade da
// Tabela C.6.
const TABELA_CAPACIDADE_C2_40C: Record<string, Record<string, number>> = {
  '1,5': { '0,5': 23, '0,6': 22, '0,7': 22, '0,8': 22, '0,9': 22, '1,00': 22 },
  '2,5': { '0,5': 30, '0,6': 29, '0,7': 29, '0,8': 29, '0,9': 29, '1,00': 28 },
  '4,00': { '0,5': 39, '0,6': 38, '0,7': 38, '0,8': 37, '0,9': 37, '1,00': 37 },
  '6,00': { '0,5': 48, '0,6': 47, '0,7': 47, '0,8': 46, '0,9': 46, '1,00': 46 },
  '10,00': { '0,5': 65, '0,6': 64, '0,7': 63, '0,8': 62, '0,9': 62, '1,00': 61 },
  '16,00': { '0,5': 83, '0,6': 81, '0,7': 80, '0,8': 80, '0,9': 79, '1,00': 78 },
  '25,00': { '0,5': 105, '0,6': 104, '0,7': 102, '0,8': 101, '0,9': 100, '1,00': 99 },
  '35,00': { '0,5': 127, '0,6': 125, '0,7': 123, '0,8': 122, '0,9': 121, '1,00': 120 },
  '50,00': { '0,5': 155, '0,6': 152, '0,7': 150, '0,8': 148, '0,9': 147, '1,00': 146 },
  '70,00': { '0,5': 187, '0,6': 184, '0,7': 181, '0,8': 179, '0,9': 177, '1,00': 176 },
  '95,00': { '0,5': 219, '0,6': 215, '0,7': 212, '0,8': 209, '0,9': 207, '1,00': 205 },
  '120,00': { '0,5': 251, '0,6': 246, '0,7': 242, '0,8': 239, '0,9': 236, '1,00': 234 },
  '150,00': { '0,5': 282, '0,6': 277, '0,7': 273, '0,8': 269, '0,9': 266, '1,00': 264 },
  '185,00': { '0,5': 316, '0,6': 310, '0,7': 305, '0,8': 301, '0,9': 297, '1,00': 294 },
  '240,00': { '0,5': 368, '0,6': 361, '0,7': 355, '0,8': 350, '0,9': 346, '1,00': 343 },
  '300,00': { '0,5': 417, '0,6': 408, '0,7': 402, '0,8': 396, '0,9': 391, '1,00': 387 },
  '400,00': { '0,5': 488, '0,6': 477, '0,7': 469, '0,8': 462, '0,9': 457, '1,00': 452 },
};

// Tabelas de capacidade de corrente disponíveis para o Método C2, por
// temperatura ambiente. Por enquanto só existem 20ºC (Tabela C.6), 30ºC
// (Tabela C.7) e 40ºC (Tabela C.8); para as demais temperaturas o campo
// de Capacidade de Corrente Básica continua editável manualmente.
const TABELAS_CAPACIDADE_C2: Record<string, Record<string, Record<string, number>>> = {
  '20': TABELA_CAPACIDADE_C2_20C,
  '30': TABELA_CAPACIDADE_C2_30C,
  '40': TABELA_CAPACIDADE_C2_40C,
};

// Deduz automaticamente a Capacidade de Corrente Básica (A) do cabo CC quando
// Método de Instalação = C2, a Temperatura Ambiente tiver tabela disponível
// (por enquanto só 20ºC) e Seção + Profundidade estiverem selecionadas. Fora
// dessas condições retorna '' e o campo permanece em preenchimento manual.
function getCapacidadeCorrenteC2(fields: Record<string, any>): string {
  if (fields.cabo_cc_metodo_instalacao !== 'C2') return '';
  const tabela = TABELAS_CAPACIDADE_C2[String(fields.cabo_cc_fator_temperatura || '')];
  if (!tabela) return '';
  const profundidade = String(fields.cabo_cc_metodo_instalacao_profundidade || '');
  if (!profundidade) return '';
  const row = tabela[String(fields.cabo_cc_secao_mm2 || '')];
  if (!row) return '';
  const val = row[profundidade];
  return val === undefined ? '' : String(val);
}

// Tabela C.9 (NBR 5410) — Capacidade de condução de corrente (A) para cabos
// CC em eletroduto diretamente enterrado, Método C3, condutor a 90ºC. Já
// cobre as 3 temperaturas ambiente disponíveis para o Método C3 (20ºC, 30ºC
// e 40ºC) numa única tabela — por isso o seletor "CC — Temperatura
// Ambiente" mostra somente essas 3 opções quando o Método C3 é selecionado.
const TABELA_CAPACIDADE_C3: Record<string, Record<string, number>> = {
  '1,5': { '20': 22, '30': 20, '40': 19 },
  '2,5': { '20': 29, '30': 27, '40': 24 },
  '4,00': { '20': 37, '30': 34, '40': 31 },
  '6,00': { '20': 46, '30': 42, '40': 39 },
  '10,00': { '20': 62, '30': 58, '40': 53 },
  '16,00': { '20': 79, '30': 74, '40': 67 },
  '25,00': { '20': 102, '30': 94, '40': 86 },
  '35,00': { '20': 124, '30': 115, '40': 105 },
  '50,00': { '20': 151, '30': 140, '40': 128 },
  '70,00': { '20': 186, '30': 172, '40': 157 },
  '95,00': { '20': 217, '30': 201, '40': 183 },
  '120,00': { '20': 250, '30': 232, '40': 212 },
  '150,00': { '20': 287, '30': 266, '40': 243 },
  '185,00': { '20': 321, '30': 297, '40': 271 },
  '240,00': { '20': 380, '30': 352, '40': 321 },
  '300,00': { '20': 429, '30': 397, '40': 362 },
  '400,00': { '20': 503, '30': 466, '40': 425 },
};

// Deduz automaticamente a Capacidade de Corrente Básica (A) do cabo CC quando
// Método de Instalação = C3, a Temperatura Ambiente for 20ºC, 30ºC ou 40ºC
// (únicas tabeladas) e a Seção estiver selecionada. Fora dessas condições
// retorna '' e o campo permanece em preenchimento manual.
function getCapacidadeCorrenteC3(fields: Record<string, any>): string {
  if (fields.cabo_cc_metodo_instalacao !== 'C3') return '';
  const temperatura = String(fields.cabo_cc_fator_temperatura || '');
  if (!['20', '30', '40'].includes(temperatura)) return '';
  const row = TABELA_CAPACIDADE_C3[String(fields.cabo_cc_secao_mm2 || '')];
  if (!row) return '';
  const val = row[temperatura];
  return val === undefined ? '' : String(val);
}

// Ponto único usado pelo campo "CC — Capacidade de Corrente Básica (A)":
// despacha para a dedução do Método C1, C2 ou C3 conforme o método
// selecionado. Para qualquer outro método (ou combinação ainda não
// tabelada) retorna '' e o campo permanece em preenchimento manual normal.
function getCapacidadeCorrenteBasica(fields: Record<string, any>): string {
  if (fields.cabo_cc_metodo_instalacao === 'C1') return getCapacidadeCorrenteC1(fields);
  if (fields.cabo_cc_metodo_instalacao === 'C2') return getCapacidadeCorrenteC2(fields);
  if (fields.cabo_cc_metodo_instalacao === 'C3') return getCapacidadeCorrenteC3(fields);
  return '';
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

// Ponto único usado pelo campo "Nº de Hastes (Aterramento)" (Energisa GD):
// monofásico/bifásico usam 1 haste, trifásico usa 3. Para qualquer outro
// valor (inclusive vazio) retorna '' e o campo permanece em branco.
function getNumeroHastesEnergisa(fields: Record<string, any>): string {
  if (fields.tipo_conexao === 'Trifásico') return '3';
  if (fields.tipo_conexao === 'Monofásico' || fields.tipo_conexao === 'Bifásico') return '1';
  return '';
}

const CPFL_PADRAO_127_220 = [
  { value: 'A1', label: 'A1 - GED 13 (Tab. 1A)' },
  { value: 'A2', label: 'A2 - GED 13 (Tab. 1A)' },
  { value: 'B1', label: 'B1 – GED 13 (Tab. 1A)' },
  { value: 'B2', label: 'B2 - GED 13 (Tab. 1A)' },
  { value: 'C1', label: 'C1 - GED 13 (Tab. 1A)' },
  { value: 'C2', label: 'C2 - GED 13 (Tab. 1A)' },
  { value: 'C3', label: 'C3 - GED 13 (Tab. 1A)' },
  { value: 'C4', label: 'C4 - GED 13 (Tab. 1A)' },
  { value: 'C5', label: 'C5 - GED 13 (Tab. 1A)' },
  { value: 'C6', label: 'C6 - GED 13 (Tab. 1A)' },
];

const CPFL_PADRAO_220_380 = [
  { value: 'A3', label: 'A3 - GED 13 (Tab. 1B)' },
  { value: 'A4', label: 'A4 - GED 13 (Tab. 1B)' },
  { value: 'B3', label: 'B3 – GED 13 (Tab. 1B)' },
  { value: 'C7',  label: 'C7  - GED 13 (Tab. 1B)' },
  { value: 'C8',  label: 'C8  - GED 13 (Tab. 1B)' },
  { value: 'C9',  label: 'C9  - GED 13 (Tab. 1B)' },
  { value: 'C10', label: 'C10 - GED 13 (Tab. 1B)' },
  { value: 'C11', label: 'C11 - GED 13 (Tab. 1B)' },
];

const CPFL_PADRAO_FASES: Record<string, string> = {
  A1: 'MONOFÁSICO', A2: 'MONOFÁSICO', A3: 'MONOFÁSICO', A4: 'MONOFÁSICO',
  B1: 'BIFÁSICO',   B2: 'BIFÁSICO',   B3: 'BIFÁSICO',
  C1: 'TRIFÁSICO',  C2: 'TRIFÁSICO',  C3: 'TRIFÁSICO',
  C4: 'TRIFÁSICO',  C5: 'TRIFÁSICO',  C6: 'TRIFÁSICO',
  C7: 'TRIFÁSICO',  C8: 'TRIFÁSICO',  C9: 'TRIFÁSICO',
  C10: 'TRIFÁSICO', C11: 'TRIFÁSICO',
};

const CPFL_PADRAO_CABOS: Record<string, string> = {
  A1: '6 mm²',  A2: '16 mm²',
  A3: '6 mm²',  A4: '16 mm²',
  B1: '16 mm²', B2: '25 mm²',
  B3: '16 mm²',
  C1: '16 mm²', C2: '25 mm²', C3: '35 mm²',
  C4: '50 mm²', C5: '70 mm²', C6: '95 mm²',
  C7: '10 mm²', C8: '16 mm²', C9: '25 mm²',
  C10: '35 mm²', C11: '50 mm²',
};

const FIELD_DEFINITIONS: FieldDef[] = [
  // Dados do Cliente
  { key: 'nomeClienteFinal', label: 'Nome do Cliente Final', icon: <User className="h-3.5 w-3.5" />, type: 'text', required: true, group: 'Dados do Cliente' },
  { key: 'cpf_cnpj_cliente_final', label: 'CPF/CNPJ', icon: <CreditCard className="h-3.5 w-3.5" />, type: 'text', required: true, group: 'Dados do Cliente', validate: 'cpf' },
  { key: 'endereco_local', label: 'Endereço', icon: <MapPin className="h-3.5 w-3.5" />, type: 'text', required: true, group: 'Dados do Cliente', span2: true },
  { key: 'numero_endereco_cliente', label: 'Número do Endereço', icon: <MapPin className="h-3.5 w-3.5" />, type: 'text', required: false, placeholder: 'Ex: 0', group: 'Dados do Cliente' },
  { key: 'bairro_cliente', label: 'Bairro', icon: <MapPin className="h-3.5 w-3.5" />, type: 'text', required: false, group: 'Dados do Cliente' },
  { key: 'client_city', label: 'Cidade', icon: <MapPin className="h-3.5 w-3.5" />, type: 'text', required: true, group: 'Dados do Cliente' },
  { key: 'client_state', label: 'Estado', icon: <MapPin className="h-3.5 w-3.5" />, type: 'select', required: true, options: ESTADOS_BR, group: 'Dados do Cliente' },
  { key: 'cliente_cep', label: 'CEP', icon: <MapPin className="h-3.5 w-3.5" />, type: 'text', required: true, placeholder: 'Ex: 65580-000', group: 'Dados do Cliente', validate: 'cep', help: 'Ao sair do campo, buscamos automaticamente a cidade e o estado (ViaCEP) se estiverem vazios.' },
  { key: 'cliente_email', label: 'E-mail do Cliente', icon: <User className="h-3.5 w-3.5" />, type: 'text', required: true, group: 'Dados do Cliente', validate: 'email' },
  { key: 'cliente_celular', label: 'Celular do Cliente', type: 'text', required: true, placeholder: 'Ex: (48) 9 9900-0387', group: 'Dados do Cliente', validate: 'phone' },
  { key: 'cliente_telefone_fixo', label: 'Telefone Fixo do Cliente', type: 'text', required: false, group: 'Dados do Cliente', validate: 'phone' },

  // Energisa GD — pacote de 6 folhas (Formulário de Orçamento de Conexão, Relação de Carga,
  // Checklist, Memorial Descritivo, Ajustes de Proteções, Diagrama Unifilar)
  { key: 'numero_fases', label: 'N° de Fases', type: 'select', required: false, options: [{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }], group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'fator_potencia_padrao_entrada', label: 'Fator de potência do padrão de entrada', type: 'text', required: false, group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'cabos_por_fase', label: 'Cabos por Fase', type: 'text', required: false, defaultValue: '1', group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'dps_ca_ka', label: 'DPS CA (kA)', type: 'text', required: false, group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'dps_cc_ka', label: 'DPS CC (kA)', type: 'text', required: false, group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'disjuntor_cc_corrente_a', label: 'Disjuntor CC (A)', type: 'text', required: false, group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'potencia_trafo', label: 'Potência Trafo', type: 'text', required: false, group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'numero_hastes', label: 'Nº de Hastes (Aterramento)', type: 'default_with_custom', required: false, defaultValue: getNumeroHastesEnergisa, help: 'Preenchido automaticamente a partir do Tipo de Conexão (Padrão de Entrada): Monofásico/Bifásico = 1 haste, Trifásico = 3 hastes.', group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'material_poste_padrao', label: 'Material do Poste do Padrão', type: 'select', required: false, options: [{ value: 'Aço Galvanizado', label: 'Aço Galvanizado' }, { value: 'Concreto', label: 'Concreto' }], group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'necessita_autotrafo', label: 'Necessita de Autotrafo ou Transformador de Acoplamento?', type: 'select', required: false, options: [{ value: 'SIM', label: 'Sim' }, { value: 'NÃO', label: 'Não' }], group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'potencia_autotrafo', label: 'Potência do Autotrafo', type: 'text', required: false, group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'atendimento_trafo_exclusivo', label: 'Atendimento com Trafo Exclusivo (Grupo A e Rurais)?', type: 'select', required: false, options: [{ value: 'SIM', label: 'Sim' }, { value: 'NÃO', label: 'Não' }], group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'potencia_trafo_exclusivo', label: 'Potência do Trafo Exclusivo', type: 'text', required: false, group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'demanda_contratada_kw', label: 'Demanda Contratada (kW)', type: 'default_with_custom', required: false, suffix: 'kW', defaultValue: '0', group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },
  { key: 'demanda_contratada_kwg', label: 'Demanda Contratada (kWg)', type: 'default_with_custom', required: false, suffix: 'kWg', defaultValue: '0', group: 'Energisa GD', onlyForDistribuidoras: ['Energisa'] },

  // Responsável Legal
  { key: 'responsavel_legal_nome', label: 'Nome do Responsável Legal', icon: <User className="h-3.5 w-3.5" />, type: 'text', required: true, group: 'Responsável Legal' },
  { key: 'responsavel_legal_telefone', label: 'Telefone do Responsável Legal', type: 'text', required: true, placeholder: 'Ex: (48) 9 9900-0387', group: 'Responsável Legal', validate: 'phone' },
  { key: 'responsavel_legal_email', label: 'E-mail do Responsável Legal', type: 'text', required: false, group: 'Responsável Legal', validate: 'email' },

  // Dados do Projeto
  { key: 'distribuidora', label: 'Distribuidora', icon: <Factory className="h-3.5 w-3.5" />, type: 'select', required: true, options: DISTRIBUIDORAS.map(d => ({ value: d, label: d })), group: 'Dados do Projeto' },
  { key: 'potencia', label: 'Potência (kWp)', icon: <Zap className="h-3.5 w-3.5" />, type: 'number', required: true, suffix: 'kWp', group: 'Dados do Projeto' },
  { key: 'tipo_fornecimento', label: 'Classificação da Usina', icon: <Settings className="h-3.5 w-3.5" />, type: 'select', required: true, options: [{ value: 'Microgeração Distribuída', label: 'Microgeração Distribuída' }, { value: 'Minigeração Distribuída', label: 'Minigeração Distribuída' }], group: 'Dados do Projeto' },
  { key: 'data_documento', label: 'Data do Documento', icon: <Calendar className="h-3.5 w-3.5" />, type: 'date', required: true, group: 'Dados do Projeto' },
  { key: 'tipo_solicitacao', label: 'Tipo de Solicitação', icon: <Info className="h-3.5 w-3.5" />, type: 'select', required: true, span2: true, options: [
    { value: 'LIGAÇÃO NOVA DE UNIDADE CONSUMIDORA COM GERAÇÃO DISTRIBUÍDA', label: 'LIGAÇÃO NOVA DE UNIDADE CONSUMIDORA COM GERAÇÃO DISTRIBUÍDA' },
    { value: 'CONEXÃO DE GD EM UNIDADE CONSUMIDORA EXISTENTE SEM AUMENTO DE POTÊNCIA DISPONIBILIZADA', label: 'CONEXÃO DE GD EM UNIDADE CONSUMIDORA EXISTENTE SEM AUMENTO DE POTÊNCIA DISPONIBILIZADA' },
    { value: 'CONEXÃO DE GD EM UNIDADE CONSUMIDORA EXISTENTE COM AUMENTO DE POTÊNCIA DISPONIBILIZADA', label: 'CONEXÃO DE GD EM UNIDADE CONSUMIDORA EXISTENTE COM AUMENTO DE POTÊNCIA DISPONIBILIZADA' },
    { value: 'AUMENTO DA POTÊNCIA DE GERAÇÃO EM UC COM GD EXISTENTE SEM AUMENTO DE POTÊNCIA DISPONIBILIZADA', label: 'AUMENTO DA POTÊNCIA DE GERAÇÃO EM UC COM GD EXISTENTE SEM AUMENTO DE POTÊNCIA DISPONIBILIZADA' },
    { value: 'AUMENTO DA POTÊNCIA DE GERAÇÃO EM UC COM GD EXISTENTE COM AUMENTO DE POTÊNCIA DISPONIBILIZADA', label: 'AUMENTO DA POTÊNCIA DE GERAÇÃO EM UC COM GD EXISTENTE COM AUMENTO DE POTÊNCIA DISPONIBILIZADA' },
  ], group: 'Dados do Projeto', onlyForDistribuidoras: ['Equatorial'] },
  { key: 'tarifa_branca', label: 'Tarifa Branca?', type: 'select', required: false, options: [{ value: 'NÃO', label: 'Não' }, { value: 'SIM', label: 'Sim' }], group: 'Dados do Projeto', onlyForDistribuidoras: ['Equatorial'] },
  { key: 'possui_cargas_especiais', label: 'Possui Cargas Especiais?', type: 'select', required: false, options: [{ value: 'NÃO', label: 'Não' }, { value: 'SIM', label: 'Sim' }], group: 'Dados do Projeto', onlyForDistribuidoras: ['Equatorial'] },
  { key: 'carga_declarada_kw', label: 'Carga Declarada da UC (kW)', icon: <Zap className="h-3.5 w-3.5" />, type: 'default_with_custom', required: true, suffix: 'kW', defaultValue: '8,00', group: 'Dados do Projeto', hideForDistribuidoras: ['Energisa'], span2: true, help: 'É o mesmo total do Levantamento de Carga (Tabela 2) do Memorial Descritivo. Marque "Usar outro valor" para detalhar as cargas item a item.' },
  { key: 'data_inicio_operacao', label: 'Data Início de Operação', icon: <Calendar className="h-3.5 w-3.5" />, type: 'date', required: true, group: 'Dados do Projeto' },
  { key: 'modalidade_compensacao', label: 'Modalidade de Compensação', icon: <Info className="h-3.5 w-3.5" />, type: 'select', required: true, options: [{ value: 'Autoconsumo Local', label: 'Autoconsumo Local' }, { value: 'Autoconsumo Remoto', label: 'Autoconsumo Remoto' }, { value: 'Geração Compartilhada', label: 'Geração Compartilhada' }], group: 'Dados do Projeto' },
  { key: 'havera_beneficiarias', label: 'Compensação de Créditos (Beneficiárias)', type: 'select', required: true, options: [{ value: 'sim', label: 'Sim' }, { value: 'nao', label: 'Não' }], group: 'Dados do Projeto' },

  // Responsável Técnico
  { key: 'responsavel_nome', label: 'Nome Completo', icon: <User className="h-3.5 w-3.5" />, type: 'text', required: true, group: 'Responsável Técnico' },
  { key: 'responsavel_profissao', label: 'Profissão', type: 'text', required: true, group: 'Responsável Técnico' },
  { key: 'responsavel_registro', label: 'Nº de Registro Profissional', type: 'text', required: true, group: 'Responsável Técnico' },
  { key: 'responsavel_email', label: 'E-mail do Responsável Técnico', type: 'text', required: true, group: 'Responsável Técnico', validate: 'email' },
  { key: 'responsavel_uf', label: 'UF do Responsável Técnico', type: 'select', required: true, options: ESTADOS_BR, group: 'Responsável Técnico' },

  // Módulos Fotovoltaicos
  { key: 'modulos_quantidade', label: 'Quantidade de Módulos', icon: <Package className="h-3.5 w-3.5" />, type: 'number', required: true, group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_fabricante', label: 'Fabricante dos Módulos', type: 'text', required: true, group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_modelo', label: 'Modelo dos Módulos', type: 'text', required: true, group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_total_strings', label: 'Total de Strings', type: 'strings_config', required: true, group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_potencia_wp', label: 'Potência dos Módulos (Wp)', type: 'text', required: true, suffix: 'Wp', group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_voc', label: 'Tensão de circuito aberto – Voc [V]', type: 'text', required: true, suffix: 'V', group: 'Módulos Fotovoltaicos', help: 'Tensão de circuito aberto do módulo (sem carga conectada), informada no datasheet do fabricante.' },
  { key: 'modulos_isc', label: 'Corrente de curto-circuito – Isc [A]', type: 'text', required: true, suffix: 'A', group: 'Módulos Fotovoltaicos', help: 'Corrente de curto-circuito do módulo, informada no datasheet do fabricante.' },
  { key: 'modulos_vpmp', label: 'Tensão de máxima potência – Vpmp [V]', type: 'text', required: true, suffix: 'V', group: 'Módulos Fotovoltaicos', help: 'Tensão no ponto de máxima potência do módulo, informada no datasheet do fabricante.' },
  { key: 'modulos_ipmp', label: 'Corrente de máxima potência – Ipmp [A]', type: 'text', required: true, suffix: 'A', group: 'Módulos Fotovoltaicos', help: 'Corrente no ponto de máxima potência do módulo, informada no datasheet do fabricante.' },
  { key: 'modulos_eficiencia', label: 'Eficiência [%]', type: 'default_with_custom', required: true, suffix: '%', defaultValue: '22,07', group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_comprimento_m', label: 'Comprimento [m]', type: 'default_with_custom', required: true, suffix: 'm', defaultValue: '2,0', group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_largura_m', label: 'Largura [m]', type: 'default_with_custom', required: true, suffix: 'm', defaultValue: '0,992', group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_area_unitaria_m2', label: 'Área unitária do módulo (m²)', type: 'default_with_custom', required: true, suffix: 'm²', defaultValue: '2,50', group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_peso_kg', label: 'Peso [kg]', type: 'default_with_custom', required: true, suffix: 'kg', defaultValue: '22,2', group: 'Módulos Fotovoltaicos' },
  { key: 'modulos_area_m2', label: 'Área do Arranjo (m²)', type: 'default_with_custom', required: true, suffix: 'm²', defaultValue: (fields) => { const qty = parseFloat(String(fields.modulos_quantidade || '0')); return qty > 0 ? (qty * 2.5).toFixed(2).replace('.', ',') : ''; }, group: 'Módulos Fotovoltaicos' },

  // Dimensionamento dos Cabos CC
  { key: 'cabo_isolacao_material', label: 'Material de Isolação', icon: <Zap className="h-3.5 w-3.5" />, type: 'select', required: true, options: [{ value: CABO_CC_ISOLACAO_FIXO, label: CABO_CC_ISOLACAO_FIXO }], group: 'Dimensionamento dos Cabos CC' },
  { key: 'cabo_cc_secao_mm2', label: 'CC — Seção Transversal (mm²)', icon: <Zap className="h-3.5 w-3.5" />, type: 'select', required: true, suffix: 'mm²', options: [
    { value: '1,5', label: '1,5 mm²' },
    { value: '2,5', label: '2,5 mm²' },
    { value: '4,00', label: '4,00 mm²' },
    { value: '6,00', label: '6,00 mm²' },
    { value: '10,00', label: '10,00 mm²' },
    { value: '16,00', label: '16,00 mm²' },
    { value: '25,00', label: '25,00 mm²' },
    { value: '35,00', label: '35,00 mm²' },
    { value: '50,00', label: '50,00 mm²' },
    { value: '70,00', label: '70,00 mm²' },
    { value: '95,00', label: '95,00 mm²' },
    { value: '120,00', label: '120,00 mm²' },
    { value: '150,00', label: '150,00 mm²' },
    { value: '185,00', label: '185,00 mm²' },
    { value: '240,00', label: '240,00 mm²' },
    { value: '300,00', label: '300,00 mm²' },
    { value: '400,00', label: '400,00 mm²' },
  ], group: 'Dimensionamento dos Cabos CC' },
  { key: 'cabo_cc_metodo_instalacao', label: 'Método de Instalação', icon: <Zap className="h-3.5 w-3.5" />, type: 'select', required: true, options: [
    { value: 'C1', label: 'C1 - Cabos instalados ao livre' },
    { value: 'C2', label: 'C2 - Cabo diretamente enterrado' },
    { value: 'C3', label: 'C3 - Cabo em eletroduto diretamente enterrado' },
    { value: 'C4', label: 'C4 - Cabos em eletroduto não metálico em parede' },
  ], group: 'Dimensionamento dos Cabos CC' },
  { key: 'cabo_cc_fator_temperatura', label: 'CC — Temperatura Ambiente', icon: <Zap className="h-3.5 w-3.5" />, type: 'select', required: true, suffix: 'ºC', options: [
    { value: '20', label: '20ºC' },
    { value: '25', label: '25ºC' },
    { value: '30', label: '30ºC' },
    { value: '35', label: '35ºC' },
    { value: '40', label: '40ºC' },
    { value: '45', label: '45ºC' },
    { value: '50', label: '50ºC' },
  ], group: 'Dimensionamento dos Cabos CC' },
  { key: 'cabo_cc_fator_agrupamento', label: 'CC — Fator de Agrupamento', type: 'select', required: true, options: AGRUPAMENTO_OPTIONS, group: 'Dimensionamento dos Cabos CC' },
  { key: 'cabo_cc_capacidade_corrente_a', label: 'CC — Capacidade de Corrente Básica (A)', type: 'default_with_custom', required: true, suffix: 'A', defaultValue: getCapacidadeCorrenteBasica, help: 'Deduzida automaticamente pelas Tabelas C.1/C.2/C.3 (Método C1, NBR 5410), C.6/C.7/C.8 (Método C2, NBR 5410) ou C.9 (Método C3, NBR 5410) quando a Temperatura Ambiente, a Seção e o Arranjo/Profundidade (quando aplicável) estiverem selecionados. Para as demais combinações (ainda não tabeladas), marque "Usar outro valor" e informe manualmente.', group: 'Dimensionamento dos Cabos CC' },

  // Inversores Fotovoltaicos
  { key: 'inversores_quantidade', label: 'Quantidade de Inversores', icon: <Zap className="h-3.5 w-3.5" />, type: 'number', required: true, group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_fabricante', label: 'Fabricante dos Inversores', type: 'text', required: true, group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_modelo', label: 'Modelo dos Inversores', type: 'text', required: true, group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_potencia', label: 'Potência nominal – Pn (kW)', type: 'text', required: true, suffix: 'kW', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_potencia_max_saida', label: 'Máxima potência na saída CA – Pca-máx (kW)', type: 'default_with_custom', required: true, suffix: 'kW', defaultValue: (fields) => fields.inversores_potencia || '', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_tensao', label: 'Tensão nominal CA (V)', type: 'select', required: true, suffix: 'V', options: [{ value: '127', label: '127 V' }, { value: '220', label: '220 V' }, { value: '380', label: '380 V' }, { value: '800', label: '800 V' }], group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_tensao_max_ca', label: 'Máxima tensão CA – Vca-máx (V) (Limite do Inversor)', type: 'default_with_custom', required: true, suffix: 'V', defaultValue: '300', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_tensao_min_ca', label: 'Mínima tensão CA – Vca-min (V) (Limite do Inversor)', type: 'default_with_custom', required: true, suffix: 'V', defaultValue: '160', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_faixa_tensao', label: 'Faixa de Tensão de Operação CC (V)', type: 'default_with_custom', required: true, defaultValue: '176 - 242', group: 'Inversores Fotovoltaicos', onlyForDistribuidoras: ['Equatorial'] },
  { key: 'inversores_vcc_max', label: 'Máxima tensão CC – Vcc-máx [V]', type: 'text', required: true, suffix: 'V', group: 'Inversores Fotovoltaicos', help: 'Máxima tensão CC de entrada suportada pelo inversor, informada no datasheet do fabricante.' },
  { key: 'inversores_icc_max', label: 'Máxima corrente CC – Icc-máx [A]', type: 'text', required: true, suffix: 'A', group: 'Inversores Fotovoltaicos', help: 'Máxima corrente CC de entrada por MPPT, informada no datasheet do fabricante.' },
  { key: 'inversores_vpmp_max', label: 'Máxima tensão MPPT – Vpmp-máx [V]', type: 'text', required: true, suffix: 'V', group: 'Inversores Fotovoltaicos', help: 'Limite superior da faixa de tensão MPPT do inversor, informado no datasheet do fabricante.' },
  { key: 'inversores_vpmp_min', label: 'Mínima tensão MPPT – Vpmp-min [V]', type: 'text', required: true, suffix: 'V', group: 'Inversores Fotovoltaicos', help: 'Limite inferior da faixa de tensão MPPT do inversor, informado no datasheet do fabricante.' },
  { key: 'inversores_vcc_partida', label: 'Tensão CC de partida – Vcc-part [V]', type: 'text', required: true, suffix: 'V', group: 'Inversores Fotovoltaicos', help: 'Tensão mínima de entrada necessária para o inversor iniciar a operação (partida).' },
  { key: 'inversores_corrente_nominal', label: 'Corrente Nominal CA (A)', type: 'number', required: true, suffix: 'A', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_quantidade_mppt', label: 'Quantidade de MPPTs', type: 'text', required: true, placeholder: 'Ex: 1', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_entradas_por_mppt', label: 'Quantidade de entradas por MPPT', type: 'text', required: true, placeholder: 'Ex: 2', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_tipo_conexao_saida', label: 'Nº de Fases + Neutro + Terra', type: 'select', required: true, options: [{ value: 'F+F+T', label: 'F+F+T' }, { value: 'F+N+T', label: 'F+N+T' }, { value: '3F+N+T', label: '3F+N+T' }], group: 'Inversores Fotovoltaicos' },
  { key: 'tipo_conexao_rede_ca', label: 'Tipo de Conexão', type: 'select', required: true, options: [{ value: 'Monofásico', label: 'Monofásico' }, { value: 'Trifásico', label: 'Trifásico' }], group: 'Inversores Fotovoltaicos' },
  { key: 'disjuntor_ca_corrente_a', label: 'Disjuntor CA de Proteção — Corrente (A)', type: 'default_with_custom', required: true, suffix: 'A', options: [{ value: '10', label: '10 A' }, { value: '16', label: '16 A' }, { value: '20', label: '20 A' }, { value: '25', label: '25 A' }, { value: '30', label: '30 A' }, { value: '32', label: '32 A' }, { value: '40', label: '40 A' }, { value: '50', label: '50 A' }, { value: '60', label: '60 A' }, { value: '63', label: '63 A' }, { value: '70', label: '70 A' }, { value: '80', label: '80 A' }, { value: '100', label: '100 A' }, { value: '125', label: '125 A' }, { value: '150', label: '150 A' }, { value: '175', label: '175 A' }, { value: '200', label: '200 A' }, { value: '250', label: '250 A' }], defaultValue: (fields) => { const i = parseFloat(String(fields.inversores_corrente_nominal || '0')); if (i <= 0) return ''; const nearest = sugerirDisjuntorComercial(i); return nearest !== undefined ? String(nearest) : ''; }, group: 'Inversores Fotovoltaicos', help: 'Calculado automaticamente como 1,25x a corrente nominal do inversor, arredondado para o disjuntor comercial mais próximo.' },
  { key: 'disjuntor_ca_polos', label: 'Disjuntor CA de Proteção — Nº de Polos', type: 'select', required: true, options: [{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }], group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_fator_potencia', label: 'Fator de Potência do Inversor', type: 'default_with_custom', required: true, defaultValue: '1 (Ajustável)', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_rendimento', label: 'Eficiência máxima (%)', type: 'default_with_custom', required: true, suffix: '%', defaultValue: '97,60', group: 'Inversores Fotovoltaicos' },
  { key: 'inversores_dht_corrente', label: 'THD de corrente (%)', type: 'default_with_custom', required: true, defaultValue: '< 3', group: 'Inversores Fotovoltaicos' },

  // Informações Técnicas (dentro do Padrão de Entrada)
  { key: 'tipo_conexao', label: 'Tipo de Conexão', icon: <Plug className="h-3.5 w-3.5" />, type: 'select', required: true, options: [{ value: 'Monofásico', label: 'Monofásico' }, { value: 'Bifásico', label: 'Bifásico' }, { value: 'Trifásico', label: 'Trifásico' }], group: 'Padrão de Entrada' },
  { key: 'tipo_ramal', label: 'Tipo de Ramal', icon: <Plug className="h-3.5 w-3.5" />, type: 'select', required: true, options: [{ value: 'Aéreo', label: 'Aéreo' }, { value: 'Subterrâneo', label: 'Subterrâneo' }], group: 'Padrão de Entrada' },
  { key: 'tensao_atendimento', label: 'Tensão de Atendimento (V)', icon: <Zap className="h-3.5 w-3.5" />, type: 'select', required: true, options: [{ value: '127/220', label: '127/220' }, { value: '220/380', label: '220/380' }], group: 'Padrão de Entrada' },
  { key: 'padrao_entrada', label: 'Categoria do Padrão de Entrada', icon: <Zap className="h-3.5 w-3.5" />, type: 'cpfl_padrao_select', required: true, group: 'Padrão de Entrada', onlyForDistribuidoras: ['CPFL'] },

  // Dados da Unidade Consumidora
  { key: 'conta_contrato', label: 'Nº Conta Contrato', icon: <Building className="h-3.5 w-3.5" />, type: 'text', required: true, group: 'Dados da Unidade Consumidora' },
  { key: 'classe_uc', label: 'Classe da UC', type: 'select', required: true, options: [{ value: 'Residencial', label: 'Residencial' }, { value: 'Comercial', label: 'Comercial' }, { value: 'Industrial', label: 'Industrial' }, { value: 'Rural', label: 'Rural' }, { value: 'Poder Público', label: 'Poder Público' }], group: 'Dados da Unidade Consumidora' },
  { key: 'numero_poste_transformador', label: 'Nº Poste / Transformador', type: 'text', required: false, group: 'Dados da Unidade Consumidora', onlyForDistribuidoras: ['Equatorial'] },

  // Padrão de Entrada
  { key: 'caixa_medicao_id', label: 'Modelo da Caixa de Medição', icon: <FolderArchive className="h-3.5 w-3.5" />, type: 'acervo_select', required: true, acervoCategoria: 'caixa_medicao', group: 'Padrão de Entrada', hideForDistribuidoras: ['CPFL', 'Energisa'] },
  { key: 'cpfl_tipo_poste_padrao', label: 'Caixa de Medição ou Tipo de Poste Padrão', icon: <FolderArchive className="h-3.5 w-3.5" />, type: 'select', required: true, options: [
    { value: 'Anexo A (Multi 100) - GED 14945', label: 'Anexo A (Multi 100) - GED 14945' },
    { value: 'Anexo B (Multi 100) - GED 14945', label: 'Anexo B (Multi 100) - GED 14945' },
    { value: 'Caixa Tipo II - GED 4136', label: 'Caixa Tipo II - GED 4136' },
    { value: 'Caixa Tipo III - GED 4137', label: 'Caixa Tipo III - GED 4137' },
    { value: 'Caixa de Medição em MT, 800x1200x400mm - GED 2861', label: 'Caixa de Medição em MT, 800x1200x400mm - GED 2861' },
  ], group: 'Padrão de Entrada', onlyForDistribuidoras: ['CPFL'] },
  { key: 'disjuntor_polos', label: 'Disjuntor — Nº de Polos', icon: <Plug className="h-3.5 w-3.5" />, type: 'select', required: true, options: [{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }], group: 'Padrão de Entrada' },
  { key: 'disjuntor_corrente_a', label: 'Disjuntor — Corrente (A)', icon: <Plug className="h-3.5 w-3.5" />, type: 'select', required: true, options: [{ value: '10', label: '10 A' }, { value: '16', label: '16 A' }, { value: '20', label: '20 A' }, { value: '25', label: '25 A' }, { value: '30', label: '30 A' }, { value: '32', label: '32 A' }, { value: '40', label: '40 A' }, { value: '50', label: '50 A' }, { value: '60', label: '60 A' }, { value: '63', label: '63 A' }, { value: '70', label: '70 A' }, { value: '80', label: '80 A' }, { value: '100', label: '100 A' }, { value: '125', label: '125 A' }, { value: '150', label: '150 A' }, { value: '175', label: '175 A' }, { value: '200', label: '200 A' }, { value: '250', label: '250 A' }], group: 'Padrão de Entrada' },
  { key: 'potencia_disponibilizada_kw', label: 'Potência Disponibilizada — PD (kW)', icon: <Zap className="h-3.5 w-3.5" />, type: 'number', required: true, suffix: 'kW', group: 'Padrão de Entrada' },
  { key: 'disjuntor_tensao_v', label: 'Disjuntor — Tensão (V)', type: 'select_or_custom', required: true, suffix: 'V', defaultValue: '415', options: [{ value: '415', label: '415 V' }, { value: 'outro', label: 'Outro' }], group: 'Padrão de Entrada' },
  { key: 'secao_fase_rl_mm2', label: 'Ramal de Ligação — Seção Condutores Fase (mm²)', type: 'select', required: true, suffix: 'mm²', options: [{ value: '1,5', label: '1,5 mm²' }, { value: '2,5', label: '2,5 mm²' }, { value: '4', label: '4 mm²' }, { value: '6', label: '6 mm²' }, { value: '10', label: '10 mm²' }, { value: '16', label: '16 mm²' }, { value: '25', label: '25 mm²' }, { value: '35', label: '35 mm²' }, { value: '50', label: '50 mm²' }, { value: '70', label: '70 mm²' }, { value: '95', label: '95 mm²' }, { value: '120', label: '120 mm²' }, { value: '150', label: '150 mm²' }, { value: '185', label: '185 mm²' }, { value: '240', label: '240 mm²' }, { value: '300', label: '300 mm²' }, { value: '400', label: '400 mm²' }, { value: '500', label: '500 mm²' }], group: 'Padrão de Entrada' },
  { key: 'secao_neutro_rl_mm2', label: 'Ramal de Ligação — Seção Condutor Neutro (mm²)', type: 'select', required: true, suffix: 'mm²', options: [{ value: '1,5', label: '1,5 mm²' }, { value: '2,5', label: '2,5 mm²' }, { value: '4', label: '4 mm²' }, { value: '6', label: '6 mm²' }, { value: '10', label: '10 mm²' }, { value: '16', label: '16 mm²' }, { value: '25', label: '25 mm²' }, { value: '35', label: '35 mm²' }, { value: '50', label: '50 mm²' }, { value: '70', label: '70 mm²' }, { value: '95', label: '95 mm²' }, { value: '120', label: '120 mm²' }, { value: '150', label: '150 mm²' }, { value: '185', label: '185 mm²' }, { value: '240', label: '240 mm²' }, { value: '300', label: '300 mm²' }, { value: '400', label: '400 mm²' }, { value: '500', label: '500 mm²' }], group: 'Padrão de Entrada' },
  { key: 'secao_fase_mm2', label: 'Ramal de Entrada — Seção Condutores Fase (mm²)', type: 'select', required: true, suffix: 'mm²', options: [{ value: '1,5', label: '1,5 mm²' }, { value: '2,5', label: '2,5 mm²' }, { value: '4', label: '4 mm²' }, { value: '6', label: '6 mm²' }, { value: '10', label: '10 mm²' }, { value: '16', label: '16 mm²' }, { value: '25', label: '25 mm²' }, { value: '35', label: '35 mm²' }, { value: '50', label: '50 mm²' }, { value: '70', label: '70 mm²' }, { value: '95', label: '95 mm²' }, { value: '120', label: '120 mm²' }, { value: '150', label: '150 mm²' }, { value: '185', label: '185 mm²' }, { value: '240', label: '240 mm²' }, { value: '300', label: '300 mm²' }, { value: '400', label: '400 mm²' }, { value: '500', label: '500 mm²' }], group: 'Padrão de Entrada' },
  { key: 'secao_neutro_mm2', label: 'Ramal de Entrada — Seção Condutor Neutro (mm²)', type: 'select', required: true, suffix: 'mm²', options: [{ value: '1,5', label: '1,5 mm²' }, { value: '2,5', label: '2,5 mm²' }, { value: '4', label: '4 mm²' }, { value: '6', label: '6 mm²' }, { value: '10', label: '10 mm²' }, { value: '16', label: '16 mm²' }, { value: '25', label: '25 mm²' }, { value: '35', label: '35 mm²' }, { value: '50', label: '50 mm²' }, { value: '70', label: '70 mm²' }, { value: '95', label: '95 mm²' }, { value: '120', label: '120 mm²' }, { value: '150', label: '150 mm²' }, { value: '185', label: '185 mm²' }, { value: '240', label: '240 mm²' }, { value: '300', label: '300 mm²' }, { value: '400', label: '400 mm²' }, { value: '500', label: '500 mm²' }], group: 'Padrão de Entrada' },
  { key: 'secao_aterramento_mm2', label: 'Ramal de Entrada — Seção Condutor Aterramento (mm²)', type: 'select', required: true, suffix: 'mm²', options: [{ value: '2,5', label: '2,5 mm²' }, { value: '4', label: '4 mm²' }, { value: '6', label: '6 mm²' }, { value: '10', label: '10 mm²' }, { value: '16', label: '16 mm²' }, { value: '25', label: '25 mm²' }, { value: '35', label: '35 mm²' }, { value: '50', label: '50 mm²' }, { value: '70', label: '70 mm²' }, { value: '95', label: '95 mm²' }], group: 'Padrão de Entrada' },

  // Coordenadas UTM (oculto para CPFL — usa Lat/Long)
  { key: 'coord_utm_fuso', label: 'Fuso UTM', icon: <MapPin className="h-3.5 w-3.5" />, type: 'text', required: true, placeholder: 'Ex: 23K', group: 'Coordenadas UTM (Padrão de Entrada)', hideForDistribuidoras: ['CPFL'], help: 'Zona UTM do local de instalação (ex: 23K), obtida via GPS ou mapa (ex: Google Maps, IBGE).' },
  { key: 'coord_utm_x', label: 'X (Long)', type: 'text', required: true, placeholder: 'Ex: 345678.00', group: 'Coordenadas UTM (Padrão de Entrada)', hideForDistribuidoras: ['CPFL'] },
  { key: 'coord_utm_y', label: 'Y (Lat)', type: 'text', required: true, placeholder: 'Ex: 7654321.00', group: 'Coordenadas UTM (Padrão de Entrada)', hideForDistribuidoras: ['CPFL'] },
  // Coordenadas Lat/Long — somente CPFL (Energisa deriva do UTM acima, sem pedir 2x)
  { key: 'latitude', label: 'Latitude', icon: <MapPin className="h-3.5 w-3.5" />, type: 'text', required: true, placeholder: 'Ex: -8.050944', group: 'Coordenadas UTM (Padrão de Entrada)', onlyForDistribuidoras: ['CPFL'], help: 'Coordenada obtida via GPS ou mapa (ex: Google Maps), em graus decimais.' },
  { key: 'longitude', label: 'Longitude', icon: <MapPin className="h-3.5 w-3.5" />, type: 'text', required: true, placeholder: 'Ex: -48.491528', group: 'Coordenadas UTM (Padrão de Entrada)', onlyForDistribuidoras: ['CPFL'] },

  // Planta de Situação (Imagem)
  { key: 'planta_situacao_url', label: 'Imagem da Planta de Situação', icon: <ImageIcon className="h-3.5 w-3.5" />, type: 'image', required: false, group: 'Planta de Situação', onlyForDistribuidoras: ['Equatorial'] },

  // Logo usada no selo das pranchas (Diagrama Unifilar, Diagrama de Blocos, Planta de
  // Situação, Padrão de Entrada Energisa) — vazio usa a logo padrão da empresa.
  { key: 'logo_documentos_url', label: 'Logo nos Documentos', icon: <ImageIcon className="h-3.5 w-3.5" />, type: 'logo_picker', required: false, group: 'Logo nas Pranchas' },
];

interface ConferirInformacoesModalProps {
  open: boolean;
  onClose: () => void;
  fields: Record<string, any>;
  onSave: (updatedFields: Record<string, any>) => Promise<void>;
  projectId?: string;
  // Logo padrão do tenant (Preferências > Documentos > "Logo nas pranchas"),
  // usada quando o projeto não tem uma logo própria escolhida.
  logoEmpresaUrlPadrao?: string;
}

interface TenantLogoItem {
  id: string;
  nome: string;
  url: string;
}

interface AcervoItem {
  id: string;
  nome: string;
  imagem_url: string | null;
  descricao: string | null;
  comprimento_mm: number | null;
  altura_mm: number | null;
  largura_mm: number | null;
}

// Campos marcados como "não incluir" quando estão vazios (skipped por padrão)
const DEFAULT_SKIPPED_WHEN_EMPTY = new Set(['cliente_telefone_fixo']);

const SKIP_DEFAULT_VALUES: Record<string, string> = {
  numero_poste_transformador: 'Não Identificado',
  planta_situacao_url: 'nao_incluir',
  cliente_telefone_fixo: 'nao_incluir',
};

// Levantamento de Carga (Memorial Descritivo — Equatorial): carga_levantamento guarda
// as linhas em JSON (array). Mantém compatibilidade com o formato intermediário
// { incluir, rows } usado brevemente em produção.
function parseCargaLevantamento(raw: any): CargaRow[] {
  try {
    if (raw) {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.rows)) return parsed.rows;
    }
  } catch { /* ignore */ }
  return CARGA_LEVANTAMENTO_TEMPLATE;
}

// Soma de CI (kW) das linhas — mesmo cálculo do LevantamentoCargaEditor — usada para
// manter "Carga Declarada da UC" sincronizada com a tabela, sem exigir digitação manual.
function calcCargaLevantamentoTotalKw(rows: CargaRow[]): string {
  const total = rows.reduce((acc, row) => {
    const potencia = parseFloat(String(row.potencia_w).replace(',', '.')) || 0;
    const quantidade = parseFloat(String(row.quantidade).replace(',', '.')) || 0;
    return acc + (potencia * quantidade) / 1000;
  }, 0);
  return total.toFixed(2).replace('.', ',');
}

function initSkippedFields(fields: Record<string, any>): Set<string> {
  const skipped = new Set<string>();
  for (const [key, defaultVal] of Object.entries(SKIP_DEFAULT_VALUES)) {
    if (fields[key] === defaultVal) skipped.add(key);
  }
  // Campos que devem ser skipped por padrão quando vazios
  for (const key of DEFAULT_SKIPPED_WHEN_EMPTY) {
    const val = fields[key];
    if (!val || val === '' || val === 'nao_incluir') skipped.add(key);
  }
  return skipped;
}

function formatCEP(val: string): string {
  const d = val.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}-${d.slice(5)}`;
}

function formatPhone(val: string): string {
  const d = val.replace(/\D/g, '').slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 3)} ${d.slice(3, 7)}-${d.slice(7)}`;
}

// Detecta CPF (11 dígitos) ou CNPJ (12-14 dígitos) pela quantidade de dígitos
// digitados e aplica a pontuação correspondente progressivamente, mesmo padrão
// usado em formatCEP/formatPhone.
function formatCpfCnpj(val: string): string {
  const d = val.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) {
    if (d.length <= 3) return d;
    if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
    if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

const PHONE_FIELDS = new Set(['cliente_celular', 'responsavel_legal_telefone']);
const CEP_FIELDS = new Set(['cliente_cep']);
const CPF_CNPJ_FIELDS = new Set(['cpf_cnpj_cliente_final']);

const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// Interpreta datas por extenso no formato usado em "Data do Documento" (ex: "23 de março de 2026").
function parseDataExtenso(str: string): Date | null {
  if (!str) return null;
  const match = String(str).trim().toLowerCase().match(/^(\d{1,2})\s+de\s+([a-zçã]+)\s+de\s+(\d{4})$/i);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const monthIndex = MESES_PT.indexOf(match[2]);
  const year = parseInt(match[3], 10);
  if (monthIndex === -1 || isNaN(day) || isNaN(year)) return null;
  const date = new Date(year, monthIndex, day);
  return isNaN(date.getTime()) ? null : date;
}

// Formata como DD/MM/AAAA (ex: "26/06/2026") — usado em "Data Início de Operação".
function formatDateBR(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${date.getFullYear()}`;
}

// Detecta quais campos default_with_custom têm valor salvo diferente do seu default padrão,
// para manter o checkbox "Usar outro valor" marcado ao reabrir o modal.
function initCustomOverrides(fields: Record<string, any>): Set<string> {
  const overrides = new Set<string>();
  for (const field of FIELD_DEFINITIONS) {
    if (field.type !== 'default_with_custom') continue;
    const savedVal = fields[field.key];
    if (savedVal === undefined || savedVal === null || savedVal === '') continue;
    const defaultVal = typeof field.defaultValue === 'function'
      ? field.defaultValue(fields)
      : field.defaultValue;
    if (String(savedVal) !== String(defaultVal)) {
      overrides.add(field.key);
    }
  }
  return overrides;
}

// Campos dos grupos de equipamentos que são gerenciados pelo EquipamentoListEditor
const MODULOS_MANAGED_FIELDS = new Set([
  'modulos_fabricante', 'modulos_modelo', 'modulos_potencia_wp',
  'modulos_voc', 'modulos_isc', 'modulos_vpmp', 'modulos_ipmp',
  'modulos_eficiencia', 'modulos_comprimento_m', 'modulos_largura_m',
  'modulos_area_unitaria_m2', 'modulos_peso_kg',
  'modulos_quantidade', 'modulos_total_strings', 'modulos_area_m2',
]);
const INVERSORES_MANAGED_FIELDS = new Set([
  'inversores_fabricante', 'inversores_modelo', 'inversores_potencia',
  'inversores_potencia_max_saida', 'inversores_vcc_max', 'inversores_icc_max',
  'inversores_vpmp_max', 'inversores_vpmp_min', 'inversores_vcc_partida',
  'inversores_corrente_nominal', 'inversores_quantidade_mppt', 'inversores_entradas_por_mppt',
  'inversores_fator_potencia', 'inversores_rendimento', 'inversores_dht_corrente',
  'inversores_quantidade', 'inversores_tensao', 'inversores_tensao_max_ca',
  'inversores_tensao_min_ca', 'inversores_faixa_tensao', 'inversores_tipo_conexao_saida',
  'disjuntor_ca_corrente_a', 'disjuntor_ca_polos', 'tipo_conexao_rede_ca',
]);

// Calcula strings globais a partir dos units_config de cada inversor.
// Retorna null se nenhuma unidade tiver dados configurados (fallback para campos de módulo).
function computeStringsGlobals(invList: InversorItem[]): { modulos_total_strings: string; modulos_strings_modulos: string } | null {
  let total = 0;
  const modules: number[] = [];
  let hasData = false;
  for (const inv of invList) {
    const qty = parseInt(String(inv.quantidade || '1')) || 1;
    const configs: InversorUnitConfig[] = inv.units_config || [];
    for (let u = 0; u < qty; u++) {
      const cfg = configs[u];
      if (!cfg || !cfg.total_strings) continue;
      hasData = true;
      total += cfg.total_strings;
      const strings = parseStringsModulos(cfg.strings_modulos || '[]', cfg.modulo_idx ?? 0);
      for (const s of strings) {
        if (s.quantidade > 0) modules.push(s.quantidade);
      }
    }
  }
  if (!hasData) return null;
  return { modulos_total_strings: String(total), modulos_strings_modulos: JSON.stringify(modules) };
}

// Formas de alocação dos créditos entre unidades beneficiárias (usado hoje
// pela Equatorial em projetos "Autoconsumo Remoto"). Alimenta o documento
// "Lista de Rateio".
const FORMA_ALOCACAO_OPTIONS = [
  { value: 'Percentual do Excedente', label: 'Percentual do Excedente' },
  { value: 'Ordem de Prioridade', label: 'Ordem de Prioridade' },
];

interface RateioBeneficiaria {
  conta_contrato: string;
  percentual?: number;
  ordem?: number;
}

interface BeneficiariasRateioSectionProps {
  formaAlocacao?: string;
  beneficiarias: RateioBeneficiaria[];
  onChangeFormaAlocacao: (value: string) => void;
  onChangeBeneficiarias: (list: RateioBeneficiaria[]) => void;
}

function BeneficiariasRateioSection({ formaAlocacao, beneficiarias, onChangeFormaAlocacao, onChangeBeneficiarias }: BeneficiariasRateioSectionProps) {
  // Sempre pelo menos 1 linha (Beneficiária 01) — as demais só são criadas
  // quando o usuário clica em "Adicionar Beneficiária", pra não salvar uma
  // segunda linha em branco sem necessidade.
  const list = beneficiarias.length >= 1 ? beneficiarias : [{ conta_contrato: '' }];
  const isPercentual = formaAlocacao === 'Percentual do Excedente';
  const isOrdem = formaAlocacao === 'Ordem de Prioridade';

  const updateRow = (index: number, patch: Partial<RateioBeneficiaria>) => {
    const next = list.map((row, i) => (i === index ? { ...row, ...patch } : row));
    onChangeBeneficiarias(next);
  };

  const addRow = () => {
    onChangeBeneficiarias([...list, { conta_contrato: '' }]);
  };

  const removeRow = (index: number) => {
    if (list.length <= 1) return; // mantém sempre no mínimo 1
    onChangeBeneficiarias(list.filter((_, i) => i !== index));
  };

  const totalPercentual = list.reduce((sum, row) => sum + (Number(row.percentual) || 0), 0);

  return (
    <div className="mb-3 rounded-md border border-teal-200 dark:border-teal-700 bg-teal-50/50 dark:bg-teal-900/10 p-3 space-y-3">
      <div className="max-w-xs">
        <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">
          Forma de alocação dos créditos <span className="text-red-500">*</span>
        </Label>
        <Select value={formaAlocacao || ''} onValueChange={onChangeFormaAlocacao}>
          <SelectTrigger className="h-8 text-sm">
            <SelectValue placeholder="Selecione" />
          </SelectTrigger>
          <SelectContent>
            {FORMA_ALOCACAO_OPTIONS.map(opt => (
              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {(isPercentual || isOrdem) && (
        <div className="space-y-2">
          {list.map((row, index) => (
            <div key={index} className="flex items-end gap-2">
              <div className="w-24 flex-shrink-0">
                <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">
                  {`Beneficiária ${String(index + 1).padStart(2, '0')}`}
                </Label>
              </div>
              <div className="flex-1 min-w-0">
                <Label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block">Conta Contrato</Label>
                <Input
                  value={row.conta_contrato}
                  onChange={(e) => updateRow(index, { conta_contrato: e.target.value })}
                  className="h-8 text-sm"
                  placeholder="Nº da conta contrato"
                />
              </div>
              {isPercentual && (
                <div className="w-28 flex-shrink-0">
                  <Label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block">Percentual (%)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={row.percentual ?? ''}
                    onChange={(e) => updateRow(index, { percentual: e.target.value === '' ? undefined : Number(e.target.value) })}
                    className="h-8 text-sm"
                    placeholder="0"
                  />
                </div>
              )}
              {isOrdem && (
                <div className="w-28 flex-shrink-0">
                  <Label className="text-[11px] text-gray-500 dark:text-gray-400 mb-1 block">Ordem</Label>
                  <Select
                    value={row.ordem ? String(row.ordem) : ''}
                    onValueChange={(val) => updateRow(index, { ordem: Number(val) })}
                  >
                    <SelectTrigger className="h-8 text-sm">
                      <SelectValue placeholder="Ordem" />
                    </SelectTrigger>
                    <SelectContent>
                      {list.map((_, i) => (
                        <SelectItem key={i + 1} value={String(i + 1)}>{`${i + 1}º`}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 flex-shrink-0 text-gray-400 hover:text-red-500 disabled:opacity-30"
                disabled={list.length <= 1}
                onClick={() => removeRow(index)}
                title="Remover beneficiária"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}

          <div className="flex items-center justify-between pt-1">
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={addRow}>
              + Adicionar Beneficiária
            </Button>
            {isPercentual && (
              <Badge
                variant="secondary"
                className={`text-xs ${totalPercentual === 100 ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400'}`}
              >
                Total: {totalPercentual}%
              </Badge>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ConferirInformacoesModal({ open, onClose, fields, onSave, projectId, logoEmpresaUrlPadrao }: ConferirInformacoesModalProps) {
  const [localFields, setLocalFields] = useState<Record<string, any>>({ ...fields });
  const [skippedFields, setSkippedFields] = useState<Set<string>>(() => initSkippedFields(fields));
  const [customOverrides, setCustomOverrides] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [plantaPreview, setPlantaPreview] = useState<string | null>(fields.planta_situacao_url || null);
  const [logoPickerOpen, setLogoPickerOpen] = useState(false);
  const [plantaFile, setPlantaFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [acervoItems, setAcervoItems] = useState<Record<string, AcervoItem[]>>({});
  const [acervoLoading, setAcervoLoading] = useState<Record<string, boolean>>({});
  const [useOutroResponsavel, setUseOutroResponsavel] = useState(false);
  const [responsavelPrefs, setResponsavelPrefs] = useState<Record<string, string> | null>(null);
  const [responsavelLoading, setResponsavelLoading] = useState(false);
  const [useOutroResponsavelLegal, setUseOutroResponsavelLegal] = useState(false);
  const [useCustomDate, setUseCustomDate] = useState(false);
  // "Data Início de Operação" acompanha "Data do Documento" (+30 dias) enquanto o
  // usuário não digitar uma data diferente nela mesma — ver efeito logo abaixo.
  const [dataInicioAutoFilled, setDataInicioAutoFilled] = useState(false);
  const [autoSavePending, setAutoSavePending] = useState(false);

  // Listas de múltiplos modelos (novo formato)
  const [modulosList, setModulosList] = useState<ModuloItem[]>([]);
  const [inversoresList, setInversoresList] = useState<InversorItem[]>([]);
  // Relação de Carga (Folha 2 do Formulário de Solicitação de Acesso — Energisa)
  const [cargasList, setCargasList] = useState<CargaItem[]>([]);
  // Levantamento de Carga (Tabela 2 do Memorial Descritivo — Equatorial)
  const [cargaLevantamentoList, setCargaLevantamentoList] = useState<CargaRow[]>([]);

  // ── Melhorias de UX: busca, navegação, revisão, autosave, cópia de dados ──
  const [groupOrder, setGroupOrder] = useState<string[]>([]);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState('');
  const [docFilter, setDocFilter] = useState<string | null>(null);
  const [reviewMode, setReviewMode] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [copyBannerData, setCopyBannerData] = useState<Record<string, any> | null>(null);
  const [copyBannerDismissed, setCopyBannerDismissed] = useState(false);
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});
  const originalFieldsRef = useRef<Record<string, any>>(fields);
  const skipAutosaveDebounceRef = useRef(true);
  const autosaveDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipCargasDebounceRef = useRef(true);
  const cargasDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipCargaLevantamentoDebounceRef = useRef(true);
  const cargaLevantamentoDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cepLookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cepLastLookedUp = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // Aplica formatação nos campos de telefone e CEP ao carregar valores salvos
    const formatted = { ...fields };
    for (const key of PHONE_FIELDS) {
      if (formatted[key]) formatted[key] = formatPhone(String(formatted[key]));
    }
    for (const key of CEP_FIELDS) {
      if (formatted[key]) formatted[key] = formatCEP(String(formatted[key]));
    }
    for (const key of CPF_CNPJ_FIELDS) {
      if (formatted[key]) formatted[key] = formatCpfCnpj(String(formatted[key]));
    }
    // Material de Isolação do Dimensionamento dos Cabos CC não é mais uma escolha
    // (PVC/EPR) — normaliza projetos antigos que ainda tenham um desses valores salvos.
    formatted.cabo_isolacao_material = CABO_CC_ISOLACAO_FIXO;
    // "Nº Poste / Transformador" é mais comum não ter do que ter — projetos sem esse
    // dado (campo vazio) já abrem marcados como "Não incluir" por padrão.
    if (!formatted.numero_poste_transformador) {
      formatted.numero_poste_transformador = SKIP_DEFAULT_VALUES.numero_poste_transformador;
    }
    setLocalFields(formatted);
    setSkippedFields(initSkippedFields(formatted));
    setCustomOverrides(initCustomOverrides(fields));
    setUseOutroResponsavelLegal(false);
    // "Data Início de Operação": só entra em modo automático (acompanha "Data do
    // Documento" + 30 dias) quando este projeto abre com o campo vazio — se já
    // existe valor salvo, respeita e não mexe nele.
    setDataInicioAutoFilled(!formatted.data_inicio_operacao);
    setPlantaPreview(fields.planta_situacao_url && fields.planta_situacao_url !== 'nao_incluir' ? fields.planta_situacao_url : null);
    setPlantaFile(null);
    // Inicializa listas de equipamentos (fallback para campos antigos se lista estiver vazia)
    const mods = getAllModulos(fields);
    setModulosList(mods.length > 0 ? mods : [{ fabricante: '', modelo: '', potencia_wp: '', quantidade: '1' }]);
    const invs = getAllInversores(fields);
    setInversoresList(invs.length > 0 ? invs : [{ fabricante: '', modelo: '', potencia: '', quantidade: '1' }]);
    setCargasList(getAllCargas(fields));
    setCargaLevantamentoList(parseCargaLevantamento(fields.carga_levantamento));

    // Reinicia estado das melhorias de UX a cada abertura do modal
    originalFieldsRef.current = fields;
    skipAutosaveDebounceRef.current = true;
    skipCargasDebounceRef.current = true;
    skipCargaLevantamentoDebounceRef.current = true;
    setSearchTerm('');
    setDocFilter(null);
    setReviewMode(false);
    setAutosaveStatus('idle');
    setCopyBannerData(null);
    setCopyBannerDismissed(false);
    cepLastLookedUp.current = null;

    // Calcula a ordem dos grupos (fixa, com "Dados do Projeto" e "Dados da Unidade
    // Consumidora" logo após "Dados do Cliente") e abre só o primeiro grupo por padrão,
    // uma única vez por abertura
    const activeDistribuidora = formatted.distribuidora || '';
    const groupNames: string[] = [];
    for (const field of FIELD_DEFINITIONS) {
      if (field.onlyForDistribuidoras && !field.onlyForDistribuidoras.includes(activeDistribuidora)) continue;
      if (field.hideForDistribuidoras && field.hideForDistribuidoras.includes(activeDistribuidora)) continue;
      if (!groupNames.includes(field.group)) {
        groupNames.push(field.group);
      }
    }
    const PRIORITY_GROUPS = ['Dados do Cliente', 'Dados do Projeto', 'Dados da Unidade Consumidora', 'Padrão de Entrada', 'Coordenadas UTM (Padrão de Entrada)'];
    const orderedGroups = [
      ...PRIORITY_GROUPS.filter(g => groupNames.includes(g)),
      ...groupNames.filter(g => !PRIORITY_GROUPS.includes(g)),
    ];
    setGroupOrder(orderedGroups);
    setOpenGroups(new Set(orderedGroups.length > 0 ? [orderedGroups[0]] : []));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!localFields.data_documento) {
      const hoje = new Date();
      const formatted = hoje.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
      setLocalFields(prev => ({ ...prev, data_documento: formatted }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // "Data Início de Operação" = "Data do Documento" + 30 dias, em DD/MM/AAAA. O modo
  // automático é ligado/desligado no carregamento do projeto (efeito acima); uma vez
  // ativo, este efeito mantém o campo acompanhando mudanças em "Data do Documento"
  // até o usuário digitar uma data diferente diretamente nele (ver renderFieldInput).
  useEffect(() => {
    if (!open || !dataInicioAutoFilled) return;
    const base = parseDataExtenso(localFields.data_documento);
    if (!base) return;
    const dataInicio = new Date(base);
    dataInicio.setDate(dataInicio.getDate() + 30);
    const formatted = formatDateBR(dataInicio);
    setLocalFields(prev => (prev.data_inicio_operacao === formatted ? prev : { ...prev, data_inicio_operacao: formatted }));
  }, [open, dataInicioAutoFilled, localFields.data_documento]);

  // Auto-fill default_with_custom fields when modal opens or modulos_quantidade changes.
  // Regra:
  //   - Campo com defaultValue fixo (string): só preenche se estiver vazio
  //   - Campo com defaultValue computado (função): recomputa sempre que não estiver em customOverrides
  useEffect(() => {
    if (!open) return;
    setLocalFields(prev => {
      const updates: Record<string, any> = {};
      for (const field of FIELD_DEFINITIONS) {
        // Seletor com padrão fixo (ex: Disjuntor — Tensão = 415 V): só preenche se vazio
        if (field.type === 'select_or_custom') {
          if (typeof field.defaultValue !== 'string' || !field.defaultValue) continue;
          const cur = prev[field.key];
          if (cur === undefined || cur === null || cur === '') updates[field.key] = field.defaultValue;
          continue;
        }
        if (field.type !== 'default_with_custom') continue;
        if (field.key === 'cabo_cc_capacidade_corrente_a') continue; // recalculado em efeito próprio abaixo
        if (field.key === 'numero_hastes') continue; // recalculado em efeito próprio abaixo
        if (customOverrides.has(field.key)) continue;
        const isComputed = typeof field.defaultValue === 'function';
        const currentVal = prev[field.key];
        const isEmpty = currentVal === undefined || currentVal === null || currentVal === '';
        // Para defaults estáticos, só aplica se o campo estiver vazio
        if (!isComputed && !isEmpty) continue;
        const defaultVal = isComputed
          ? (field.defaultValue as (f: Record<string, any>) => string)(prev)
          : field.defaultValue as string;
        if (defaultVal !== undefined && defaultVal !== '') {
          updates[field.key] = defaultVal;
        }
      }
      return Object.keys(updates).length > 0 ? { ...prev, ...updates } : prev;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, localFields.modulos_quantidade, localFields.inversores_potencia, localFields.inversores_corrente_nominal]);

  // Auto-fill isolado da "CC — Capacidade de Corrente Básica (A)": efeito próprio, com
  // dependências restritas aos campos da Seção CC (em vez de reaproveitar o efeito acima,
  // que recalcula os demais ~16 campos default_with_custom a cada alteração). Evita disparar
  // esse recálculo maior a cada tecla digitada em Seção/Método/Arranjo/Temperatura.
  useEffect(() => {
    if (!open) return;
    if (customOverrides.has('cabo_cc_capacidade_corrente_a')) return;
    setLocalFields(prev => {
      const defaultVal = getCapacidadeCorrenteBasica(prev);
      if (defaultVal === undefined || defaultVal === '' || defaultVal === prev.cabo_cc_capacidade_corrente_a) return prev;
      return { ...prev, cabo_cc_capacidade_corrente_a: defaultVal };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, localFields.cabo_cc_secao_mm2, localFields.cabo_cc_metodo_instalacao, localFields.cabo_cc_fator_temperatura, localFields.cabo_cc_metodo_instalacao_arranjo, localFields.cabo_cc_metodo_instalacao_profundidade]);

  // Auto-fill isolado do "Nº de Hastes (Aterramento)" (Energisa GD): efeito próprio,
  // dependente só do Tipo de Conexão, pelo mesmo motivo do efeito acima (evita recalcular
  // os demais campos default_with_custom a cada mudança deste único campo).
  useEffect(() => {
    if (!open) return;
    if (customOverrides.has('numero_hastes')) return;
    setLocalFields(prev => {
      const defaultVal = getNumeroHastesEnergisa(prev);
      if (defaultVal === undefined || defaultVal === '' || defaultVal === prev.numero_hastes) return prev;
      return { ...prev, numero_hastes: defaultVal };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, localFields.tipo_conexao]);

  // Auto-fill do "N° de Fases" (Energisa GD) a partir do Tipo de Conexão:
  // Monofásico = 1, Bifásico = 2, Trifásico = 3. Ao abrir o modal só preenche
  // se estiver vazio (não sobrescreve valor já salvo); quando o Tipo de Conexão
  // é alterado em relação ao salvo, acompanha a nova escolha. Continua editável.
  useEffect(() => {
    if (!open) return;
    setLocalFields(prev => {
      const tipo = prev.tipo_conexao;
      const fases = tipo === 'Monofásico' ? '1' : tipo === 'Bifásico' ? '2' : tipo === 'Trifásico' ? '3' : '';
      if (!fases) return prev;
      const changed = (tipo || '') !== (fields.tipo_conexao || '');
      const cur = prev.numero_fases;
      const isEmpty = cur === undefined || cur === null || cur === '';
      if (!changed && !isEmpty) return prev;
      if (cur === fases) return prev;
      return { ...prev, numero_fases: fases };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, localFields.tipo_conexao]);

  useEffect(() => {
    if (!open) return;
    setResponsavelLoading(true);
    fetch('/api/admin/config')
      .then(res => res.json())
      .then(json => {
        const rt = json?.data?.responsavel_tecnico;
        if (rt && rt.nomeCompleto) {
          const mapped: Record<string, string> = {
            responsavel_nome: rt.nomeCompleto || '',
            responsavel_profissao: rt.profissao || '',
            responsavel_registro: rt.numeroRegistro || '',
            ...(rt.email ? { responsavel_email: rt.email } : {}),
            ...(rt.uf ? { responsavel_uf: rt.uf } : {}),
            ...(rt.telefone ? { _telefone: rt.telefone } : {}),
          };
          setResponsavelPrefs(mapped);
          if (!useOutroResponsavel) {
            setLocalFields(prev => ({
              ...prev,
              ...Object.fromEntries(Object.entries(mapped).filter(([k]) => !k.startsWith('_') && !prev[k])),
              // Preenche Responsável Legal com dados do técnico (nome só se vazio, email/telefone sempre se vazios)
              ...(!useOutroResponsavelLegal
                ? {
                    ...(!prev.responsavel_legal_nome ? { responsavel_legal_nome: rt.nomeCompleto } : {}),
                    ...(!prev.responsavel_legal_email && rt.email ? { responsavel_legal_email: rt.email } : {}),
                    ...(!prev.responsavel_legal_telefone && rt.telefone ? { responsavel_legal_telefone: formatPhone(rt.telefone) } : {}),
                  }
                : {}),
            }));
          }
        }
      })
      .catch(() => {})
      .finally(() => setResponsavelLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Quando o RT já está preenchido (dados salvos), copia para o Responsável Legal se os campos estiverem vazios
  useEffect(() => {
    if (!open) return;
    if (useOutroResponsavelLegal) return;
    setLocalFields(prev => {
      if (!prev.responsavel_nome) return prev;
      const updates: Record<string, string> = {};
      if (!prev.responsavel_legal_nome) updates.responsavel_legal_nome = prev.responsavel_nome;
      if (!prev.responsavel_legal_email && prev.responsavel_email) updates.responsavel_legal_email = prev.responsavel_email;
      return Object.keys(updates).length > 0 ? { ...prev, ...updates } : prev;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Auto-preenche Disjuntor — Nº de Polos baseado no Tipo de Conexão
  // Também limpa tensao_atendimento se mudar para Monofásico com valor bifásico/trifásico (ex: "127/220")
  useEffect(() => {
    const tipoConexao = localFields.tipo_conexao;
    if (!tipoConexao) return;
    const polos = tipoConexao === 'Trifásico' ? 3 : tipoConexao === 'Bifásico' ? 2 : 1;
    setLocalFields(prev => {
      const updates: Record<string, any> = { disjuntor_polos: polos };
      if (tipoConexao === 'Monofásico' && String(prev.tensao_atendimento || '').includes('/')) {
        updates.tensao_atendimento = '';
      }
      return { ...prev, ...updates };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localFields.tipo_conexao]);

  // Auto-calcula Potência Disponibilizada (PD) quando tipo_conexao, tensao_atendimento e disjuntor_corrente_a são preenchidos
  useEffect(() => {
    const tipoConexao = localFields.tipo_conexao;
    const tensaoAtendimento = localFields.tensao_atendimento;
    const corrente = localFields.disjuntor_corrente_a;
    if (!tipoConexao || !tensaoAtendimento || !corrente) return;

    // Extrai a tensão de linha (maior valor em "127/220", "220/380", etc.)
    const voltages = String(tensaoAtendimento).split('/').map((v: string) => parseFloat(v.trim())).filter((v: number) => !isNaN(v));
    if (voltages.length === 0) return;
    const tensaoLinha = Math.max(...voltages);

    const correnteNum = parseFloat(String(corrente));
    if (isNaN(tensaoLinha) || isNaN(correnteNum)) return;

    const NF = tipoConexao === 'Trifásico' ? Math.sqrt(3) : 1;
    const pdKw = Math.floor((NF * tensaoLinha * correnteNum * 0.92) / 1000);

    setLocalFields(prev => ({ ...prev, potencia_disponibilizada_kw: String(pdKw) }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localFields.tipo_conexao, localFields.tensao_atendimento, localFields.disjuntor_corrente_a]);

  const fetchAcervoItems = useCallback(async (categoria: string) => {
    const distribuidora = localFields.distribuidora;
    if (!distribuidora) return;
    const cacheKey = `${distribuidora}_${categoria}`;
    if (acervoItems[cacheKey]) return;

    setAcervoLoading(prev => ({ ...prev, [cacheKey]: true }));
    try {
      const params = new URLSearchParams({ distribuidora, categoria });
      const resp = await fetch(`/api/acervo-tecnico?${params.toString()}`);
      const result = await resp.json();
      setAcervoItems(prev => ({ ...prev, [cacheKey]: result.data || [] }));
    } catch {
      setAcervoItems(prev => ({ ...prev, [cacheKey]: [] }));
    } finally {
      setAcervoLoading(prev => ({ ...prev, [cacheKey]: false }));
    }
  }, [localFields.distribuidora, acervoItems]);

  useEffect(() => {
    if (!open || !localFields.distribuidora) return;
    const acervoFields = FIELD_DEFINITIONS.filter(f => f.type === 'acervo_select');
    for (const field of acervoFields) {
      if (field.acervoCategoria) fetchAcervoItems(field.acervoCategoria);
    }
  }, [open, localFields.distribuidora, fetchAcervoItems]);

  // Autosave com debounce: qualquer alteração em localFields dispara o salvamento
  // automático embrionário já existente (autoSavePending/_autoSave), ~2.5s após parar de digitar.
  useEffect(() => {
    if (!open) return;
    if (skipAutosaveDebounceRef.current) {
      skipAutosaveDebounceRef.current = false;
      return;
    }
    if (autosaveDebounceTimer.current) clearTimeout(autosaveDebounceTimer.current);
    autosaveDebounceTimer.current = setTimeout(() => {
      if (isSaving) return;
      setAutosaveStatus('saving');
      setAutoSavePending(true);
    }, 2500);
    return () => {
      if (autosaveDebounceTimer.current) clearTimeout(autosaveDebounceTimer.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, localFields]);

  // Autosave com debounce dedicado para a Relação de Carga (Energisa) — não faz parte de
  // localFields (mesma convenção de modulosList/inversoresList), então precisa do próprio gatilho.
  useEffect(() => {
    if (!open) return;
    if (skipCargasDebounceRef.current) {
      skipCargasDebounceRef.current = false;
      return;
    }
    if (cargasDebounceTimer.current) clearTimeout(cargasDebounceTimer.current);
    cargasDebounceTimer.current = setTimeout(() => {
      if (isSaving) return;
      setAutosaveStatus('saving');
      setAutoSavePending(true);
    }, 2500);
    return () => {
      if (cargasDebounceTimer.current) clearTimeout(cargasDebounceTimer.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cargasList]);

  // Autosave com debounce dedicado para o Levantamento de Carga (Equatorial) — mesma
  // convenção de cargasList: não faz parte de localFields, precisa do próprio gatilho.
  useEffect(() => {
    if (!open) return;
    if (skipCargaLevantamentoDebounceRef.current) {
      skipCargaLevantamentoDebounceRef.current = false;
      return;
    }
    if (cargaLevantamentoDebounceTimer.current) clearTimeout(cargaLevantamentoDebounceTimer.current);
    cargaLevantamentoDebounceTimer.current = setTimeout(() => {
      if (isSaving) return;
      setAutosaveStatus('saving');
      setAutoSavePending(true);
    }, 2500);
    return () => {
      if (cargaLevantamentoDebounceTimer.current) clearTimeout(cargaLevantamentoDebounceTimer.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cargaLevantamentoList]);

  // Quando o autosave embrionário (linhas acima, disparado via autoSavePending) termina,
  // reflete "salvo" no indicador por alguns segundos.
  useEffect(() => {
    if (autosaveStatus !== 'saving') return;
    if (autoSavePending) return; // ainda não disparou o save
    setAutosaveStatus('saved');
    const t = setTimeout(() => setAutosaveStatus('idle'), 3000);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSavePending]);

  // Busca automática de cidade/estado por CEP (ViaCEP), preenchendo apenas campos vazios
  useEffect(() => {
    if (!open) return;
    const cep = String(localFields.cliente_cep || '').replace(/\D/g, '');
    if (cep.length !== 8) return;
    if (cepLastLookedUp.current === cep) return;
    if (localFields.client_city && localFields.client_state) return;
    if (cepLookupTimer.current) clearTimeout(cepLookupTimer.current);
    cepLookupTimer.current = setTimeout(() => {
      cepLastLookedUp.current = cep;
      buscarEnderecoPorCEP(cep).then(endereco => {
        if (!endereco) return;
        setLocalFields(prev => ({
          ...prev,
          ...(!prev.client_city ? { client_city: endereco.cidade } : {}),
          ...(!prev.client_state ? { client_state: endereco.estado } : {}),
        }));
      });
    }, 600);
    return () => {
      if (cepLookupTimer.current) clearTimeout(cepLookupTimer.current);
    };
  }, [open, localFields.cliente_cep, localFields.client_city, localFields.client_state]);

  // Busca outro projeto do mesmo cliente (mesmo CPF/CNPJ) para oferecer copiar dados de contato
  useEffect(() => {
    if (!open) return;
    const cpfCnpj = String(localFields.cpf_cnpj_cliente_final || '').replace(/\D/g, '');
    if (cpfCnpj.length !== 11 && cpfCnpj.length !== 14) {
      setCopyBannerData(null);
      return;
    }
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ cpf_cnpj: cpfCnpj, exclude_project_id: String(projectId || '') });
      fetch(`/api/projects/by-client?${params.toString()}`)
        .then(res => res.json())
        .then(json => setCopyBannerData(json?.data || null))
        .catch(() => setCopyBannerData(null));
    }, 600);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, localFields.cpf_cnpj_cliente_final]);

  const handleFieldChange = (key: string, value: any) => {
    setLocalFields(prev => {
      const updates: Record<string, any> = { [key]: value };
      if (key === 'padrao_entrada' && typeof value === 'string') {
        updates.fases_instalacao = CPFL_PADRAO_FASES[value] || '';
        updates.cabos_secao = CPFL_PADRAO_CABOS[value] || '';
      }
      if (key === 'cpfl_tipo_poste_padrao' && typeof value === 'string') {
        updates.caixa_medicao_tipo = value;
      }
      if (key === 'modalidade_compensacao' && value === 'Autoconsumo Remoto') {
        updates.havera_beneficiarias = true;
      }
      return { ...prev, ...updates };
    });
  };

  const toggleSkip = (key: string) => {
    setSkippedFields(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
        if (SKIP_DEFAULT_VALUES[key]) handleFieldChange(key, '');
        if (key === 'planta_situacao_url') {
          setPlantaPreview(null);
          setPlantaFile(null);
        }
      } else {
        next.add(key);
        if (SKIP_DEFAULT_VALUES[key]) handleFieldChange(key, SKIP_DEFAULT_VALUES[key]);
        if (key === 'planta_situacao_url') {
          setPlantaPreview(null);
          setPlantaFile(null);
        }
      }
      return next;
    });
  };

  const getFieldValue = (key: string): string => {
    const val = localFields[key];
    if (key === 'havera_beneficiarias') {
      if (val === true) return 'sim';
      if (val === false) return 'nao';
      return '';
    }
    if (val === 0 || val === null || val === undefined) return '';
    return String(val);
  };

  const isFieldFilled = (key: string): boolean => {
    if (skippedFields.has(key)) return true;
    const val = localFields[key];
    if (key === 'havera_beneficiarias') return val === true || val === false;
    if (key === 'planta_situacao_url') return !!(val || plantaFile);
    if (typeof val === 'number') return val > 0;
    return !!val && String(val).trim() !== '';
  };

  // Retorna true quando o campo está preenchido mas não passa na validação de formato esperada
  const isFieldInvalid = (field: FieldDef): boolean => {
    if (!field.validate) return false;
    if (skippedFields.has(field.key)) return false;
    if (!isFieldFilled(field.key)) return false;
    const val = String(localFields[field.key] || '');
    switch (field.validate) {
      case 'cpf': return !validarCPForCNPJ(val);
      case 'cep': return !validarCEP(val);
      case 'email': return !validarEmail(val);
      case 'phone': return !validarTelefone(val);
      default: return false;
    }
  };

  // Badge "preenchido do cadastro": valor atual é idêntico ao valor original recebido via prop
  const isFieldFromCadastro = (key: string): boolean => {
    const original = originalFieldsRef.current[key];
    const current = localFields[key];
    if (original === undefined || original === null || original === '') return false;
    return String(original) === String(current);
  };

  const toggleGroup = (groupName: string) => {
    setOpenGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupName)) next.delete(groupName);
      else next.add(groupName);
      return next;
    });
  };

  const expandAllGroups = () => setOpenGroups(new Set(groupOrder));
  const collapseAllGroups = () => setOpenGroups(new Set());

  // Percorre os campos na ordem de exibição atual (groupOrder) e foca o primeiro obrigatório
  // ainda não preenchido, expandindo o grupo correspondente. Melhor-esforço: nem todo tipo de
  // campo aceita foco programático da mesma forma.
  const goToNextPending = () => {
    const activeDistribuidora = localFields.distribuidora || '';
    for (const groupName of groupOrder) {
      const groupFields = (groups.get(groupName) || []).filter(f => {
        if (f.onlyForDistribuidoras && !f.onlyForDistribuidoras.includes(activeDistribuidora)) return false;
        if (f.hideForDistribuidoras && f.hideForDistribuidoras.includes(activeDistribuidora)) return false;
        return true;
      });
      const pending = groupFields.find(f => f.required && !isFieldFilled(f.key));
      if (pending) {
        setOpenGroups(prev => new Set(prev).add(groupName));
        setTimeout(() => {
          const el = fieldRefs.current[pending.key];
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if ('focus' in el && typeof (el as HTMLElement).focus === 'function') {
              (el as HTMLElement).focus();
            }
          }
        }, 50);
        return;
      }
    }
  };

  const applyCopyBannerData = () => {
    if (!copyBannerData) return;
    setLocalFields(prev => ({
      ...prev,
      ...(copyBannerData.endereco_local ? { endereco_local: copyBannerData.endereco_local } : {}),
      ...(copyBannerData.client_city ? { client_city: copyBannerData.client_city } : {}),
      ...(copyBannerData.client_state ? { client_state: copyBannerData.client_state } : {}),
      ...(copyBannerData.cliente_cep ? { cliente_cep: copyBannerData.cliente_cep } : {}),
      ...(copyBannerData.cliente_email ? { cliente_email: copyBannerData.cliente_email } : {}),
      ...(copyBannerData.cliente_celular ? { cliente_celular: copyBannerData.cliente_celular } : {}),
      ...(copyBannerData.cliente_telefone_fixo ? { cliente_telefone_fixo: copyBannerData.cliente_telefone_fixo } : {}),
      ...(copyBannerData.responsavel_legal_nome ? { responsavel_legal_nome: copyBannerData.responsavel_legal_nome } : {}),
      ...(copyBannerData.responsavel_legal_telefone ? { responsavel_legal_telefone: copyBannerData.responsavel_legal_telefone } : {}),
      ...(copyBannerData.responsavel_legal_email ? { responsavel_legal_email: copyBannerData.responsavel_legal_email } : {}),
    }));
    setCopyBannerDismissed(true);
  };

  const { filledCount, requiredCount, totalFilledRequired } = useMemo(() => {
    const activeDistribuidora = localFields.distribuidora || '';
    const visibleFields = FIELD_DEFINITIONS.filter(f => {
      if (f.onlyForDistribuidoras && !f.onlyForDistribuidoras.includes(activeDistribuidora)) return false;
      if (f.hideForDistribuidoras && f.hideForDistribuidoras.includes(activeDistribuidora)) return false;
      return true;
    });
    const requiredFields = visibleFields.filter(f => f.required);
    return {
      filledCount: visibleFields.filter(f => isFieldFilled(f.key)).length,
      requiredCount: requiredFields.length,
      totalFilledRequired: requiredFields.filter(f => isFieldFilled(f.key)).length,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localFields, skippedFields, plantaFile]);

  const progressPercent = Math.round((totalFilledRequired / requiredCount) * 100);

  const groups = useMemo(() => {
    const map = new Map<string, FieldDef[]>();
    for (const field of FIELD_DEFINITIONS) {
      if (!map.has(field.group)) map.set(field.group, []);
      map.get(field.group)!.push(field);
    }
    return map;
  }, []);

  const isMultiInv = useMemo(() => {
    const totalUnits = inversoresList.reduce((acc, inv) => acc + (parseInt(String(inv.quantidade || '1')) || 1), 0);
    return totalUnits > 1;
  }, [inversoresList]);

  const invStringsStats = useMemo(() => {
    const totalUnits = inversoresList.reduce((acc, inv) => acc + (parseInt(String(inv.quantidade || '1')) || 1), 0);
    let configured = 0;
    for (const inv of inversoresList) {
      const qty = parseInt(String(inv.quantidade || '1')) || 1;
      const configs = inv.units_config || [];
      for (let u = 0; u < qty; u++) {
        if (configs[u] && configs[u].total_strings > 0) configured++;
      }
    }
    return { totalUnits, configured };
  }, [inversoresList]);

  const modulosDefinidos = useMemo(() => {
    return modulosList.reduce((acc, m) => acc + (parseInt(String(m.quantidade || '1')) || 1), 0);
  }, [modulosList]);

  const modulosAlocados = useMemo(() => {
    let total = 0;
    for (const inv of inversoresList) {
      const qty = parseInt(String(inv.quantidade || '1')) || 1;
      const configs = inv.units_config || [];
      for (let u = 0; u < qty; u++) {
        const cfg = configs[u];
        if (!cfg) continue;
        const strings = parseStringsModulos(cfg.strings_modulos || '[]', cfg.modulo_idx ?? 0);
        for (const s of strings) {
          total += s.quantidade;
        }
      }
    }
    return total;
  }, [inversoresList]);

  // Sincroniza o primeiro item da lista de módulos de volta para os campos antigos (backward compat)
  function syncModulosOldFields(list: ModuloItem[]): Record<string, any> {
    const first = list[0];
    if (!first) return {};
    const qty = list.reduce((acc, m) => acc + (parseInt(String(m.quantidade || '1')) || 1), 0);
    return {
      modulos_fabricante: first.fabricante || '',
      modulos_modelo: first.modelo || '',
      modulos_potencia_wp: first.potencia_wp || '',
      modulos_quantidade: qty > 0 ? String(qty) : String(parseInt(String(first.quantidade || '1')) || 1),
      modulos_voc: first.voc || '',
      modulos_isc: first.isc || '',
      modulos_vpmp: first.vpmp || '',
      modulos_ipmp: first.ipmp || '',
      modulos_eficiencia: first.eficiencia || '',
      modulos_comprimento_m: first.comprimento_m || '',
      modulos_largura_m: first.largura_m || '',
      modulos_area_unitaria_m2: first.area_unitaria_m2 || '',
      modulos_peso_kg: first.peso_kg || '',
      modulos_total_strings: first.total_strings || '',
      modulos_strings_modulos: first.strings_modulos || '[]',
      modulos_microinversor: first.is_microinversor || 'false',
      modulos_area_m2: first.area_m2 || '',
    };
  }

  // Sincroniza o primeiro item da lista de inversores de volta para os campos antigos (backward compat)
  function syncInversoresOldFields(list: InversorItem[]): Record<string, any> {
    const first = list[0];
    if (!first) return {};
    const qty = list.reduce((acc, i) => acc + (parseInt(String(i.quantidade || '1')) || 1), 0);
    return {
      inversores_fabricante: first.fabricante || '',
      inversores_modelo: first.modelo || '',
      inversores_potencia: first.potencia || '',
      inversores_quantidade: qty > 0 ? String(qty) : String(parseInt(String(first.quantidade || '1')) || 1),
      inversores_potencia_max_saida: first.potencia_max_saida || '',
      inversores_vcc_max: first.vcc_max || '',
      inversores_icc_max: first.icc_max || '',
      inversores_vpmp_max: first.vpmp_max || '',
      inversores_vpmp_min: first.vpmp_min || '',
      inversores_vcc_partida: first.vcc_partida || '',
      inversores_corrente_nominal: first.corrente_nominal || '',
      inversores_quantidade_mppt: first.quantidade_mppt || '',
      inversores_entradas_por_mppt: first.entradas_por_mppt || '',
      inversores_fator_potencia: first.fator_potencia || '',
      inversores_rendimento: first.rendimento || '',
      inversores_dht_corrente: first.dht_corrente || '',
      inversores_tensao: first.tensao || '',
      inversores_tensao_max_ca: first.tensao_max_ca || '',
      inversores_tensao_min_ca: first.tensao_min_ca || '',
      inversores_faixa_tensao: first.faixa_tensao || '',
      inversores_tipo_conexao_saida: first.tipo_conexao_saida || '',
      disjuntor_ca_corrente_a: first.disjuntor_ca_corrente_a || '',
      disjuntor_ca_polos: first.disjuntor_ca_polos || '',
      tipo_conexao_rede_ca: first.tipo_conexao_rede_ca || '',
    };
  }

  // Mantém localFields em sincronia com as listas para o contador de progresso
  useEffect(() => {
    if (!open) return;
    const synced = syncModulosOldFields(modulosList);
    if (Object.keys(synced).length > 0) {
      setLocalFields(prev => ({ ...prev, ...synced }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modulosList]);

  useEffect(() => {
    if (!open) return;
    const synced = syncInversoresOldFields(inversoresList);
    const stringsGlobals = computeStringsGlobals(inversoresList);
    setLocalFields(prev => ({ ...prev, ...synced, ...(stringsGlobals || {}) }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inversoresList]);

  const handleAfterCatalogSave = useCallback(() => {
    setAutoSavePending(true);
  }, []);

  useEffect(() => {
    if (!autoSavePending || !open) return;
    setAutoSavePending(false);
    // Descarta blocos de Módulo/Inversor adicionados e nunca preenchidos (sem
    // fabricante/modelo/potência) antes de persistir — evita salvar "fantasmas"
    // que depois aparecem como linha vazia nos documentos gerados.
    const modulosParaSalvar = modulosList.filter(isModuloPreenchido);
    const inversoresParaSalvar = inversoresList.filter(isInversorPreenchido);
    const dataToSave = {
      ...localFields,
      ...syncModulosOldFields(modulosParaSalvar),
      ...syncInversoresOldFields(inversoresParaSalvar),
      ...(computeStringsGlobals(inversoresParaSalvar) || {}),
      modulos_lista: JSON.stringify(modulosParaSalvar),
      inversores_lista: JSON.stringify(inversoresParaSalvar),
      energisa_relacao_cargas: JSON.stringify(cargasList),
      carga_levantamento: JSON.stringify(cargaLevantamentoList),
      _autoSave: true,
    };
    onSave(dataToSave).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSavePending, modulosList, inversoresList, cargasList, cargaLevantamentoList]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // Descarta blocos de Módulo/Inversor adicionados e nunca preenchidos (sem
      // fabricante/modelo/potência) antes de persistir — evita salvar "fantasmas"
      // que depois aparecem como linha vazia nos documentos gerados.
      const modulosParaSalvar = modulosList.filter(isModuloPreenchido);
      const inversoresParaSalvar = inversoresList.filter(isInversorPreenchido);
      const stringsGlobals = computeStringsGlobals(inversoresParaSalvar);
      const dataToSave = {
        ...localFields,
        // Sincroniza campos antigos do primeiro item (backward compat com templates)
        ...syncModulosOldFields(modulosParaSalvar),
        ...syncInversoresOldFields(inversoresParaSalvar),
        // Sobrescreve strings globais com dados por inversor quando disponíveis
        ...(stringsGlobals || {}),
        // Salva as listas completas no novo formato
        modulos_lista: JSON.stringify(modulosParaSalvar),
        inversores_lista: JSON.stringify(inversoresParaSalvar),
        energisa_relacao_cargas: JSON.stringify(cargasList),
        carga_levantamento: JSON.stringify(cargaLevantamentoList),
      };

      if (plantaFile) {
        dataToSave._plantaFile = plantaFile;
      }

      await onSave(dataToSave);
      onClose();
    } catch {
      // error handled by parent
    } finally {
      setIsSaving(false);
    }
  };

  const handlePlantaUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) return;
    setPlantaFile(file);
    const url = URL.createObjectURL(file);
    setPlantaPreview(url);
    handleFieldChange('planta_situacao_url', 'pending_upload');
  };

  const renderFieldInput = (field: FieldDef) => {
    // Campos default_with_custom com defaultValue computado (função) exibem o valor
    // calculado diretamente no mesmo render, em vez de esperar o efeito de auto-fill
    // atualizar localFields no próximo ciclo — evita um "atraso" visual de 1 render
    // ao digitar nas dependências (ex.: Seção CC, Método, Arranjo, Temperatura).
    let value = getFieldValue(field.key);
    if (field.type === 'default_with_custom' && typeof field.defaultValue === 'function' && !customOverrides.has(field.key)) {
      const live = field.defaultValue(localFields);
      if (live !== undefined && live !== '') value = live;
    }
    const isSkipped = skippedFields.has(field.key);

    if (field.type === 'logo_picker') {
      const logoAtual = value || '';
      return (
        <div className={cn('flex items-center gap-3', isSkipped ? 'opacity-40 pointer-events-none' : '')}>
          <div className="flex h-14 w-24 flex-shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-white dark:border-gray-700">
            {logoAtual ? (
              <img src={logoAtual} alt="Logo escolhida" className="max-h-full max-w-full object-contain" />
            ) : logoEmpresaUrlPadrao ? (
              <img src={logoEmpresaUrlPadrao} alt="Logo da empresa (padrão)" className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="text-[10px] text-gray-400">Sem logo</span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-gray-600 dark:text-gray-300">
              {logoAtual ? 'Logo própria selecionada para este projeto.' : 'Usando a logo padrão da empresa.'}
            </span>
            <Button size="sm" variant="outline" className="text-xs w-fit" onClick={() => setLogoPickerOpen(true)}>
              <ImageIcon className="h-3 w-3 mr-1" /> Escolher logo…
            </Button>
          </div>
        </div>
      );
    }

    if (field.type === 'image') {
      return (
        <div className={isSkipped ? 'opacity-40 pointer-events-none' : ''}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePlantaUpload}
          />
          {plantaPreview ? (
            <div className="space-y-2">
              <img
                src={plantaPreview}
                alt="Planta de Situação"
                className="max-h-32 rounded-md border border-gray-200 dark:border-gray-700 object-contain"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                className="text-xs"
              >
                <Upload className="h-3 w-3 mr-1" /> Alterar imagem
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              className="text-xs"
            >
              <Upload className="h-3 w-3 mr-1" /> Selecionar imagem
            </Button>
          )}
        </div>
      );
    }

    if (field.type === 'acervo_select' && field.acervoCategoria) {
      const cacheKey = `${localFields.distribuidora}_${field.acervoCategoria}`;
      const items = acervoItems[cacheKey] || [];
      const isLoading = acervoLoading[cacheKey];
      const selectedItem = items.find(i => i.id === value);

      if (!localFields.distribuidora) {
        return <p className="text-xs text-amber-600 italic">Selecione a distribuidora primeiro.</p>;
      }

      if (isLoading) {
        return <p className="text-xs text-gray-400 italic">Carregando acervo...</p>;
      }

      if (items.length === 0) {
        return (
          <div className="rounded-md border border-dashed border-amber-300 dark:border-amber-700 p-3 bg-amber-50 dark:bg-amber-900/20">
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Nenhum item cadastrado no acervo para <strong>{localFields.distribuidora}</strong>.
            </p>
            <p className="text-xs text-amber-600 dark:text-amber-500 mt-1">
              Cadastre modelos em <strong>Acervo Técnico</strong> na sidebar.
            </p>
          </div>
        );
      }

      return (
        <div className={isSkipped ? 'opacity-40 pointer-events-none' : 'space-y-2'}>
          <Select
            value={value}
            onValueChange={(val) => {
              handleFieldChange(field.key, val);
              const item = items.find(i => i.id === val);
              if (item) {
                handleFieldChange('caixa_medicao_imagem_url', item.imagem_url || '');
                handleFieldChange('caixa_medicao_nome', item.nome || '');
                handleFieldChange('caixa_medicao_comprimento_mm', item.comprimento_mm?.toString() || '');
                handleFieldChange('caixa_medicao_altura_mm', item.altura_mm?.toString() || '');
                handleFieldChange('caixa_medicao_largura_mm', item.largura_mm?.toString() || '');
              }
            }}
            disabled={isSkipped}
          >
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="Selecione o modelo" />
            </SelectTrigger>
            <SelectContent position="popper" side="bottom" className="max-h-60">
              {items.map(item => (
                <SelectItem key={item.id} value={item.id}>{item.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedItem?.imagem_url && (
            <img
              src={selectedItem.imagem_url}
              alt={selectedItem.nome}
              className="max-h-24 rounded-md border border-gray-200 dark:border-gray-700 object-contain"
            />
          )}
        </div>
      );
    }

    if (field.type === 'select' && field.key === 'distribuidora') {
      return (
        <SearchableSelect
          value={value || ''}
          onChange={(val) => handleFieldChange(field.key, val)}
          options={DISTRIBUIDORAS}
          placeholder="Selecione"
          searchPlaceholder="Buscar distribuidora..."
          disabled={isSkipped}
        />
      );
    }

    if (field.type === 'select') {
      const selectOptions =
        field.key === 'tensao_atendimento' && localFields.tipo_conexao === 'Monofásico'
          ? [{ value: '127', label: '127 V' }, { value: '220', label: '220 V' }]
          // "CC — Temperatura Ambiente" é um campo só, compartilhado pelos Métodos
          // C1/C2/C3/C4, mas cada método só tem tabela da NBR 5410 pronta para um
          // subconjunto de temperaturas — mostrar as demais só confundia o usuário
          // (campo de Capacidade de Corrente Básica ficava vazio sem explicação).
          : field.key === 'cabo_cc_fator_temperatura' && localFields.cabo_cc_metodo_instalacao === 'C1'
          ? field.options?.filter(opt => ['20', '30', '40', '50'].includes(opt.value))
          : field.key === 'cabo_cc_fator_temperatura' && localFields.cabo_cc_metodo_instalacao === 'C2'
          ? field.options?.filter(opt => ['20', '30', '40'].includes(opt.value))
          : field.key === 'cabo_cc_fator_temperatura' && localFields.cabo_cc_metodo_instalacao === 'C3'
          ? field.options?.filter(opt => ['20', '30', '40'].includes(opt.value))
          // Estado (UF) do cliente — restringe aos estados onde a Energisa opera
          // quando essa for a Distribuidora do projeto, pra não mostrar os
          // demais estados do Brasil sem relevância nenhuma pra esse cadastro.
          : field.key === 'client_state' && String(localFields.distribuidora || '').toLowerCase().includes('energisa')
          ? field.options?.filter(opt => ESTADOS_ENERGISA.includes(opt.value))
          : field.options;
      return (
        <Select
          value={value}
          onValueChange={(val) => {
            if (field.key === 'havera_beneficiarias') {
              handleFieldChange(field.key, val === 'sim' ? true : val === 'nao' ? false : undefined);
            } else if (field.key === 'disjuntor_polos') {
              handleFieldChange(field.key, Number(val));
            } else {
              handleFieldChange(field.key, val);
            }
          }}
          disabled={isSkipped}
        >
          <SelectTrigger className="h-auto min-h-8 text-sm py-1.5 [&>span]:whitespace-normal [&>span]:text-left [&>span]:leading-snug">
            <SelectValue placeholder="Selecione" />
          </SelectTrigger>
          <SelectContent position="popper" side="bottom" className="max-h-60">
            {selectOptions?.map(opt => (
              <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }

    if (field.type === 'select_or_custom') {
      const predefinedValues = (field.options || []).filter(o => o.value !== 'outro').map(o => o.value);
      const isCustom = value !== undefined && value !== null && !predefinedValues.includes(String(value));
      const selectVal = isCustom ? 'outro' : (value || '');
      return (
        <div className="space-y-2">
          <Select
            value={selectVal}
            onValueChange={(val) => {
              if (val === 'outro') {
                handleFieldChange(field.key, ' ');
              } else {
                handleFieldChange(field.key, val);
              }
            }}
            disabled={isSkipped}
          >
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder="Selecione" />
            </SelectTrigger>
            <SelectContent position="popper" side="bottom" className="max-h-60">
              {field.options?.map(opt => (
                <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {isCustom && (
            <Input
              type="text"
              value={String(value).trim()}
              onChange={(e) => handleFieldChange(field.key, e.target.value || ' ')}
              placeholder="Digite o valor em Volts"
              className="h-8 text-sm"
              autoFocus
            />
          )}
        </div>
      );
    }

    if (field.type === 'cpfl_padrao_select') {
      const tensao = localFields.tensao_atendimento || ''
      // "220" sozinho (Monofásico) é ambíguo — pode ser fase-fase de uma rede
      // 127/220 (Tab. 1A) ou fase-neutro de uma rede 220/380 (Tab. 1B), então
      // mostra as duas listas combinadas. "127" só existe em rede 127/220,
      // então continua mostrando só a Tab. 1A (nenhuma opção da Tab. 1B faz
      // sentido nesse caso). Bifásico/Trifásico (valor composto) não mudam.
      const options =
        tensao === '220/380' ? CPFL_PADRAO_220_380 :
        tensao === '220' ? [...CPFL_PADRAO_127_220, ...CPFL_PADRAO_220_380] :
        CPFL_PADRAO_127_220
      const fases = value ? CPFL_PADRAO_FASES[value] : null
      return (
        <div className="space-y-1">
          <Select value={value || ''} onValueChange={v => handleFieldChange(field.key, v)} disabled={isSkipped}>
            <SelectTrigger className="h-8 text-sm">
              <SelectValue placeholder={tensao ? 'Selecione a categoria' : 'Selecione a Tensão de Atendimento primeiro'} />
            </SelectTrigger>
            <SelectContent position="popper" side="bottom" className="max-h-60">
              {options.map(opt => (
                <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fases && (
            <p className="text-xs text-blue-600 dark:text-blue-400">Item 2.3: <strong>{fases}</strong></p>
          )}
        </div>
      )
    }

    if (field.type === 'default_with_custom') {
      const isOverriding = customOverrides.has(field.key);
      // "Carga Declarada da UC" (Equatorial) é o mesmo total do Levantamento de Carga
      // (Tabela 2) do Memorial Descritivo — ao marcar "Usar outro valor" aqui, troca o
      // campo numérico pela tabela item a item, que já mantém o total sincronizado.
      const isCargaDeclaradaEquatorial = field.key === 'carga_declarada_kw' && localFields.distribuidora === 'Equatorial';
      return (
        <div className="flex flex-col gap-2 w-full">
          <div className="flex items-center gap-2">
            {field.options ? (
              <Select
                value={value}
                onValueChange={(v) => handleFieldChange(field.key, v)}
                disabled={isSkipped}
              >
                <SelectTrigger className="h-8 text-sm flex-1">
                  <SelectValue placeholder="Selecione..." />
                </SelectTrigger>
                <SelectContent>
                  {field.options.map(opt => (
                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                type="text"
                value={value}
                onChange={(e) => handleFieldChange(field.key, e.target.value)}
                className="h-8 text-sm flex-1"
                disabled={!isOverriding || isSkipped || isCargaDeclaradaEquatorial}
              />
            )}
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <Checkbox
                id={`override-${field.key}`}
                checked={isOverriding}
                onCheckedChange={(checked) => {
                  const nowOverriding = !!checked;
                  setCustomOverrides(prev => {
                    const next = new Set(prev);
                    if (nowOverriding) {
                      next.add(field.key);
                    } else {
                      next.delete(field.key);
                      // restore default
                      const defaultVal = typeof field.defaultValue === 'function'
                        ? field.defaultValue(localFields)
                        : field.defaultValue;
                      if (defaultVal !== undefined) handleFieldChange(field.key, defaultVal);
                      if (field.key === 'carga_declarada_kw') setCargaLevantamentoList(CARGA_LEVANTAMENTO_TEMPLATE);
                    }
                    return next;
                  });
                }}
              />
              <Label htmlFor={`override-${field.key}`} className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap cursor-pointer">
                Usar outro valor
              </Label>
            </div>
          </div>
          {isCargaDeclaradaEquatorial && isOverriding && (
            <div className="rounded-md border border-dashed border-gray-300 dark:border-gray-700 p-3 bg-gray-50/50 dark:bg-gray-900/20">
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-2">
                Detalhe as cargas item a item (Tabela 2 — Levantamento de Carga do Memorial Descritivo). A Carga Declarada acima é atualizada automaticamente com o total.
              </p>
              <LevantamentoCargaEditor
                items={cargaLevantamentoList}
                onChange={(rows) => {
                  setCargaLevantamentoList(rows);
                  handleFieldChange('carga_declarada_kw', calcCargaLevantamentoTotalKw(rows));
                }}
              />
            </div>
          )}
        </div>
      );
    }

    if (field.type === 'date') {
      return (
        <div className="flex items-center gap-2">
          <Input
            type="text"
            value={value}
            onChange={(e) => {
              if (field.key === 'data_inicio_operacao') setDataInicioAutoFilled(false);
              handleFieldChange(field.key, e.target.value);
            }}
            placeholder={field.key === 'data_inicio_operacao' ? 'Ex: 26/06/2026' : 'Ex: 23 de março de 2026'}
            className="h-8 text-sm flex-1"
            disabled={isSkipped || (field.key === 'data_documento' && !useCustomDate)}
          />
          {field.key === 'data_documento' && (
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <Checkbox
                id="use-custom-date"
                checked={useCustomDate}
                onCheckedChange={(checked) => {
                  const isChecked = !!checked;
                  setUseCustomDate(isChecked);
                  if (!isChecked) {
                    const hoje = new Date();
                    const formatted = hoje.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
                    handleFieldChange('data_documento', formatted);
                  }
                }}
              />
              <Label htmlFor="use-custom-date" className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap cursor-pointer">
                Usar data diferente
              </Label>
            </div>
          )}
        </div>
      );
    }

    if (field.type === 'strings_config') {
      const isMicro = localFields.modulos_microinversor === 'true';
      const totalStrings = parseInt(String(localFields.modulos_total_strings || '0')) || 0;
      let stringsModulos: string[] = [];
      try {
        const parsed = JSON.parse(localFields.modulos_strings_modulos || '[]');
        stringsModulos = Array.isArray(parsed) ? parsed : [];
      } catch { stringsModulos = []; }

      return (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min="1"
              value={isMicro ? '' : (localFields.modulos_total_strings || '')}
              disabled={isMicro || isSkipped}
              onChange={(e) => {
                handleFieldChange('modulos_total_strings', e.target.value);
                const n = parseInt(e.target.value) || 0;
                const arr = Array.from({ length: n }, (_, i) => stringsModulos[i] || '');
                handleFieldChange('modulos_strings_modulos', JSON.stringify(arr));
              }}
              placeholder="Nº de strings"
              className="h-8 text-sm flex-1"
            />
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <Checkbox
                id="modulos-microinversor"
                checked={isMicro}
                onCheckedChange={(checked) => {
                  const nowMicro = !!checked;
                  handleFieldChange('modulos_microinversor', nowMicro ? 'true' : 'false');
                  if (nowMicro) {
                    handleFieldChange('modulos_total_strings', '');
                    handleFieldChange('modulos_strings_modulos', '[]');
                  }
                }}
                disabled={isSkipped}
              />
              <Label htmlFor="modulos-microinversor" className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap cursor-pointer">
                Microinversor
              </Label>
            </div>
          </div>
          {!isMicro && totalStrings > 0 && (
            <div className="space-y-1.5 pl-2 border-l-2 border-blue-200 dark:border-blue-800 mt-1">
              {Array.from({ length: totalStrings }, (_, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Label className="text-xs text-gray-500 whitespace-nowrap w-40">Nº Módulos — String {i + 1}</Label>
                  <Input
                    type="number"
                    min="1"
                    value={stringsModulos[i] || ''}
                    onChange={(e) => {
                      const arr = [...stringsModulos];
                      while (arr.length < totalStrings) arr.push('');
                      arr[i] = e.target.value;
                      handleFieldChange('modulos_strings_modulos', JSON.stringify(arr));
                    }}
                    placeholder="Qtd."
                    className="h-7 text-sm"
                    disabled={isSkipped}
                  />
                </div>
              ))}
            </div>
          )}
          {isMicro && (
            <p className="text-xs text-blue-500 italic">Microinversor — strings não se aplicam.</p>
          )}
        </div>
      );
    }

    const isUppercaseField = field.type === 'text' && !field.key.includes('email') && !PHONE_FIELDS.has(field.key) && !CEP_FIELDS.has(field.key);
    return (
      <Input
        type={field.type === 'number' ? 'number' : 'text'}
        step={field.type === 'number' ? '0.01' : undefined}
        value={value}
        onChange={(e) => {
          let v: any = e.target.value;
          if (field.type === 'number') {
            v = v ? Number(v) : 0;
          } else if (PHONE_FIELDS.has(field.key)) {
            v = formatPhone(v);
          } else if (CEP_FIELDS.has(field.key)) {
            v = formatCEP(v);
          } else if (CPF_CNPJ_FIELDS.has(field.key)) {
            v = formatCpfCnpj(v);
          }
          handleFieldChange(field.key, v);
        }}
        placeholder={field.placeholder || ''}
        className={`h-8 text-sm${isUppercaseField ? ' uppercase' : ''}`}
        disabled={isSkipped}
      />
    );
  };

  const getStatusIcon = (field: FieldDef) => {
    if (skippedFields.has(field.key)) {
      return <MinusCircle className="h-4 w-4 text-gray-400 flex-shrink-0" />;
    }
    if (isFieldInvalid(field)) {
      return <AlertCircle className="h-4 w-4 text-orange-500 flex-shrink-0" />;
    }
    if (isFieldFilled(field.key)) {
      return <CheckCircle2 className="h-4 w-4 text-green-500 flex-shrink-0" />;
    }
    if (field.required) {
      return <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0" />;
    }
    return <AlertCircle className="h-4 w-4 text-amber-400 flex-shrink-0" />;
  };

  const FIELD_VALIDATION_MESSAGES: Record<string, string> = {
    cpf: 'CPF/CNPJ inválido — confira os dígitos.',
    cep: 'CEP inválido — deve ter 8 dígitos.',
    email: 'E-mail em formato inválido.',
    phone: 'Telefone inválido — confira o DDD e o número.',
  };

  // Um grupo é exibido quando passa no filtro de documento (busca nunca remove grupos do DOM — só destaca campos)
  const isGroupVisibleForFilters = (groupName: string): boolean => {
    if (docFilter && !(GROUP_DOCS[groupName] || []).includes(docFilter)) return false;
    return true;
  };

  const fieldMatchesSearch = (field: FieldDef): boolean => {
    if (!searchTerm.trim()) return false;
    const term = searchTerm.trim().toLowerCase();
    return field.label.toLowerCase().includes(term) || field.key.toLowerCase().includes(term);
  };

  return (
    <TooltipProvider delayDuration={300}>
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-[95vw] w-[95vw] h-[92vh] max-h-[92vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <ClipboardList className="h-5 w-5 text-blue-600" />
            Conferir Informações do Projeto
          </DialogTitle>
          <DialogDescription>
            Preencha as informações necessárias para a geração dos documentos.
          </DialogDescription>

          <div className="mt-2 rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40 px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Campos obrigatórios</span>
              <div className="flex items-center gap-3">
                {autosaveStatus !== 'idle' && (
                  <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
                    {autosaveStatus === 'saving' ? (
                      <><CloudUpload className="h-3.5 w-3.5 animate-pulse" /> Salvando...</>
                    ) : (
                      <><Check className="h-3.5 w-3.5 text-green-500" /> Alterações salvas</>
                    )}
                  </span>
                )}
                <span className="text-xs text-gray-500 dark:text-gray-400">{totalFilledRequired}/{requiredCount}</span>
                <span className={`text-sm font-bold tabular-nums ${progressPercent === 100 ? 'text-green-600' : 'text-blue-600'}`}>{progressPercent}%</span>
              </div>
            </div>
            <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2 overflow-hidden">
              <div
                className={`h-2 rounded-full transition-all duration-500 ease-out ${progressPercent === 100 ? 'bg-gradient-to-r from-green-400 to-emerald-500' : 'bg-gradient-to-r from-blue-400 to-blue-600'}`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <div className="flex items-center gap-4 text-xs text-gray-400 dark:text-gray-500">
              <span className="flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-green-500" /> Preenchido</span>
              <span className="flex items-center gap-1"><AlertCircle className="h-3 w-3 text-red-400" /> Obrigatório</span>
              <span className="flex items-center gap-1"><AlertCircle className="h-3 w-3 text-amber-400" /> Opcional</span>
              <span className="flex items-center gap-1"><AlertCircle className="h-3 w-3 text-orange-500" /> Formato inválido</span>
              <span className="flex items-center gap-1"><MinusCircle className="h-3 w-3 text-gray-400" /> Ignorado</span>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar campo..."
                className="h-8 w-full pl-8 pr-2 text-sm rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
            </div>
            <Select value={docFilter || 'all'} onValueChange={(v) => setDocFilter(v === 'all' ? null : v)}>
              <SelectTrigger className="h-8 text-xs w-auto min-w-[160px]">
                <SelectValue placeholder="Todos os documentos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os documentos</SelectItem>
                {DOC_FILTER_OPTIONS.map(o => (
                  <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={goToNextPending}>
              <ArrowRight className="h-3.5 w-3.5 mr-1" /> Próximo pendente
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={expandAllGroups}>
              <ChevronsDown className="h-3.5 w-3.5 mr-1" /> Expandir tudo
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={collapseAllGroups}>
              <ChevronsUp className="h-3.5 w-3.5 mr-1" /> Recolher tudo
            </Button>
            <Button
              type="button"
              variant={reviewMode ? 'default' : 'outline'}
              size="sm"
              className="h-8 text-xs"
              onClick={() => setReviewMode(prev => !prev)}
            >
              {reviewMode ? <EyeOff className="h-3.5 w-3.5 mr-1" /> : <Eye className="h-3.5 w-3.5 mr-1" />}
              Modo revisão
            </Button>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pr-1 space-y-6 mt-2">
          {groupOrder.map((groupName) => {
            const groupFields = groups.get(groupName) || [];
            if (!isGroupVisibleForFilters(groupName)) return null;
            const hasSearchMatch = searchTerm.trim() ? groupFields.some(f => fieldMatchesSearch(f)) : false;
            const isGroupOpen = openGroups.has(groupName) || hasSearchMatch;
            const isMod = groupName === 'Módulos Fotovoltaicos';
            const isInv = groupName === 'Inversores Fotovoltaicos';
            const setupInvQty = isInv ? (
              fields.setup_mais_de_um_inversor === 'sim'
                ? (parseInt(String(fields.setup_total_inversores || '2')) || 2)
                : 1
            ) : 0;
            const missingInv = setupInvQty > 0 ? Math.max(0, setupInvQty - invStringsStats.totalUnits) : 0;
            // Campos do grupo que ainda são mostrados (os gerenciados pelo editor são ocultados)
            const activeDistribuidora = localFields.distribuidora || ''
            const visibleFields = (isMod
              ? groupFields.filter(f => !MODULOS_MANAGED_FIELDS.has(f.key))
              : isInv
              ? groupFields.filter(f => !INVERSORES_MANAGED_FIELDS.has(f.key))
              : groupFields
            ).filter(f => {
              if (f.onlyForDistribuidoras && !f.onlyForDistribuidoras.includes(activeDistribuidora)) return false
              if (f.hideForDistribuidoras && f.hideForDistribuidoras.includes(activeDistribuidora)) return false
              return true
            });

            return (
            <div key={groupName}>
              <h3
                className="flex items-center justify-between mb-3 sticky top-0 bg-background py-2 z-10 border-b border-gray-100 dark:border-gray-800 cursor-pointer select-none"
                onClick={() => toggleGroup(groupName)}
              >
                <span className="flex items-center gap-2">
                  {isGroupOpen ? <ChevronDown className="h-3.5 w-3.5 text-gray-400 flex-shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 text-gray-400 flex-shrink-0" />}
                  <span className="w-1 h-4 rounded-full bg-blue-500 dark:bg-blue-400 inline-block flex-shrink-0" />
                  <span className="text-sm font-bold text-gray-800 dark:text-gray-100 tracking-tight">{groupName}</span>
                </span>
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded-full">
                  {visibleFields.filter(f => isFieldFilled(f.key)).length}/{visibleFields.length}
                </span>
              </h3>
              {!isGroupOpen ? null : (<>
              {groupName === 'Módulos Fotovoltaicos' && modulosDefinidos > 0 && localFields.potencia && Math.abs((modulosDefinidos * parseFloat(String(localFields.modulos_potencia_wp || '0')) / 1000) - parseFloat(String(localFields.potencia || '0'))) > (parseFloat(String(localFields.potencia || '0')) * 0.1) && (
                <div className="mb-3 rounded-md border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3">
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    <AlertCircle className="h-3.5 w-3.5 inline mr-1" />
                    A potência calculada a partir dos módulos ({((modulosDefinidos * parseFloat(String(localFields.modulos_potencia_wp || '0'))) / 1000).toFixed(2)} kWp) diverge da Potência do projeto (<strong>{localFields.potencia} kWp</strong>). Confira a quantidade e a potência unitária dos módulos.
                  </p>
                </div>
              )}
              {groupName === 'Padrão de Entrada' && localFields.tipo_conexao === 'Trifásico' && localFields.tensao_atendimento === '127/220' && (
                <div className="mb-3 rounded-md border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3">
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    <AlertCircle className="h-3.5 w-3.5 inline mr-1" />
                    Conexão <strong>Trifásica</strong> com Tensão de Atendimento <strong>127/220 V</strong> é uma combinação incomum — confirme os dados junto à distribuidora.
                  </p>
                </div>
              )}
              {groupName === 'Dados do Cliente' && copyBannerData && !copyBannerDismissed && (
                <div className="mb-3 rounded-md border border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20 p-3 flex items-center justify-between gap-3">
                  <p className="text-xs text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                    <Copy className="h-3.5 w-3.5 flex-shrink-0" />
                    Encontramos outro projeto deste cliente com dados de endereço/contato preenchidos. Deseja copiá-los?
                  </p>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={applyCopyBannerData}>Copiar dados</Button>
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setCopyBannerDismissed(true)}>Dispensar</Button>
                  </div>
                </div>
              )}
              {groupName === 'Responsável Legal' && (
                <div className="mb-3 space-y-2">
                  <div className="rounded-md border border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20 p-3">
                    <p className="text-xs text-blue-700 dark:text-blue-300">
                      <Info className="h-3.5 w-3.5 inline mr-1" />
                      Nome, e-mail e telefone do responsável legal são preenchidos automaticamente com os dados do Responsável Técnico.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="use-outro-responsavel-legal"
                      checked={useOutroResponsavelLegal}
                      onCheckedChange={(checked) => {
                        const isChecked = !!checked;
                        setUseOutroResponsavelLegal(isChecked);
                        if (!isChecked) {
                          setLocalFields(prev => ({
                            ...prev,
                            responsavel_legal_nome: prev.responsavel_nome || '',
                            ...(prev.responsavel_email ? { responsavel_legal_email: prev.responsavel_email } : {}),
                            ...(responsavelPrefs?._telefone ? { responsavel_legal_telefone: formatPhone(responsavelPrefs._telefone) } : {}),
                          }));
                        } else {
                          setLocalFields(prev => ({
                            ...prev,
                            responsavel_legal_nome: '',
                            responsavel_legal_email: '',
                            responsavel_legal_telefone: '',
                          }));
                        }
                      }}
                    />
                    <Label htmlFor="use-outro-responsavel-legal" className="text-xs text-gray-600 dark:text-gray-400 cursor-pointer">
                      Utilizar outro responsável legal (diferente do técnico)
                    </Label>
                  </div>
                </div>
              )}
              {groupName === 'Responsável Técnico' && (
                <div className="mb-3 space-y-2">
                  {responsavelLoading ? (
                    <p className="text-xs text-gray-400 italic">Carregando dados das preferências...</p>
                  ) : !responsavelPrefs ? (
                    <div className="rounded-md border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3">
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        <AlertCircle className="h-3.5 w-3.5 inline mr-1" />
                        Nenhum responsável técnico cadastrado nas <strong>Preferências &gt; Documentos</strong>. Preencha os campos abaixo manualmente.
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="use-outro-responsavel"
                        checked={useOutroResponsavel}
                        onCheckedChange={(checked) => {
                          const isChecked = !!checked;
                          setUseOutroResponsavel(isChecked);
                          if (isChecked) {
                            setLocalFields(prev => ({
                              ...prev,
                              responsavel_nome: '',
                              responsavel_profissao: '',
                              responsavel_registro: '',
                            }));
                          } else if (responsavelPrefs) {
                            setLocalFields(prev => ({ ...prev, ...responsavelPrefs }));
                          }
                        }}
                      />
                      <Label htmlFor="use-outro-responsavel" className="text-xs text-gray-600 dark:text-gray-400 cursor-pointer">
                        Utilizar dados de outro responsável técnico
                      </Label>
                    </div>
                  )}
                </div>
              )}
              {/* Editor de lista de módulos */}
              {isMod && (
                <div className="mb-3">
                  <div className="mb-3 rounded-md border border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20 p-3">
                    <p className="text-xs text-blue-700 dark:text-blue-300">
                      <Info className="h-3.5 w-3.5 inline mr-1" />
                      As strings de cada inversor são configuradas na seção <strong>Inversores Fotovoltaicos</strong>.
                    </p>
                  </div>
                  <EquipamentoListEditor
                    tipo="modulo"
                    items={modulosList}
                    onChange={setModulosList}
                    hideStrings={true}
                    onAfterCatalogSave={handleAfterCatalogSave}
                    showStatus={fields.setup_e_ampliacao === 'sim'}
                  />
                </div>
              )}
              {/* Editor de lista de inversores */}
              {isInv && (
                <div className="mb-3">
                  {missingInv > 0 ? (
                    <div className="mb-3 rounded-md border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3">
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        <Info className="h-3.5 w-3.5 inline mr-1" />
                        O projeto foi configurado com <strong>{setupInvQty}</strong> {setupInvQty === 1 ? 'inversor' : 'inversores'} — você adicionou <strong>{invStringsStats.totalUnits}</strong>. Adicione mais <strong>{missingInv}</strong> à lista abaixo.
                      </p>
                    </div>
                  ) : (
                    <div className="mb-3 rounded-md border border-blue-100 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 p-3">
                      <p className="text-xs text-blue-600 dark:text-blue-400">
                        <Info className="h-3.5 w-3.5 inline mr-1" />
                        Inversor: <strong>{invStringsStats.configured}</strong> de <strong>{invStringsStats.totalUnits}</strong> {invStringsStats.totalUnits === 1 ? 'inversor configurado' : 'inversores configurados'}
                      </p>
                    </div>
                  )}
                  {modulosDefinidos > 0 && (
                    <div className={`mb-3 rounded-md border p-3 ${modulosDefinidos === modulosAlocados ? 'border-green-200 dark:border-green-700 bg-green-50 dark:bg-green-900/20' : 'border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20'}`}>
                      <p className={`text-xs ${modulosDefinidos === modulosAlocados ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}>
                        <Info className="h-3.5 w-3.5 inline mr-1" />
                        Módulos definidos: <strong>{modulosDefinidos}</strong> | Alocados nas strings: <strong>{modulosAlocados}</strong>
                        {modulosDefinidos !== modulosAlocados && (
                          <> | Diferença: <strong>{modulosAlocados > modulosDefinidos ? '+' : ''}{modulosAlocados - modulosDefinidos}</strong></>
                        )}
                      </p>
                    </div>
                  )}
                  {fields.setup_configuracao_saidas === 'agrupadas' && isMultiInv && (
                    <div className={`mb-3 rounded-md border p-3 ${
                      (localFields.disjuntor_quadro_ca_corrente_a && localFields.disjuntor_quadro_ca_polos)
                        ? 'border-green-200 dark:border-green-700 bg-green-50 dark:bg-green-900/20'
                        : 'border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20'
                    }`}>
                      <p className={`text-xs ${
                        (localFields.disjuntor_quadro_ca_corrente_a && localFields.disjuntor_quadro_ca_polos)
                          ? 'text-green-700 dark:text-green-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}>
                        <Info className="h-3.5 w-3.5 inline mr-1" />
                        Disjuntor Geral do Quadro CA:{' '}
                        {(localFields.disjuntor_quadro_ca_corrente_a && localFields.disjuntor_quadro_ca_polos)
                          ? <><strong>{localFields.disjuntor_quadro_ca_corrente_a} A — {localFields.disjuntor_quadro_ca_polos} polo(s)</strong></>
                          : <><strong>não definido</strong> — preencha abaixo após a lista de inversores.</>
                        }
                      </p>
                    </div>
                  )}
                  <EquipamentoListEditor
                    tipo="inversor"
                    items={inversoresList}
                    onChange={setInversoresList}
                    modulosList={modulosList}
                    onAfterCatalogSave={handleAfterCatalogSave}
                    showStatus={fields.setup_e_ampliacao === 'sim'}
                  />
                  {/* Disjuntor CA Geral do Quadro de Proteção CA — apenas quando saídas agrupadas */}
                  {fields.setup_configuracao_saidas === 'agrupadas' && (
                    <div className="mt-4 rounded-lg border border-blue-200 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/20 p-4">
                      <p className="text-xs font-bold text-blue-800 dark:text-blue-300 mb-1 flex items-center gap-1.5">
                        <Zap className="h-3.5 w-3.5" />
                        Disjuntor CA Geral — Quadro de Proteção CA
                      </p>
                      <p className="text-xs text-blue-600 dark:text-blue-400 mb-3">
                        As saídas estão agrupadas em um único Quadro CA. Informe o disjuntor geral desse quadro.
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">
                            Corrente [A] <span className="text-red-500">*</span>
                          </Label>
                          <Select
                            value={localFields.disjuntor_quadro_ca_corrente_a || ''}
                            onValueChange={(v) => setLocalFields(prev => ({ ...prev, disjuntor_quadro_ca_corrente_a: v }))}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Selecione..." />
                            </SelectTrigger>
                            <SelectContent>
                              {['10','16','20','25','30','32','40','50','60','63','70','80','100','125','150','175','200','250'].map(v => (
                                <SelectItem key={v} value={v}>{v} A</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">
                            Nº de Polos <span className="text-red-500">*</span>
                          </Label>
                          <Select
                            value={localFields.disjuntor_quadro_ca_polos || ''}
                            onValueChange={(v) => setLocalFields(prev => ({ ...prev, disjuntor_quadro_ca_polos: v }))}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Selecione..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">1</SelectItem>
                              <SelectItem value="2">2</SelectItem>
                              <SelectItem value="3">3</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <p className="text-xs font-semibold text-blue-700 dark:text-blue-300 mt-4 mb-2">Cabeamento — Quadro CA → QGBT</p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">Seção Transversal (mm²)</Label>
                          <Input
                            className="h-8 text-xs"
                            placeholder="Ex: 10"
                            value={localFields.cabo_quadro_ca_secao_mm2 || ''}
                            onChange={e => setLocalFields(prev => ({ ...prev, cabo_quadro_ca_secao_mm2: e.target.value }))}
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">Cap. de Corrente (A)</Label>
                          <Input
                            className="h-8 text-xs"
                            placeholder="Ex: 54"
                            value={localFields.cabo_quadro_ca_capacidade_corrente_a || ''}
                            onChange={e => setLocalFields(prev => ({ ...prev, cabo_quadro_ca_capacidade_corrente_a: e.target.value }))}
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">Fator de Temperatura</Label>
                          <Select
                            value={localFields.cabo_quadro_ca_fator_temperatura || ''}
                            onValueChange={(v) => setLocalFields(prev => ({ ...prev, cabo_quadro_ca_fator_temperatura: v }))}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Selecione..." />
                            </SelectTrigger>
                            <SelectContent>
                              {[
                                { value: '1,06', label: '1,06 (PVC 25ºC)' },
                                { value: '1,04', label: '1,04 (EPR 25ºC)' },
                                { value: '0,96', label: '0,96 (EPR 35ºC)' },
                                { value: '0,94', label: '0,94 (PVC 35ºC)' },
                                { value: '0,91', label: '0,91 (EPR 40ºC)' },
                                { value: '0,87', label: '0,87 (PVC/EPR 45ºC)' },
                                { value: '0,82', label: '0,82 (EPR 50ºC)' },
                                { value: '0,79', label: '0,79 (PVC 45ºC)' },
                                { value: '0,71', label: '0,71 (PVC 50ºC)' },
                              ].map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">Fator de Agrupamento</Label>
                          <Select
                            value={localFields.cabo_quadro_ca_fator_agrupamento || ''}
                            onValueChange={(v) => setLocalFields(prev => ({ ...prev, cabo_quadro_ca_fator_agrupamento: v }))}
                          >
                            <SelectTrigger className="h-8 text-xs">
                              <SelectValue placeholder="Selecione..." />
                            </SelectTrigger>
                            <SelectContent>
                              {AGRUPAMENTO_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {groupName === 'Energisa GD' && (
                <div className="mb-4">
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">Relação de Carga</p>
                  <div className="mb-3 rounded-md border border-blue-200 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/20 p-3">
                    <p className="text-xs text-blue-700 dark:text-blue-300">
                      <Info className="h-3.5 w-3.5 inline mr-1" />
                      Usada na Folha 2 do Formulário de Solicitação de Acesso (Relação de Carga e Cálculo de Demanda). Potência total e demanda de cada linha são calculadas automaticamente.
                    </p>
                  </div>
                  <RelacaoCargasEditor items={cargasList} onChange={setCargasList} />
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-3">
                {visibleFields.map(field => {
                  const invalid = isFieldInvalid(field);
                  const fromCadastro = !invalid && isFieldFromCadastro(field.key);
                  const isMatch = fieldMatchesSearch(field);
                  return (
                  <Fragment key={field.key}>
                  <div
                    ref={(el) => { fieldRefs.current[field.key] = el; }}
                    tabIndex={-1}
                    className={`flex items-start gap-3 group rounded-md -mx-1 px-1 py-0.5 transition-colors ${field.span2 ? 'lg:col-span-2' : ''} ${isMatch ? 'ring-1 ring-blue-300 dark:ring-blue-700 bg-blue-50/50 dark:bg-blue-950/20' : ''} ${searchTerm.trim() && !isMatch ? 'opacity-40' : ''}`}
                  >
                    <div className="mt-2">
                      {getStatusIcon(field)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        {field.icon}
                        <Label className="text-xs font-medium text-gray-600 dark:text-gray-400">
                          {field.label}
                          {field.required && <span className="text-red-500 ml-0.5">*</span>}
                        </Label>
                        {field.help && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <HelpCircle className="h-3 w-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 cursor-help flex-shrink-0" />
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs text-xs">{field.help}</TooltipContent>
                          </Tooltip>
                        )}
                        {fromCadastro && (
                          <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 font-normal text-gray-500 dark:text-gray-400">
                            do cadastro
                          </Badge>
                        )}
                      </div>
                      {reviewMode ? (
                        <p className="text-sm text-gray-700 dark:text-gray-300 min-h-8 flex items-center px-0.5">
                          {skippedFields.has(field.key)
                            ? <span className="italic text-gray-400">Não incluído</span>
                            : (getFieldValue(field.key) || <span className="italic text-gray-400">Vazio</span>)}
                        </p>
                      ) : renderFieldInput(field)}
                      {invalid && (
                        <p className="text-xs text-orange-600 dark:text-orange-400 mt-1">
                          {FIELD_VALIDATION_MESSAGES[field.validate as string]}
                        </p>
                      )}
                    </div>
                    {!field.required && !reviewMode && field.group !== 'Energisa GD' && (
                      <div className="flex items-center gap-1.5 mt-7 flex-shrink-0">
                        <Checkbox
                          id={`skip-${field.key}`}
                          checked={skippedFields.has(field.key)}
                          onCheckedChange={() => toggleSkip(field.key)}
                        />
                        <Label htmlFor={`skip-${field.key}`} className="text-xs text-gray-400 whitespace-nowrap cursor-pointer">
                          Não incluir
                        </Label>
                      </div>
                    )}
                  </div>
                  {groupName === 'Dimensionamento dos Cabos CC' && field.key === 'cabo_cc_metodo_instalacao' && localFields.cabo_cc_metodo_instalacao === 'C1' && (
                    <div className="lg:col-span-2 rounded-lg border border-blue-200 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/20 p-4">
                      <p className="text-xs font-bold text-blue-800 dark:text-blue-300 mb-1 flex items-center gap-1.5">
                        <Zap className="h-3.5 w-3.5" />
                        Arranjo dos Cabos Unipolares — Método C1
                      </p>
                      <p className="text-xs text-blue-600 dark:text-blue-400 mb-3">
                        Método C1 (cabos instalados ao livre) exige informar o arranjo dos cabos unipolares e se ficam protegidos ou expostos ao sol.
                      </p>
                      <div>
                        <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">
                          Arranjo <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={localFields.cabo_cc_metodo_instalacao_arranjo || ''}
                          onValueChange={(v) => setLocalFields(prev => ({ ...prev, cabo_cc_metodo_instalacao_arranjo: v }))}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Selecione..." />
                          </SelectTrigger>
                          <SelectContent position="popper" side="bottom" className="max-h-60">
                            <SelectGroup>
                              <SelectLabel>Protegido do Sol</SelectLabel>
                              <SelectItem value="1_protegido">1) Dois cabos unipolares encostados um ao outro, na horizontal</SelectItem>
                              <SelectItem value="2_protegido">2) Dois cabos unipolares encostados um ao outro, na vertical</SelectItem>
                              <SelectItem value="3_protegido">3) Dois cabos unipolares espaçados em, pelo menos 0,75 x diâmetro externo</SelectItem>
                              <SelectItem value="4_protegido">4) Dois cabos unipolares espaçados em, pelo menos um diâmetro externo, na vertical</SelectItem>
                            </SelectGroup>
                            <SelectGroup>
                              <SelectLabel>Exposto ao Sol</SelectLabel>
                              <SelectItem value="1_exposto">1) Dois cabos unipolares encostados um ao outro, na horizontal</SelectItem>
                              <SelectItem value="2_exposto">2) Dois cabos unipolares encostados um ao outro, na vertical</SelectItem>
                              <SelectItem value="3_exposto">3) Dois cabos unipolares espaçados em, pelo menos 0,75 x diâmetro externo</SelectItem>
                              <SelectItem value="4_exposto">4) Dois cabos unipolares espaçados em, pelo menos um diâmetro externo, na vertical</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )}
                  {groupName === 'Dimensionamento dos Cabos CC' && field.key === 'cabo_cc_metodo_instalacao' && localFields.cabo_cc_metodo_instalacao === 'C2' && (
                    <div className="lg:col-span-2 rounded-lg border border-blue-200 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/20 p-4">
                      <p className="text-xs font-bold text-blue-800 dark:text-blue-300 mb-1 flex items-center gap-1.5">
                        <Zap className="h-3.5 w-3.5" />
                        Profundidade — Método C2
                      </p>
                      <p className="text-xs text-blue-600 dark:text-blue-400 mb-3">
                        Método C2 (cabo diretamente enterrado) exige informar a profundidade de instalação do cabo.
                      </p>
                      <div>
                        <Label className="text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 block">
                          Profundidade <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={localFields.cabo_cc_metodo_instalacao_profundidade || ''}
                          onValueChange={(v) => setLocalFields(prev => ({ ...prev, cabo_cc_metodo_instalacao_profundidade: v }))}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Selecione..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="0,5">0,5 m</SelectItem>
                            <SelectItem value="0,6">0,6 m</SelectItem>
                            <SelectItem value="0,7">0,7 m</SelectItem>
                            <SelectItem value="0,8">0,8 m</SelectItem>
                            <SelectItem value="0,9">0,9 m</SelectItem>
                            <SelectItem value="1,00">1,00 m</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  )}
                  </Fragment>
                  );
                })}
              </div>
              {groupName === 'Dados do Projeto' && localFields.havera_beneficiarias === true && (
                <BeneficiariasRateioSection
                  formaAlocacao={localFields.forma_alocacao_creditos}
                  beneficiarias={localFields.rateio_beneficiarias || []}
                  onChangeFormaAlocacao={(v) => handleFieldChange('forma_alocacao_creditos', v)}
                  onChangeBeneficiarias={(list) => handleFieldChange('rateio_beneficiarias', list)}
                />
              )}
              </>)}
            </div>
            );
          })}
        </div>

        <DialogFooter className="mt-4 border-t pt-4">
          <Button variant="ghost" onClick={onClose} disabled={isSaving}>
            <X className="h-4 w-4 mr-1" /> Fechar
          </Button>
          <Button onClick={handleSave} disabled={isSaving} className="bg-green-600 hover:bg-green-700 text-white">
            <Save className="h-4 w-4 mr-1" />
            {isSaving ? 'Salvando...' : 'Salvar Progresso'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <LogoPickerDialog
      open={logoPickerOpen}
      onClose={() => setLogoPickerOpen(false)}
      logoEmpresaUrlPadrao={logoEmpresaUrlPadrao}
      nomeSugerido={localFields.nomeClienteFinal || ''}
      onSelect={(url) => { handleFieldChange('logo_documentos_url', url); setLogoPickerOpen(false); }}
    />
    </TooltipProvider>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Modal de seleção de logo (empresa, galeria do tenant ou upload direto) —
// usado pelo campo "Logo nos Documentos" (grupo "Logo nas Pranchas").
// ═══════════════════════════════════════════════════════════════════════════
interface LogoPickerDialogProps {
  open: boolean;
  onClose: () => void;
  logoEmpresaUrlPadrao?: string;
  nomeSugerido?: string;
  onSelect: (url: string) => void;
}

function LogoPickerDialog({ open, onClose, logoEmpresaUrlPadrao, nomeSugerido, onSelect }: LogoPickerDialogProps) {
  const [items, setItems] = useState<TenantLogoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [nome, setNome] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setNome(nomeSugerido || '');
    setLoading(true);
    fetch('/api/admin/config/logos')
      .then(res => res.json())
      .then(json => { if (json.success) setItems(json.items || []); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open, nomeSugerido]);

  const handleUpload = async (file: File) => {
    const nomeFinal = nome.trim();
    if (!nomeFinal) {
      toast({ title: 'Informe um nome para a logo', description: 'Ex: o nome do cliente.', variant: 'destructive' });
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('nome', nomeFinal);
      const res = await fetch('/api/admin/config/logos', { method: 'POST', body: form });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Erro ao enviar logo');
      setItems(prev => [json.item, ...prev]);
      onSelect(json.item.url);
    } catch (err: any) {
      toast({ title: 'Erro ao enviar logo', description: err.message, variant: 'destructive' });
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Escolher logo para os documentos</DialogTitle>
          <DialogDescription>
            Usada no selo do Diagrama Unifilar, Diagrama de Blocos, Planta de Situação e Padrão de Entrada deste projeto.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2">PADRÃO</p>
            <button
              type="button"
              onClick={() => onSelect('')}
              className="flex w-full items-center gap-3 rounded-md border border-gray-200 p-2.5 text-left hover:border-blue-400 hover:bg-blue-50 dark:border-gray-700 dark:hover:bg-blue-900/20"
            >
              <div className="flex h-12 w-20 flex-shrink-0 items-center justify-center overflow-hidden rounded bg-white border border-gray-100">
                {logoEmpresaUrlPadrao ? (
                  <img src={logoEmpresaUrlPadrao} alt="Logo da empresa" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-[9px] text-gray-400">Sem logo</span>
                )}
              </div>
              <span className="text-sm font-medium">Logo da Empresa (padrão)</span>
            </button>
          </div>

          <div>
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2">LOGOS DE CLIENTES</p>
            {loading ? (
              <p className="text-xs text-gray-400 italic">Carregando...</p>
            ) : items.length === 0 ? (
              <p className="text-xs text-gray-400 italic">Nenhuma logo de cliente cadastrada ainda.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item.url)}
                    className="flex flex-col items-center gap-1 rounded-md border border-gray-200 p-2 hover:border-blue-400 hover:bg-blue-50 dark:border-gray-700 dark:hover:bg-blue-900/20"
                  >
                    <div className="flex h-12 w-full items-center justify-center overflow-hidden rounded bg-white border border-gray-100">
                      <img src={item.url} alt={item.nome} className="max-h-full max-w-full object-contain" />
                    </div>
                    <span className="w-full truncate text-center text-[11px] font-medium">{item.nome}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-md border border-dashed border-gray-300 dark:border-gray-700 p-3 space-y-2">
            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">ENVIAR NOVA LOGO</p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Nome do cliente"
                className="h-9 flex-1 min-w-[160px] rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(f); e.target.value = ''; }}
                disabled={uploading}
              />
              <Button type="button" size="sm" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Upload className="h-3.5 w-3.5 mr-1" />}
                {uploading ? 'Enviando...' : 'Selecionar imagem'}
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function useConferirProgress(fields: Record<string, any>): { filled: number; total: number } {
  return useMemo(() => {
    const activeDistribuidora = fields.distribuidora || '';
    const visibleFields = FIELD_DEFINITIONS.filter(f => {
      if (f.onlyForDistribuidoras && !f.onlyForDistribuidoras.includes(activeDistribuidora)) return false;
      if (f.hideForDistribuidoras && f.hideForDistribuidoras.includes(activeDistribuidora)) return false;
      return true;
    });
    const requiredFields = visibleFields.filter(f => f.required);
    let filled = 0;
    for (const f of requiredFields) {
      const val = fields[f.key];
      if (f.key === 'havera_beneficiarias') {
        if (val === true || val === false) filled++;
      } else if (typeof val === 'number') {
        if (val > 0) filled++;
      } else if (val && String(val).trim() !== '') {
        filled++;
      }
    }
    return { filled, total: requiredFields.length };
  }, [fields]);
}
