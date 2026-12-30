/**
 * Gera, em memória, um .zip com todos os documentos disponíveis para o
 * projeto/distribuidora selecionados — mesma lógica de disponibilidade
 * (por distribuidora e modalidade de compensação) já usada nos cards de
 * template em expanded-project-view.tsx, e os mesmos componentes PDF que
 * cada pré-visualização individual usa para gerar seu PDF.
 */
import { pdf } from '@react-pdf/renderer';
import React from 'react';

async function fetchPlacaAdvertencia(
  distribuidora: string,
  preferSemMedidas: boolean
): Promise<{ nome: string; imagem_url: string } | null> {
  try {
    const params = new URLSearchParams({ distribuidora, categoria: 'placa_advertencia' });
    const res = await fetch(`/api/acervo-tecnico?${params.toString()}`);
    const result = await res.json();
    const items = result.data || [];
    const escolhida = preferSemMedidas
      ? (items.find((it: any) => String(it.nome || '').toLowerCase().includes('sem medidas')) || items[0])
      : items[0];
    return escolhida?.imagem_url ? { nome: escolhida.nome, imagem_url: escolhida.imagem_url } : null;
  } catch {
    return null;
  }
}

function temCoordenadas(pd: Record<string, any>): boolean {
  const utmX = parseFloat(String(pd.coord_utm_x || '').replace(',', '.')) || null;
  const utmY = parseFloat(String(pd.coord_utm_y || '').replace(',', '.')) || null;
  const lat = parseFloat(String(pd.latitude || '').replace(',', '.')) || null;
  const lng = parseFloat(String(pd.longitude || '').replace(',', '.')) || null;
  return !!((utmX && utmY) || (lat && lng));
}

interface GeradorDocumento {
  label: string;
  fileName: string;
  gerar: () => Promise<Blob>;
}

export interface ResultadoGeracaoZip {
  zipBlob: Blob;
  incluidos: string[];
  pulados: { label: string; motivo: string }[];
}

