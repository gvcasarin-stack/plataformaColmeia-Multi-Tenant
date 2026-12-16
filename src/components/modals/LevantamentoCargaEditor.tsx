'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plus, Trash2 } from 'lucide-react';

// Mesma estrutura de CargaRow usada no Memorial Descritivo (Equatorial) — Tabela 2
// (Levantamento de Carga). Mantida como tipo próprio aqui (em vez de importar do
// template de preview) para não acoplar o editor do Conferir Informações a um
// componente de documento.
export interface CargaRow {
  id: string;
  descricao: string;
  potencia_w: string;
  quantidade: string;
  fp: string;
  fd: string;
}

export const CARGA_LEVANTAMENTO_TEMPLATE: CargaRow[] = [
  { id: '1', descricao: 'Tomadas Uso Geral',      potencia_w: '100',  quantidade: '30', fp: '0,92', fd: '1' },
  { id: '2', descricao: 'Tomadas Uso Específico', potencia_w: '4500', quantidade: '1',  fp: '0,95', fd: '1' },
  { id: '3', descricao: 'Iluminação Geral',        potencia_w: '50',   quantidade: '10', fp: '0,90', fd: '1' },
];

function parseBR(val: string): number {
  return parseFloat(String(val).replace(',', '.')) || 0;
}

function fmtBR(val: number, decimals = 2): string {
  return val.toFixed(decimals).replace('.', ',');
}

function calcRow(row: CargaRow) {
  const A = parseBR(row.potencia_w);
  const B = parseBR(row.quantidade);
  const D = parseBR(row.fp);
  const F = parseBR(row.fd);
  const C = (A * B) / 1000;     // CI(kW)
  const E = D > 0 ? C / D : 0;  // CI(kVA)
  const G = C * F;              // D(kW)
  const H = E * F;              // D(kVA)
  return { C, E, G, H };
}

interface Props {
  items: CargaRow[];
  onChange: (items: CargaRow[]) => void;
}

export function LevantamentoCargaEditor({ items, onChange }: Props) {
  function addItem() {
    onChange([...items, { id: String(Date.now()), descricao: '', potencia_w: '', quantidade: '1', fp: '1', fd: '1' }]);
  }

  function removeItem(id: string) {
    onChange(items.filter(i => i.id !== id));
  }

  function updateItem(id: string, patch: Partial<CargaRow>) {
    onChange(items.map(i => i.id === id ? { ...i, ...patch } : i));
  }

  const totals = items.reduce(
    (acc, row) => {
      const { C, E, G, H } = calcRow(row);
      return { C: acc.C + C, E: acc.E + E, G: acc.G + G, H: acc.H + H };
    },
    { C: 0, E: 0, G: 0, H: 0 }
  );

  return (
    <div className="space-y-2">
      {items.map(item => {
        const { C, E, G, H } = calcRow(item);
        return (
          <div key={item.id} className="border border-gray-200 dark:border-gray-700 rounded-lg p-3">
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
              <div className="sm:col-span-2">
                <Label className="text-[11px] text-gray-500">Descrição</Label>
                <Input
                  value={item.descricao}
                  onChange={e => updateItem(item.id, { descricao: e.target.value })}
                  placeholder="Ex: Tomadas Uso Geral"
                  className="h-7 text-xs mt-0.5"
                />
              </div>
              <div>
                <Label className="text-[11px] text-gray-500">P (W)</Label>
                <Input
                  value={item.potencia_w}
                  onChange={e => updateItem(item.id, { potencia_w: e.target.value })}
                  placeholder="Ex: 100"
                  className="h-7 text-xs mt-0.5"
                />
              </div>
              <div>
                <Label className="text-[11px] text-gray-500">Quant.</Label>
                <Input
                  value={item.quantidade}
                  onChange={e => updateItem(item.id, { quantidade: e.target.value })}
                  placeholder="Ex: 30"
                  className="h-7 text-xs mt-0.5"
                />
              </div>
              <div>
                <Label className="text-[11px] text-gray-500">FP</Label>
                <Input
                  value={item.fp}
                  onChange={e => updateItem(item.id, { fp: e.target.value })}
                  placeholder="Ex: 0,92"
                  className="h-7 text-xs mt-0.5"
                />
              </div>
              <div className="flex items-end gap-1.5">
                <div className="flex-1">
                  <Label className="text-[11px] text-gray-500">FD</Label>
                  <Input
                    value={item.fd}
                    onChange={e => updateItem(item.id, { fd: e.target.value })}
                    placeholder="Ex: 1"
                    className="h-7 text-xs mt-0.5"
                  />
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0 text-gray-400 hover:text-red-500 shrink-0"
                  onClick={() => removeItem(item.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500 dark:text-gray-400">
              <span>CI: <strong className="text-gray-700 dark:text-gray-300">{fmtBR(C)} kW</strong> / <strong className="text-gray-700 dark:text-gray-300">{fmtBR(E)} kVA</strong></span>
              <span>D: <strong className="text-gray-700 dark:text-gray-300">{fmtBR(G)} kW</strong> / <strong className="text-gray-700 dark:text-gray-300">{fmtBR(H)} kVA</strong></span>
            </div>
          </div>
        );
      })}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={addItem}
        className="w-full border-dashed text-gray-500 hover:text-gray-700 hover:border-gray-400"
      >
        <Plus className="h-3.5 w-3.5 mr-1" />
        Adicionar Linha
      </Button>

      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-gray-700 dark:text-gray-300 pt-1">
          <span>CI total: {fmtBR(totals.C)} kW / {fmtBR(totals.E)} kVA</span>
          <span>D total: {fmtBR(totals.G)} kW / {fmtBR(totals.H)} kVA</span>
        </div>
      )}
    </div>
  );
}
