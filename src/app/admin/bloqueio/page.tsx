'use client';

import { useEffect, useState } from 'react';
import { billingFetch } from '@/lib/billing/billingFetch';
import { CreditCard, AlertTriangle, ArrowRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function BloqueioPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Lido da URL no navegador (o middleware manda ?motivo=teste). Só muda o texto e o
  // botão: quem decide se a conta pode assinar é o servidor.
  const [isTrial, setIsTrial] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setIsTrial(params.get('motivo') === 'teste');

    // Volta do checkout: confirma o pagamento direto na Stripe, sem esperar o webhook.
    const sessionId = params.get('session_id');
    if (!sessionId) return;
    setConfirming(true);
    (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch('/api/stripe/sync-payment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId }),
          });
          const data = await res.json();
          if (data.success && data.data?.subscription_status === 'active') {
            window.location.href = '/admin/assinaturas';
            return;
          }
        } catch {
          // tenta de novo
        }
        await new Promise(r => setTimeout(r, 3000));
      }
      setConfirming(false);
      setError('Ainda não recebemos a confirmação do pagamento. Aguarde alguns minutos e recarregue a página.');
    })();
  }, []);

  async function handlePortal() {
    setLoading(true);
    setError(null);
    try {
      const res = await billingFetch('/api/billing/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnUrl: window.location.origin + '/admin/assinaturas' }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        setError('Não foi possível abrir o portal de pagamento. Tente novamente ou entre em contato com o suporte.');
        setLoading(false);
      }
    } catch {
      setError('Erro ao conectar. Verifique sua conexão e tente novamente.');
      setLoading(false);
    }
  }

  async function handleSubscribe() {
    setLoading(true);
    setError(null);
    try {
      const slug = window.location.hostname.split('.')[0];
      const res = await fetch('/api/billing/reactivate-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        setError('Não foi possível abrir a página de pagamento. Tente novamente ou entre em contato com o suporte.');
        setLoading(false);
      }
    } catch {
      setError('Erro ao conectar. Verifique sua conexão e tente novamente.');
      setLoading(false);
    }
  }

  const busy = loading || confirming;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-4">
      <div className="max-w-lg w-full">
        <div className="bg-white/5 backdrop-blur-sm rounded-2xl shadow-2xl border border-white/10 overflow-hidden">
          <div className="bg-gradient-to-r from-red-500/20 to-orange-500/20 p-8 text-center border-b border-white/10">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-red-500/20 mb-4">
              <AlertTriangle className="h-10 w-10 text-red-400" />
            </div>
            <h1 className="text-3xl font-bold text-white mb-2">
              {isTrial ? 'Teste grátis encerrado' : 'Acesso Suspenso'}
            </h1>
            <p className="text-slate-300 text-base">
              {isTrial
                ? 'O período de teste grátis terminou.'
                : 'O acesso foi suspenso por falha no pagamento da assinatura.'}
            </p>
          </div>

          <div className="p-8 space-y-6">
            <p className="text-slate-300 text-sm leading-relaxed text-center">
              {isTrial
                ? 'Seus projetos e dados continuam guardados. Assine um plano para voltar a usar a plataforma.'
                : 'Após múltiplas tentativas de cobrança sem sucesso, o acesso ao painel foi temporariamente suspenso. Regularize a forma de pagamento para restaurar o acesso imediatamente.'}
            </p>

            <div className="bg-blue-900/20 border border-blue-500/30 rounded-xl p-5">
              <h2 className="text-sm font-semibold text-blue-300 mb-1 flex items-center gap-2">
                <CreditCard className="h-4 w-4" />
                Como restaurar o acesso
              </h2>
              <p className="text-slate-300 text-sm">
                {isTrial
                  ? 'Clique no botão abaixo para assinar. Após o pagamento ser aprovado, o acesso é liberado automaticamente em instantes.'
                  : 'Clique no botão abaixo para atualizar ou trocar seu cartão de crédito. Após o pagamento ser aprovado, o acesso será restaurado automaticamente em instantes.'}
              </p>
            </div>

            {error && (
              <p className="text-red-400 text-sm text-center">{error}</p>
            )}

            <Button
              onClick={isTrial ? handleSubscribe : handlePortal}
              disabled={busy}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-3 text-base font-medium"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {confirming ? 'Confirmando pagamento...' : isTrial ? 'Abrindo pagamento...' : 'Abrindo portal...'}
                </>
              ) : (
                <>
                  <CreditCard className="h-4 w-4 mr-2" />
                  {isTrial ? 'Assinar agora' : 'Atualizar forma de pagamento'}
                  <ArrowRight className="h-4 w-4 ml-2" />
                </>
              )}
            </Button>

            <p className="text-slate-500 text-xs text-center">
              Dúvidas?{' '}
              <a
                href="mailto:suporte@gerenciamentofotovoltaico.com.br"
                className="text-blue-400 hover:text-blue-300"
              >
                suporte@gerenciamentofotovoltaico.com.br
              </a>
            </p>
          </div>
        </div>
        <p className="text-center text-slate-500 text-sm mt-6">
          SGF Multi-Tenant © {new Date().getFullYear()}
        </p>
      </div>
    </div>
  );
}