export async function gerarTodosDocumentosZip(
  projectData: Record<string, any>,
  distribuidora: string,
  clientName: string
): Promise<ResultadoGeracaoZip> {
  const dist = (distribuidora || '').toLowerCase();
  const isCPFL = dist.includes('cpfl');
  const isEquatorial = dist.includes('equatorial');
  const isEnergisa = dist.includes('energisa');
  const modalidade = projectData.modalidade_compensacao;
  const nome = clientName || 'Projeto';

  const pulados: { label: string; motivo: string }[] = [];
  const geradores: GeradorDocumento[] = [];

  if (isEnergisa) {
    // Mesmo nome do download individual (EnergisaGDPreview): "<cliente>_UC_<uc>.pdf"
    const energisaCliente = projectData?.nomeClienteFinal || nome;
    const energisaUc = projectData?.conta_contrato;
    geradores.push({
      label: 'Solicitação de Acesso + Memorial + Levantamento de Carga (Energisa)',
      fileName: energisaUc
        ? `${energisaCliente}_UC_${energisaUc}.pdf`
        : `Formulário GD Energisa - ${energisaCliente}.pdf`,
      gerar: async () => {
        // Mesmo caminho do download individual: PDF do servidor a partir da
        // pré-visualização, com o PDF antigo (@react-pdf) como reserva.
        const { gerarEnergisaGDPdf } = await import('@/lib/utils/htmlPdfServer');
        const { blob } = await gerarEnergisaGDPdf(projectData);
        return blob;
      },
    });
  } else if (!isCPFL) {
    geradores.push({
      label: 'Formulário de Solicitação de Acesso',
      fileName: `Formulario de Solicitacao - ${nome}.pdf`,
      gerar: async () => {
        const { FormularioSolicitacaoPDF } = await import('@/components/templates/FormularioSolicitacaoPDF');
        return pdf(React.createElement(FormularioSolicitacaoPDF, { projectData })).toBlob();
      },
    });
  }

  if (isCPFL) {
    geradores.push({
      label: 'Anexo F — Formulário de Registro',
      fileName: `Anexo F - ${nome}.pdf`,
      gerar: async () => {
        const { AnexoFCPFLPDF } = await import('@/components/templates/AnexoFCPFLPDF');
        return pdf(React.createElement(AnexoFCPFLPDF, { projectData })).toBlob();
      },
    });
    // Anexo E tem checkboxes de "dispensa de fluxo" preenchidos manualmente
    // na pré-visualização (não são salvos no projeto) — aqui saem
    // desmarcados, igual abrir a pré-visualização pela 1ª vez sem tocar
    // em nada. Sinalizamos isso para quem for revisar o pacote.
    geradores.push({
      label: 'Anexo E — Formulário de Solicitação de Acesso',
      fileName: `Anexo E - ${nome}.pdf`,
      gerar: async () => {
        const { AnexoECPFLPDF } = await import('@/components/templates/AnexoECPFLPDF');
        return pdf(React.createElement(AnexoECPFLPDF, { projectData })).toBlob();
      },
    });
  }

  if (isEquatorial) {
    geradores.push({
      label: 'Memorial Descritivo',
      fileName: `Memorial Descritivo - ${nome}.pdf`,
      gerar: async () => {
        const { MemorialDescritivoPDF } = await import('@/components/templates/MemorialDescritivoPDF');
        const placaAdvertencia = await fetchPlacaAdvertencia(distribuidora, false);
        return pdf(React.createElement(MemorialDescritivoPDF, { projectData, placaAdvertencia })).toBlob();
      },
    });
  }

  if (isEnergisa) {
    geradores.push({
      label: 'Formulário de Registro — ANEEL',
      fileName: `Formulario de Registro ANEEL - ${nome}.pdf`,
      gerar: async () => {
        const { FormularioRegistroANEELPDF } = await import('@/components/templates/FormularioRegistroANEELPDF');
        const { shrinkPdfToOnePage } = await import('@/lib/utils/shrinkPdfToOnePage');
        const { blob } = await shrinkPdfToOnePage((scale) =>
          pdf(React.createElement(FormularioRegistroANEELPDF, { projectData, scale })).toBlob()
        );
        return blob;
      },
    });
    geradores.push({
      label: 'Detalhe do Padrão de Entrada',
      fileName: `Padrao de Entrada - ${nome}.pdf`,
      gerar: async () => {
        const { PadraoEntradaEnergisaPDF } = await import('@/components/templates/PadraoEntradaEnergisaPDF');
        return pdf(React.createElement(PadraoEntradaEnergisaPDF, { projectData })).toBlob();
      },
    });
  }

  geradores.push({
    label: 'Diagrama de Blocos',
    fileName: `Diagrama de Blocos - ${nome}.pdf`,
    gerar: async () => {
      const { DiagramaBlocosPDF } = await import('@/components/templates/DiagramaBlocosPDF');
      return pdf(React.createElement(DiagramaBlocosPDF, { projectData })).toBlob();
    },
  });

  geradores.push({
    label: 'Diagrama Unifilar',
    fileName: `Diagrama Unifilar - ${nome}.pdf`,
    gerar: async () => {
      const { DiagramaUnifilarA4PDF } = await import('@/components/templates/DiagramaUnifilarA4PDF');
      const placaAdvertencia = await fetchPlacaAdvertencia(distribuidora, isEquatorial);
      return pdf(React.createElement(DiagramaUnifilarA4PDF, { projectData, placaAdvertencia })).toBlob();
    },
  });

  if (temCoordenadas(projectData)) {
    geradores.push({
      label: 'Planta de Situação',
      fileName: `Planta de Situacao - ${nome}.pdf`,
      gerar: async () => {
        const { PlantaSituacaoA4PDF } = await import('@/components/templates/PlantaSituacaoA4PDF');
        return pdf(React.createElement(PlantaSituacaoA4PDF, { projectData })).toBlob();
      },
    });
  } else {
    pulados.push({ label: 'Planta de Situação', motivo: 'sem coordenadas (UTM ou latitude/longitude) preenchidas no projeto' });
  }

  if (isEquatorial && modalidade === 'Autoconsumo Remoto') {
    geradores.push({
      label: 'Lista de Rateio',
      fileName: `Lista de Rateio - ${nome}.pdf`,
      gerar: async () => {
        const { ListaRateioEquatorialPDF } = await import('@/components/templates/ListaRateioEquatorialPDF');
        return pdf(React.createElement(ListaRateioEquatorialPDF, { projectData })).toBlob();
      },
    });
  }

  if (isCPFL && ['Autoconsumo Remoto', 'Geração Compartilhada'].includes(modalidade)) {
    geradores.push({
      label: 'Anexo G.1 — Lista de Rateio',
      fileName: `Anexo G1 - ${nome}.pdf`,
      gerar: async () => {
        const { AnexoG1CPFLPDF } = await import('@/components/templates/AnexoG1CPFLPDF');
        return pdf(React.createElement(AnexoG1CPFLPDF, { projectData })).toBlob();
      },
    });
  }

  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const incluidos: string[] = [];

  for (const doc of geradores) {
    try {
      const blob = await doc.gerar();
      zip.file(doc.fileName, blob);
      incluidos.push(doc.label);
    } catch (err: any) {
      pulados.push({ label: doc.label, motivo: `erro ao gerar: ${err?.message || 'desconhecido'}` });
    }
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return { zipBlob, incluidos, pulados };
}
