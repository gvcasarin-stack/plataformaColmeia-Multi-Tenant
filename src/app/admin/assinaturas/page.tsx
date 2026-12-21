'use client';

import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  CreditCard,
  Users,
  FolderOpen,
  Building2,
  HardDrive,
  Calendar,
  AlertTriangle,
  CheckCircle,
  TrendingUp,
  Star,
  Shield,
  BarChart3,
  Sparkles,
  Mail,
  FileText,
  Inbox,
  Crown,
  Download,
  ExternalLink,
  Receipt,
  Loader2,
  Gauge,
} from 'lucide-react';
import { useAuth } from '@/lib/hooks/useAuth';
import { billingFetch } from '@/lib/billing/billingFetch';
import { devLog } from '@/lib/utils/productionLogger';
import { openStripeCheckoutInNewTab } from '@/lib/stripe/client';
import { getStripePlans } from '@/lib/stripe/config';

// Interfaces para tipagem
interface Organization {
  id: string;
  name: string;
  tenant_id: string; // ✅ ADICIONADO: Campo tenant_id necessário para o Stripe
  plan_id: string;  // ✅ CORRIGIDO: Agora usa plan_id (UUID)
  plan_limits?: any; // Opcional pois pode não existir mais
  trial_start_date: string;
  trial_end_date: string;
  is_trial: boolean;
  subscription_status: string;
  subscription_cancel_at?: string | null;
  payment_method_added: boolean;
}

interface Plan {
  id: string;
  plan_code: string;
  name: string;
  price: number;
  max_projects: number;
  max_users: number;
  max_clients: number;
  max_storage_gb: number;
  api_calls_per_day: number;
  features: string[];
  description: string;
}

interface UsageStats {
  projects: { current: number; limit: number; percentage: number };
  users: { current: number; limit: number; percentage: number };
  clients: { current: number; limit: number; percentage: number };
  storage: { current: number; limit: number; percentage: number };
}

interface TrialInfo {
  isActive: boolean;
  daysRemaining: number;
  isExpired: boolean;
  isExpiringSoon: boolean;
  endDate: string;
}

export default function AssinaturasPage() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [currentPlan, setCurrentPlan] = useState<Plan | null>(null);
  const [usageStats, setUsageStats] = useState<UsageStats | null>(null);
  const [trialInfo, setTrialInfo] = useState<TrialInfo | null>(null);
  const [upgradeOptions, setUpgradeOptions] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [manualSyncAvailable, setManualSyncAvailable] = useState(false);
  const [stripePlans, setStripePlans] = useState<any>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [loadingPortal, setLoadingPortal] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const [tenantsBilling, setTenantsBilling] = useState<any[]>([]);
  const [loadingTenants, setLoadingTenants] = useState(false);
  const [tenantsFilter, setTenantsFilter] = useState('all');
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ updated: number; unchanged: number; errors: number; details?: { name: string; old: string; new: string; stripeStatus: string }[]; errorDetails?: { name: string; error: string }[]; unchangedDetails?: { name: string; stripeStatus: string; cancelAt: string | null; mappedTo: string }[]; held?: string[]; audit?: { name: string; reason: string }[]; trialBlocked?: string[] } | null>(null);

  const isSuperAdmin = user?.role === 'superadmin' || (user?.profile as any)?.role === 'superadmin';

  // Detectar sucesso no pagamento
  const paymentSuccess = searchParams.get('success') === 'true';
  const sessionId = searchParams.get('session_id');

  // Função para calcular informações do trial
  const calculateTrialInfo = (org: Organization): TrialInfo => {
    if (!org.is_trial || !org.trial_end_date) {
      return {
        isActive: false,
        daysRemaining: 0,
        isExpired: false,
        isExpiringSoon: false,
        endDate: ''
      };
    }

    const now = new Date();
    const trialEnd = new Date(org.trial_end_date);
    const diffTime = trialEnd.getTime() - now.getTime();
    const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    return {
      isActive: daysRemaining > 0,
      daysRemaining: Math.max(0, daysRemaining),
      isExpired: daysRemaining <= 0,
      isExpiringSoon: daysRemaining <= 3 && daysRemaining > 0,
      endDate: trialEnd.toLocaleDateString('pt-BR')
    };
  };

  // Função para buscar dados da organização
  const fetchOrganizationData = async () => {
    if (!user?.id) return;

    try {
      setLoading(true);
      setError(null);

      // Buscar dados da organização via API com headers corretos
      const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');
      const headers = await createTenantHeaders(user.id);
      
      const response = await fetch('/api/tenant/organization', {
        method: 'GET',
        headers,
      });

      if (!response.ok) {
        throw new Error(`Erro HTTP: ${response.status}`);
      }

      const result = await response.json();

      if (result.success && result.data) {
        const orgData = result.data;
        setOrganization(orgData);
        setTrialInfo(calculateTrialInfo(orgData));

        devLog.log('[Assinaturas] Dados da organização carregados:', {
          orgName: orgData.name,
          plan: orgData.plan,
          isTrialActive: orgData.is_trial,
          subscriptionStatus: orgData.subscription_status
        });
      } else {
        throw new Error(result.error || 'Erro ao carregar dados da organização');
      }
    } catch (error: any) {
      devLog.error('[Assinaturas] Erro ao carregar dados:', error);
      setError(error.message || 'Erro ao carregar informações da assinatura');
    } finally {
      setLoading(false);
    }
  };

  // Função para buscar estatísticas de uso
  const fetchUsageStats = async () => {
    if (!user?.id) return;

    try {
      // ✅ IMPLEMENTAÇÃO: Usar API real de usage stats
      const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');
      const headers = await createTenantHeaders(user.id);
      
      const response = await fetch('/api/admin/billing/usage-stats', {
        method: 'GET',
        headers,
      });

      if (response.ok) {
        const result = await response.json();
        if (result.success) {
          setUsageStats(result.data);
          
          devLog.log('[Assinaturas] Estatísticas de uso carregadas:', result.data);
        } else {
          throw new Error(result.error || 'Erro ao carregar estatísticas');
        }
      } else {
        throw new Error(`Erro HTTP: ${response.status}`);
      }
    } catch (error) {
      devLog.error('[Assinaturas] Erro ao carregar estatísticas de uso:', error);
      
      // Fallback para dados simulados em caso de erro
      const fallbackUsage: UsageStats = {
        projects: { current: 23, limit: 30, percentage: 77 },
        users: { current: 3, limit: 10, percentage: 30 },
        clients: { current: 45, limit: 100, percentage: 45 },
        storage: { current: 1.2, limit: 3, percentage: 40 }
      };
      
      setUsageStats(fallbackUsage);
    }
  };

  // Função para fazer upgrade para um plano específico
  const handleUpgrade = async (planType: 'basico' | 'profissional') => {
    if (!organization || !user?.id) {
      devLog.error('[Stripe] Dados necessários não encontrados para upgrade');
      setError('Erro: Dados da organização não encontrados');
      return;
    }

    try {
      setIsUpgrading(true);
      setError(null); // Limpar erros anteriores
      
      // Log detalhado dos dados antes do envio
      devLog.log('[Stripe] Dados da organização:', {
        id: organization.id,
        name: organization.name,
        tenant_id: organization.tenant_id,
        hasAllFields: !!(organization.id && organization.tenant_id)
      });

      const requestData = {
        planType,
        organizationId: organization.id,
        tenantId: organization.tenant_id || organization.id // Usar o ID da organização como fallback
      };

      devLog.log('[Stripe] Dados que serão enviados:', requestData);

      // Criar sessão de checkout no backend
      const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');
      const headers = await createTenantHeaders(user.id);
      
      devLog.log('[Stripe] Criando sessão de checkout...');
      
      const response = await fetch('/api/stripe/create-checkout-session', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestData),
      });

      const result = await response.json();
      devLog.log('[Stripe] Resposta da API real:', { 
        status: response.status,
        success: result.success,
        hasUrl: !!result.url,
        error: result.error
      });

      if (!response.ok) {
        throw new Error(result.error || 'Erro ao criar sessão de pagamento');
      }

      if (result.success && result.url) {
        devLog.log('[Stripe] Redirecionando para checkout:', result.url);
        
        // Verificar se a URL é válida antes de abrir
        if (!result.url.startsWith('https://checkout.stripe.com')) {
          throw new Error('URL de checkout inválida recebida');
        }
        
        // Abrir Stripe Checkout em nova guia
        openStripeCheckoutInNewTab(result.url);
        
        // Feedback visual positivo para o usuário
        setError(null); // Limpar qualquer erro anterior
        
        // Mostrar mensagem de sucesso temporária
        const successMessage = 'Redirecionando para pagamento... Verifique a nova guia que abriu.';
        devLog.log('✅ [Stripe] ' + successMessage);
      } else {
        throw new Error('URL de checkout não foi retornada');
      }

    } catch (error: any) {
      devLog.error('[Stripe] Erro no processo de upgrade:', {
        message: error.message,
        stack: error.stack,
        organizationData: organization ? {
          id: organization.id,
          name: organization.name,
          tenant_id: organization.tenant_id
        } : 'null'
      });
      setError(`Erro ao processar upgrade: ${error.message}`);
    } finally {
      setIsUpgrading(false);
    }
  };

  // Função para abrir o Stripe Customer Portal
  const handleOpenPortal = async () => {
    setLoadingPortal(true);
    setPortalError(null);
    try {
      const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');
      const headers = await createTenantHeaders(user!.id);
      const res = await billingFetch('/api/billing/portal', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnUrl: window.location.href }),
      });
      const data = await res.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        setPortalError(data.error || 'Não foi possível abrir o portal. Tente novamente.');
      }
    } catch (e: any) {
      setPortalError('Erro de conexão ao abrir o portal de pagamento.');
    } finally {
      setLoadingPortal(false);
    }
  };

  // Carregar histórico de faturas
  const fetchInvoices = async () => {
    if (!user?.id) return;
    setLoadingInvoices(true);
    try {
      const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');
      const headers = await createTenantHeaders(user.id);
      const res = await billingFetch('/api/admin/billing/invoices', { headers });
      const result = await res.json();
      if (result.success) setInvoices(result.data || []);
    } catch {
      // silencioso — histórico é opcional
    } finally {
      setLoadingInvoices(false);
    }
  };

  // Sincronizar status com o Stripe (apenas superadmin)
  const handleSyncStripe = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');
      const headers = await createTenantHeaders(user!.id);
      const res = await billingFetch('/api/superadmin/sync-stripe', {
        method: 'POST',
        headers,
      });
      const result = await res.json();
      if (result.success) {
        setSyncResult(result.results);
        await fetchTenantsBilling();
      } else {
        setSyncResult({ updated: 0, unchanged: 0, errors: 1, errorDetails: [{ name: 'Sincronização', error: result.error || 'falhou' }] });
      }
    } catch {
      setSyncResult({ updated: 0, unchanged: 0, errors: 1 });
    } finally {
      setSyncing(false);
    }
  };

  // Suspender/reativar manualmente uma tenant, sem esperar o sync automático
  const handleSetSubscriptionStatus = async (organizationId: string, status: string, orgName: string) => {
    const confirmMessages: Record<string, string> = {
      suspended: `Suspender o acesso de "${orgName}" agora?`,
      active: `Reativar o acesso de "${orgName}" agora?`,
    };
    if (confirmMessages[status] && !window.confirm(confirmMessages[status])) return;

    try {
      const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');
      const headers = await createTenantHeaders(user!.id);
      const res = await billingFetch('/api/superadmin/set-subscription-status', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationId, status }),
      });
      const result = await res.json();
      if (result.success) {
        await fetchTenantsBilling();
      } else {
        alert(result.error || 'Erro ao atualizar status.');
      }
    } catch {
      alert('Erro ao atualizar status.');
    }
  };

  // Carregar dados de billing de todas as tenants (apenas superadmin)
  const fetchTenantsBilling = async () => {
    if (!user?.id || !isSuperAdmin) return;
    setLoadingTenants(true);
    try {
      const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');
      const headers = await createTenantHeaders(user.id);
      const res = await billingFetch('/api/superadmin/tenants-billing', { headers });
      const result = await res.json();
      if (result.success) setTenantsBilling(result.data || []);
    } catch {
      // silencioso
    } finally {
      setLoadingTenants(false);
    }
  };

  // Função para adicionar cartão de crédito
  const handleAddPaymentMethod = async () => {
    // Para trial expirado, redirecionar para upgrade básico
    if (trialInfo?.isExpired) {
      await handleUpgrade('basico');
      return;
    }

    // Se já tem assinatura ativa, implementar adição de método de pagamento
    // Por enquanto, redirecionar para upgrade também
    await handleUpgrade('basico');
  };

  // Função para sincronização manual como fallback final
  const handleManualSync = async () => {
    if (!sessionId) return;

    setPaymentProcessing(true);
    setError(null);

    try {
      devLog.log('[Manual Sync] Forçando sincronização manual...');

      // Tentar sincronização direta via fetch simples
      const response = await fetch('/api/stripe/sync-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          organizationId: organization?.id || '5790d7a1-1c54-4fa8-b509-db766ca6bc3c'
        }),
      });

      if (response.ok) {
        // Recarregar página inteira para garantir dados atualizados
        window.location.reload();
      } else {
        setError('Não foi possível sincronizar automaticamente. Tente recarregar a página.');
      }
    } catch (error) {
      devLog.error('[Manual Sync] Falha na sincronização manual:', error);
      setError('Erro na sincronização. Por favor, recarregue a página para ver as atualizações.');
    } finally {
      setPaymentProcessing(false);
    }
  };

  // Carregar planos do banco de dados
  useEffect(() => {
    async function loadPlans() {
      try {
        const plans = await getStripePlans();
        setStripePlans(plans);
        devLog.log('[Assinaturas] Planos carregados do banco:', plans);
      } catch (error) {
        devLog.error('[Assinaturas] Erro ao carregar planos:', error);
      }
    }
    loadPlans();
  }, []);

  // Carregar dados ao montar o componente
  useEffect(() => {
    if (user?.id) {
      fetchOrganizationData();
      fetchUsageStats();
      fetchInvoices();
      fetchTenantsBilling();
    }
  }, [user?.id]);

  // Auto-refresh inteligente após pagamento bem-sucedido
  useEffect(() => {
    if (paymentSuccess && sessionId && user?.id) {
      setPaymentProcessing(true);

      // Aguardar 3 segundos para o webhook processar
      const timer = setTimeout(async () => {
        devLog.log('[Auto-refresh] Sincronizando pagamento após sucesso');

        try {
          // Forçar sincronização do pagamento com retry automático
          const { apiClient } = await import('@/lib/utils/api-client');
          const { createTenantHeaders } = await import('@/lib/utils/tenant-helper');

          // Obter headers com tenant info
          const tenantHeaders = await createTenantHeaders(user.id);

          devLog.log('[Auto-refresh] Iniciando sincronização robusta...');

          // Usar apiClient com retry automático
          const syncResponse = await apiClient.post('/api/stripe/sync-payment', {
            sessionId,
            organizationId: organization?.id || '5790d7a1-1c54-4fa8-b509-db766ca6bc3c' // Fallback para Goias Solar
          }, {
            headers: tenantHeaders,
            retryOnAuth: true // Ativar retry em caso de 401
          });

          const syncResult = await syncResponse.json();
          devLog.log('[Auto-refresh] Resultado da sincronização:', syncResult);

          if (syncResponse.status === 401) {
            devLog.warn('[Auto-refresh] Falha de autenticação mesmo após retry - requer relogin');
            // Fallback gracioso - não quebrar a experiência
            setError('Sessão expirada. Por favor, recarregue a página para ver as atualizações.');
          }

          // Recarregar dados da organização
          await fetchOrganizationData();
          await fetchUsageStats();

        } catch (error) {
          devLog.error('[Auto-refresh] Erro na sincronização:', error);

          // Fallback gracioso: mostrar mensagem amigável
          if (error.message?.includes('401') || error.message?.includes('unauthorized')) {
            setError('Sessão expirada. Recarregue a página para ver as atualizações do seu plano.');
            setManualSyncAvailable(true);
          } else {
            // Para outros erros, tentar recarregar dados mesmo assim
            try {
              await fetchOrganizationData();
              await fetchUsageStats();
            } catch (fetchError) {
              devLog.error('[Auto-refresh] Erro ao recarregar dados:', fetchError);
              setError('Pagamento processado com sucesso! Recarregue a página para ver as atualizações.');
              setManualSyncAvailable(true);
            }
          }
        }

        setPaymentProcessing(false);
        devLog.log('[Auto-refresh] Processo concluído');
      }, 3000);

      return () => clearTimeout(timer);
    }
  }, [paymentSuccess, sessionId, user?.id]);

  // Função para obter cor do badge baseado no status
  const getTrialBadgeColor = () => {
    if (!trialInfo) return 'bg-gray-100 text-gray-700';
    
    if (trialInfo.isExpired) {
      return 'bg-red-100 text-red-700 border-red-200';
    } else if (trialInfo.isExpiringSoon) {
      return 'bg-yellow-100 text-yellow-700 border-yellow-200';
    } else {
      return 'bg-green-100 text-green-700 border-green-200';
    }
  };

  if (loading || !stripePlans) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-center py-12">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-600 mx-auto mb-4"></div>
            <p className="text-gray-500">Carregando informações da assinatura...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !organization) {
    return (
      <div className="space-y-6">
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Erro</AlertTitle>
          <AlertDescription>
            {error || 'Não foi possível carregar as informações da assinatura.'}
            <div className="mt-2">
              <Button variant="outline" size="sm" onClick={fetchOrganizationData}>
                Tentar novamente
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Alerta de Pagamento Bem-sucedido - PRIMEIRO para garantir visibilidade */}
      {paymentSuccess && sessionId && (
        <Alert className="border-l-4 border-l-emerald-500 bg-emerald-50">
          <CheckCircle className="h-4 w-4 text-emerald-600" />
          <AlertTitle className="text-emerald-800">
            {paymentProcessing ? '⏳ Processando Pagamento...' : '🎉 Pagamento Confirmado!'}
          </AlertTitle>
          <AlertDescription className="text-emerald-700">
            {paymentProcessing
              ? 'Seu pagamento foi aprovado! Estamos atualizando seu plano agora...'
              : 'Pagamento processado com sucesso! Seu plano foi atualizado e você já tem acesso a todas as funcionalidades premium.'
            }
            {paymentProcessing && (
              <div className="mt-3 flex items-center gap-2">
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-emerald-600"></div>
                <span className="text-sm">Sincronizando dados...</span>
              </div>
            )}
            {sessionId && (
              <div className="mt-2 text-xs font-mono text-emerald-600">
                ID da sessão: {sessionId.substring(0, 20)}...
              </div>
            )}
            {manualSyncAvailable && (
              <div className="mt-3 pt-3 border-t border-emerald-200">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleManualSync}
                  disabled={paymentProcessing}
                  className="border-emerald-300 text-emerald-700 hover:bg-emerald-100"
                >
                  {paymentProcessing ? '⏳ Sincronizando...' : '🔄 Sincronizar Manualmente'}
                </Button>
                <p className="text-xs text-emerald-600 mt-1">
                  Se os dados não atualizaram automaticamente, clique aqui.
                </p>
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* Header */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-emerald-600 to-green-600 p-8 text-white shadow-lg">
        <div className="relative z-10">
          <h1 className="text-3xl font-bold">Assinaturas</h1>
          <p className="mt-2 text-emerald-100">
            Gerencie seu plano, limites e informações de cobrança
          </p>
        </div>

        {/* Elementos decorativos */}
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-emerald-500/30"></div>
        <div className="absolute -bottom-10 -left-10 h-32 w-32 rounded-full bg-green-500/30"></div>
      </div>

      {/* Alerta de Trial (se aplicável) */}
      {trialInfo && trialInfo.isActive && (
        <Alert className={`border-l-4 ${trialInfo.isExpiringSoon ? 'border-l-yellow-500 bg-yellow-50' : 'border-l-green-500 bg-green-50'}`}>
          <Calendar className="h-4 w-4" />
          <AlertTitle className="text-gray-900">
            {trialInfo.isExpiringSoon ? '⚠️ Trial Expirando em Breve' : '✅ Trial Ativo'}
          </AlertTitle>
          <AlertDescription className="text-gray-700">
            {trialInfo.isExpiringSoon 
              ? `Seu período de teste expira em ${trialInfo.daysRemaining} dia(s). Considere fazer upgrade para continuar usando todas as funcionalidades.`
              : `Você tem ${trialInfo.daysRemaining} dia(s) restantes de teste gratuito. Aproveite para explorar todas as funcionalidades!`
            }
          </AlertDescription>
        </Alert>
      )}

      {/* Alerta de Trial Expirado */}
      {trialInfo && trialInfo.isExpired && (
        <Alert variant="destructive" className="border-l-4 border-l-red-500">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>🚨 Trial Expirado</AlertTitle>
          <AlertDescription>
            Seu período de teste expirou em {trialInfo.endDate}. Faça upgrade para continuar usando a plataforma.
            <div className="mt-3">
              <Button
                size="sm"
                className="bg-red-600 hover:bg-red-700"
                onClick={() => handleUpgrade('basico')}
                disabled={isUpgrading}
              >
                {isUpgrading ? 'Processando...' : 'Fazer Upgrade Agora'}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}


      {/* Alerta de Pagamento Pendente (past_due) */}
      {organization.subscription_status === 'past_due' && (
        <Alert className="border-l-4 border-l-yellow-500 bg-yellow-50">
          <AlertTriangle className="h-4 w-4 text-yellow-600" />
          <AlertTitle className="text-yellow-800">Pagamento Pendente</AlertTitle>
          <AlertDescription className="text-yellow-700">
            Há uma cobrança pendente na sua assinatura. Atualize sua forma de pagamento para evitar a suspensão do acesso.
            <div className="mt-3 space-y-2">
              <Button
                size="sm"
                className="bg-yellow-600 hover:bg-yellow-700 text-white"
                onClick={handleOpenPortal}
                disabled={loadingPortal}
              >
                {loadingPortal ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <CreditCard className="h-4 w-4 mr-1" />}
                Atualizar forma de pagamento
              </Button>
              {portalError && (
                <p className="text-xs text-red-600 font-medium">{portalError}</p>
              )}
            </div>
          </AlertDescription>
        </Alert>
      )}

      {organization.subscription_status === 'active' && organization.subscription_cancel_at && (
        <Alert className="border-l-4 border-l-amber-500 bg-amber-50">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          <AlertTitle className="text-amber-800">Cancelamento agendado</AlertTitle>
          <AlertDescription className="text-amber-700">
            Sua assinatura termina em {new Date(organization.subscription_cancel_at).toLocaleDateString('pt-BR')} e não será
            renovada. Para continuar, reative em &quot;Gerenciar assinatura&quot; antes dessa data.
          </AlertDescription>
        </Alert>
      )}

      {/* Alerta de Acesso Suspenso (suspended) */}
      {organization.subscription_status === 'suspended' && (
        <Alert variant="destructive" className="border-l-4 border-l-red-500">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Acesso Suspenso por Inadimplência</AlertTitle>
          <AlertDescription>
            O acesso foi suspenso após múltiplas tentativas de cobrança sem sucesso. Regularize o pagamento para restaurar o acesso.
            <div className="mt-3 space-y-2">
              <Button
                size="sm"
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={handleOpenPortal}
                disabled={loadingPortal}
              >
                {loadingPortal ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <CreditCard className="h-4 w-4 mr-1" />}
                Regularizar pagamento
              </Button>
              {portalError && (
                <p className="text-xs text-red-200 font-medium">{portalError}</p>
              )}
            </div>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Plano Atual */}
        <Card className="overflow-hidden border border-emerald-200 dark:border-emerald-800 ring-1 ring-emerald-100 dark:ring-emerald-900/40 shadow-sm">
          <div className="relative overflow-hidden bg-gradient-to-br from-emerald-800 to-emerald-950 px-5 py-4 text-white">
            <div className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/5" />
            <div className="relative z-10">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <Crown className="h-3 w-3" />
                  Plano atual
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/15 border border-white/25 whitespace-nowrap">
                    Seu plano
                  </span>
                  <Badge className={getTrialBadgeColor()}>
                    {trialInfo?.isActive ? `Trial (${trialInfo.daysRemaining}d)` :
                     trialInfo?.isExpired ? 'Trial Expirado' :
                     organization.subscription_status === 'active' ? 'Ativo' : organization.subscription_status}
                  </Badge>
                </div>
              </div>
              <h3 className="text-lg font-extrabold">
                {organization?.plan?.name || 'Básico'}
              </h3>
              <p className="mt-1 text-[26px] font-extrabold text-emerald-300 tabular-nums">
                R$ {organization?.plan?.price ? parseFloat(organization.plan.price).toLocaleString('pt-BR') : stripePlans.basico.price.toLocaleString('pt-BR')}
                <span className="ml-1 text-xs font-medium text-emerald-200/70">/mês</span>
              </p>
            </div>
          </div>

          <CardContent className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pb-3 border-b border-gray-100 dark:border-gray-700">
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex-shrink-0">
                  <FolderOpen className="h-3.5 w-3.5" />
                </span>
                <strong>{organization?.plan?.max_projects || stripePlans.basico.features.max_projects}</strong>&nbsp;projetos
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex-shrink-0">
                  <Users className="h-3.5 w-3.5" />
                </span>
                <strong>{organization?.plan?.max_users || stripePlans.basico.features.max_users}</strong>&nbsp;usuários
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex-shrink-0">
                  <Building2 className="h-3.5 w-3.5" />
                </span>
                <strong>{organization?.plan?.max_clients || stripePlans.basico.features.max_clients}</strong>&nbsp;clientes
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex-shrink-0">
                  <HardDrive className="h-3.5 w-3.5" />
                </span>
                <strong>{organization?.plan?.max_storage_gb || stripePlans.basico.features.max_storage_gb}GB</strong>&nbsp;storage
              </div>

              {/* Mostrar features extras apenas se não estiver ativo */}
              {!(organization.subscription_status === 'active' && !organization.is_trial) && (
                <>
                  <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex-shrink-0">
                      <Mail className="h-3.5 w-3.5" />
                    </span>
                    <strong>Suporte por Email</strong>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex-shrink-0">
                      <FileText className="h-3.5 w-3.5" />
                    </span>
                    <strong>Relatórios Básicos</strong>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 flex-shrink-0">
                      <Sparkles className="h-3.5 w-3.5" />
                    </span>
                    <strong>Integrações Essenciais</strong>
                  </div>
                </>
              )}
            </div>

            {organization.subscription_status === 'active' && !organization.is_trial ? (
              // Plano ativo - mostrar informações da assinatura
              <div className="flex flex-col items-center gap-1.5 text-center">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-700 rounded-full px-3 py-1">
                  <CheckCircle className="h-3.5 w-3.5" />
                  Plano ativo
                </span>
                <span className="text-gray-500 dark:text-gray-400 text-xs">
                  Próxima cobrança em {organization.next_billing_date
                    ? new Date(organization.next_billing_date).toLocaleDateString('pt-BR')
                    : '30 dias'
                  } • cancele a qualquer momento
                </span>
              </div>
            ) : (
              // Trial ou trial expirado - mostrar botão de upgrade para BÁSICO
              <Button
                className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
                onClick={() => handleUpgrade('basico')}
                disabled={isUpgrading}
              >
                <TrendingUp className="h-4 w-4 mr-2" />
                {isUpgrading ? 'Processando...' : 'Fazer Upgrade para Básico'}
              </Button>
            )}

            <p className="text-xs text-center text-gray-400">
              {organization.name}
            </p>
          </CardContent>
        </Card>

        {/* Opções de Upgrade */}
        <Card id="upgrade-plan" className="overflow-hidden border border-gray-200 dark:border-gray-700 shadow-sm">
          <div className="relative overflow-hidden bg-gradient-to-br from-slate-800 to-indigo-950 px-5 py-4 text-white">
            <div className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/5" />
            <div className="relative z-10">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                  Próximo nível
                </span>
                <span className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 whitespace-nowrap">
                  <Star className="h-3 w-3" />
                  Recomendado
                </span>
              </div>
              <h3 className="text-lg font-extrabold">{stripePlans.profissional.name}</h3>
              <p className="mt-1 text-[26px] font-extrabold text-indigo-300 tabular-nums">
                R$ {stripePlans.profissional.price.toLocaleString('pt-BR')}
                <span className="ml-1 text-xs font-medium text-indigo-200/70">/mês</span>
              </p>
            </div>
          </div>

          <CardContent className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pb-3 border-b border-gray-100 dark:border-gray-700">
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex-shrink-0">
                  <FolderOpen className="h-3.5 w-3.5" />
                </span>
                <span>
                  <strong>{stripePlans.profissional.features.max_projects}</strong>&nbsp;projetos
                  <span className="block text-[10px] text-gray-400 leading-tight">vs {stripePlans.basico.features.max_projects} atual</span>
                </span>
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex-shrink-0">
                  <Users className="h-3.5 w-3.5" />
                </span>
                <span>
                  <strong>{stripePlans.profissional.features.max_users}</strong>&nbsp;usuários
                  <span className="block text-[10px] text-gray-400 leading-tight">vs {stripePlans.basico.features.max_users} atual</span>
                </span>
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex-shrink-0">
                  <Building2 className="h-3.5 w-3.5" />
                </span>
                <span>
                  <strong>{stripePlans.profissional.features.max_clients}</strong>&nbsp;clientes
                  <span className="block text-[10px] text-gray-400 leading-tight">vs {stripePlans.basico.features.max_clients} atual</span>
                </span>
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex-shrink-0">
                  <HardDrive className="h-3.5 w-3.5" />
                </span>
                <span>
                  <strong>{stripePlans.profissional.features.max_storage_gb}GB</strong>&nbsp;storage
                  <span className="block text-[10px] text-gray-400 leading-tight">vs {stripePlans.basico.features.max_storage_gb}GB atual</span>
                </span>
              </div>

              {/* Features condicionais baseadas no status do plano básico */}
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex-shrink-0">
                  <Shield className="h-3.5 w-3.5" />
                </span>
                <strong>Suporte Prioritário</strong>
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex-shrink-0">
                  <BarChart3 className="h-3.5 w-3.5" />
                </span>
                <strong>Relatórios Avançados</strong>
              </div>
              {/* Se trial ou trial expirado, mostrar uma 3ª feature */}
              {!(organization.subscription_status === 'active' && !organization.is_trial) && (
                <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex-shrink-0">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <strong>Integrações Premium</strong>
                </div>
              )}
            </div>

            <Button
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
              onClick={() => handleUpgrade('profissional')}
              disabled={isUpgrading}
            >
              <TrendingUp className="h-4 w-4 mr-2" />
              {isUpgrading ? 'Processando...' : `Fazer Upgrade para ${stripePlans.profissional.name}`}
            </Button>

            <p className="text-xs text-center text-gray-400">
              Upgrade instantâneo • Cancele a qualquer momento
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Uso dos Recursos */}
      {usageStats && usageStats.projects && usageStats.users && usageStats.clients && usageStats.storage && (
        <Card className="border border-gray-200 dark:border-gray-700 shadow-sm">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-center gap-2.5 mb-4">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 flex-shrink-0">
                <Gauge className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-gray-800 dark:text-gray-100">Uso dos Recursos</h2>
                <p className="text-[11px] text-gray-400">Consumo atual em relação aos limites do seu plano</p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { key: 'projects', label: 'Projetos ativos', icon: FolderOpen, data: usageStats.projects, suffix: '' },
                { key: 'users', label: 'Usuários', icon: Users, data: usageStats.users, suffix: '' },
                { key: 'clients', label: 'Clientes', icon: Building2, data: usageStats.clients, suffix: '' },
                { key: 'storage', label: 'Storage', icon: HardDrive, data: usageStats.storage, suffix: 'GB' },
              ].map(({ key, label, icon: Icon, data, suffix }) => {
                const tone: 'good' | 'warn' | 'crit' =
                  data.percentage >= 100 ? 'crit' : data.percentage >= 80 ? 'warn' : 'good';
                const toneClasses = {
                  good: {
                    border: 'border-gray-200 dark:border-gray-700',
                    chip: 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
                    bar: 'bg-gradient-to-r from-green-400 to-green-600',
                    pct: 'text-green-600',
                    num: 'text-gray-900 dark:text-white',
                  },
                  warn: {
                    border: 'border-amber-200 dark:border-amber-800',
                    chip: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400',
                    bar: 'bg-gradient-to-r from-amber-400 to-amber-600',
                    pct: 'text-amber-600',
                    num: 'text-gray-900 dark:text-white',
                  },
                  crit: {
                    border: 'border-red-200 dark:border-red-800',
                    chip: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400',
                    bar: 'bg-gradient-to-r from-red-400 to-red-600',
                    pct: 'text-red-600',
                    num: 'text-red-600',
                  },
                }[tone];

                return (
                  <div key={key} className={`rounded-lg border ${toneClasses.border} p-3.5 flex flex-col gap-2.5`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs font-semibold text-gray-600 dark:text-gray-300">
                        <span className={`flex h-6 w-6 items-center justify-center rounded-md flex-shrink-0 ${toneClasses.chip}`}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        {label}
                      </span>
                      {tone === 'crit' && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-600 text-white whitespace-nowrap">
                          {data.percentage >= 100 ? 'Excedido' : 'Quase lá'}
                        </span>
                      )}
                      {tone === 'warn' && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 whitespace-nowrap">
                          Quase lá
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className={`text-2xl font-extrabold tabular-nums ${toneClasses.num}`}>{data.current}</span>
                      <span className="text-xs text-gray-400 tabular-nums">/ {data.limit}{suffix}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${toneClasses.bar}`}
                        style={{ width: `${Math.min(data.percentage, 100)}%` }}
                      />
                    </div>
                    <span className={`text-[11px] font-semibold tabular-nums ${toneClasses.pct}`}>
                      {data.percentage}% usado
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Aviso contextual de upgrade, só quando algum recurso está apertado */}
            {(() => {
              const resources = [
                { label: 'Projetos', data: usageStats.projects },
                { label: 'Usuários', data: usageStats.users },
                { label: 'Clientes', data: usageStats.clients },
                { label: 'Storage', data: usageStats.storage },
              ];
              const attention = resources.filter(r => r.data.percentage >= 80);
              if (attention.length === 0) return null;
              const parts = attention.map(r => `${r.label} ${r.data.percentage >= 100 ? 'passou do limite' : 'está quase lá'}`);
              return (
                <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-indigo-100 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-900/20 px-4 py-3">
                  <p className="text-xs text-indigo-800 dark:text-indigo-300 flex items-start gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
                    <span>{parts.join(' e ')} — o plano {stripePlans.profissional.name} resolve isso.</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => handleUpgrade('profissional')}
                    disabled={isUpgrading}
                    className="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 px-3 py-1.5 rounded-md whitespace-nowrap text-center flex-shrink-0"
                  >
                    {isUpgrading ? 'Processando...' : `Fazer Upgrade para ${stripePlans.profissional.name} →`}
                  </button>
                </div>
              );
            })()}
          </CardContent>
        </Card>
      )}

      {/* Histórico de Faturas */}
      <Card className="border border-gray-200 dark:border-gray-700 shadow-sm">
        <CardContent className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 flex-shrink-0">
                <Receipt className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-gray-800 dark:text-gray-100">Histórico de Faturas</h2>
                <p className="text-[11px] text-gray-400">Pagamentos e cobranças da sua assinatura</p>
              </div>
            </div>
            {organization.subscription_status === 'active' && (
              <Button
                size="sm"
                onClick={handleOpenPortal}
                disabled={loadingPortal}
                className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold flex-shrink-0"
              >
                {loadingPortal ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <CreditCard className="h-4 w-4 mr-1" />}
                Gerenciar assinatura
              </Button>
            )}
          </div>
          {loadingInvoices ? (
            <div className="flex items-center justify-center h-20">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-slate-500" />
            </div>
          ) : invoices.length === 0 ? (
            <p className="text-center text-gray-400 py-8 text-sm">
              Nenhuma fatura encontrada. As faturas aparecerão aqui após a ativação da assinatura paga.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 px-3 font-medium text-gray-500">Data</th>
                    <th className="text-left py-2 px-3 font-medium text-gray-500">Nº Fatura</th>
                    <th className="text-right py-2 px-3 font-medium text-gray-500">Valor</th>
                    <th className="text-center py-2 px-3 font-medium text-gray-500">Status</th>
                    <th className="text-center py-2 px-3 font-medium text-gray-500">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {invoices.map(inv => (
                    <tr key={inv.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/30">
                      <td className="py-2.5 px-3 text-gray-600">
                        {new Date(inv.date * 1000).toLocaleDateString('pt-BR')}
                      </td>
                      <td className="py-2.5 px-3 text-gray-500 font-mono text-xs">{inv.number || '—'}</td>
                      <td className="py-2.5 px-3 text-right font-medium text-gray-800">
                        {(inv.amount / 100).toLocaleString('pt-BR', { style: 'currency', currency: inv.currency?.toUpperCase() || 'BRL' })}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {inv.status === 'paid' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">
                            <CheckCircle className="h-3 w-3" /> Pago
                          </span>
                        ) : inv.status === 'open' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">
                            <AlertTriangle className="h-3 w-3" /> Pendente
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
                            <AlertTriangle className="h-3 w-3" /> {inv.status}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {inv.pdf && (
                            <a
                              href={inv.pdf}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 text-xs"
                            >
                              <Download className="h-3 w-3" /> PDF
                            </a>
                          )}
                          {inv.hosted_url && (
                            <a
                              href={inv.hosted_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-gray-500 hover:text-gray-700 inline-flex items-center gap-1 text-xs"
                            >
                              <ExternalLink className="h-3 w-3" /> Ver
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Painel Superadmin — visível apenas para superadmin */}
      {isSuperAdmin && (
        <>
          <Card className="bg-gradient-to-br from-white to-gray-50 dark:from-gray-800 dark:to-gray-900 border-2 border-slate-200 dark:border-slate-700 shadow-lg">
            <CardHeader className="bg-gradient-to-r from-slate-50 to-gray-50 dark:from-slate-900/20 dark:to-gray-900/20 border-b-2 border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Shield className="h-5 w-5 text-slate-600" />
                  Controle de Assinaturas — Todas as Tenants
                  <span className="text-xs font-normal text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full">Superadmin</span>
                </CardTitle>
                <div className="flex items-center gap-2 flex-wrap">
                  {['all', 'past_due', 'suspended', 'canceling', 'canceled', 'active', 'trial'].map(f => (
                    <button
                      key={f}
                      onClick={() => setTenantsFilter(f)}
                      className={`text-xs px-3 py-1 rounded-full border font-medium transition-colors ${
                        tenantsFilter === f
                          ? 'bg-slate-700 text-white border-slate-700'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {{ all: 'Todos', past_due: 'Inadimplentes', suspended: 'Suspensos', canceling: 'Cancelamento agendado', canceled: 'Cancelados', active: 'Ativos', trial: 'Trial' }[f]}
                    </button>
                  ))}
                  <button
                    onClick={handleSyncStripe}
                    disabled={syncing || loadingTenants}
                    className="text-xs px-3 py-1 rounded-full border border-emerald-400 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 font-medium transition-colors flex items-center gap-1"
                  >
                    {syncing ? (
                      <><Loader2 className="h-3 w-3 animate-spin" /> Sincronizando...</>
                    ) : (
                      '⚡ Sincronizar com Stripe'
                    )}
                  </button>
                </div>
                {/* Resultado da última sincronização */}
                {syncResult && (
                  <div className="mt-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 w-full">
                    <div className="flex items-center gap-4">
                      <span className="font-medium">Última sincronização:</span>
                      <span className="text-emerald-700 font-medium">{syncResult.updated} atualizadas</span>
                      <span className="text-gray-500">{syncResult.unchanged} sem mudança</span>
                      {syncResult.errors > 0 && <span className="text-red-600 font-medium">{syncResult.errors} erros</span>}
                    </div>
                    {syncResult.details && syncResult.details.length > 0 && (
                      <div className="mt-2 space-y-1">
                        <p className="text-[10px] text-emerald-600 font-medium">Atualizadas:</p>
                        {syncResult.details.map((d, i) => (
                          <div key={i} className="text-emerald-700 font-mono text-[10px] bg-emerald-50 px-2 py-1 rounded">
                            {d.name}: {d.old} → {d.new} (stripe: {d.stripeStatus})
                          </div>
                        ))}
                      </div>
                    )}
                    {syncResult.errorDetails && syncResult.errorDetails.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {syncResult.errorDetails.map((e, i) => (
                          <div key={i} className="text-red-600 font-mono text-[10px] bg-red-50 px-2 py-1 rounded">
                            {e.name}: {e.error}
                          </div>
                        ))}
                      </div>
                    )}
                    {syncResult.held && syncResult.held.length > 0 && (
                      <p className="mt-2 text-red-600 text-[11px] font-medium bg-red-50 px-2 py-1 rounded">
                        Bloqueios retidos por segurança (muitos de uma vez), ninguém foi cortado: {syncResult.held.join(', ')}
                      </p>
                    )}
                    {syncResult.audit && syncResult.audit.length > 0 && (
                      <div className="mt-2 space-y-1">
                        <p className="text-[10px] text-amber-600 font-medium">Com acesso, mas sem pagamento:</p>
                        {syncResult.audit.map((a, i) => (
                          <div key={i} className="text-amber-700 font-mono text-[10px] bg-amber-50 px-2 py-1 rounded">
                            {a.name}: {a.reason}
                          </div>
                        ))}
                      </div>
                    )}
                    {syncResult.trialBlocked && syncResult.trialBlocked.length > 0 && (
                      <div className="mt-2 space-y-1">
                        <p className="text-[10px] text-slate-600 font-medium">Teste grátis vencido (bloqueado até assinar):</p>
                        {syncResult.trialBlocked.map((t, i) => (
                          <div key={i} className="text-slate-600 font-mono text-[10px] bg-slate-50 px-2 py-1 rounded">
                            {t}
                          </div>
                        ))}
                      </div>
                    )}
                    {syncResult.unchangedDetails && syncResult.unchangedDetails.length > 0 && (
                      <div className="mt-2 space-y-1">
                        <p className="text-[10px] text-slate-500 font-medium">Sem mudança (Stripe → banco):</p>
                        {syncResult.unchangedDetails.map((u, i) => (
                          <div key={i} className="text-slate-500 font-mono text-[10px] bg-slate-50 px-2 py-1 rounded">
                            {u.name}: stripe={u.stripeStatus}{u.cancelAt ? ` [cancela em ${new Date(u.cancelAt).toLocaleDateString('pt-BR')}]` : ''} → {u.mappedTo}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
              {/* Cards de resumo */}
              <div className="grid grid-cols-4 gap-3 mt-3">
                {[
                  { label: 'Inadimplentes', key: 'past_due', color: 'yellow' },
                  { label: 'Suspensos', key: 'suspended', color: 'red' },
                  { label: 'Com falhas', key: 'failures', color: 'orange' },
                  { label: 'Cancelados', key: 'canceled', color: 'gray' },
                ].map(({ label, key, color }) => {
                  const count = key === 'failures'
                    ? tenantsBilling.filter(t => (t.payment_failure_count ?? 0) > 0).length
                    : tenantsBilling.filter(t => t.subscription_status === key).length;
                  return (
                    <div key={key} className={`bg-${color}-50 border border-${color}-200 rounded-lg p-3 text-center`}>
                      <p className={`text-2xl font-bold text-${color}-800`}>{count}</p>
                      <p className={`text-xs text-${color}-600`}>{label}</p>
                    </div>
                  );
                })}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {loadingTenants ? (
                <div className="flex items-center justify-center h-24">
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-slate-600" />
                </div>
              ) : tenantsBilling.length === 0 ? (
                <p className="text-center text-gray-400 py-8 text-sm">Nenhuma tenant encontrada.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-gray-50 dark:bg-gray-800/50">
                        <th className="text-left px-4 py-3 font-medium text-gray-500">Tenant</th>
                        <th className="text-left px-4 py-3 font-medium text-gray-500">Plano</th>
                        <th className="text-left px-4 py-3 font-medium text-gray-500">Status</th>
                        <th className="text-center px-4 py-3 font-medium text-gray-500">Falhas</th>
                        <th className="text-left px-4 py-3 font-medium text-gray-500">Última falha</th>
                        <th className="text-left px-4 py-3 font-medium text-gray-500">Prazo p/ suspensão</th>
                        <th className="px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {tenantsBilling
                        .filter(t => {
                          if (tenantsFilter === 'all') return true;
                          if (tenantsFilter === 'trial') return t.is_trial;
                          if (tenantsFilter === 'canceling') return !!t.subscription_cancel_at;
                          if (tenantsFilter === 'active') return t.subscription_status === 'active' && !t.is_trial;
                          return t.subscription_status === tenantsFilter;
                        })
                        .map(t => (
                          <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/30 transition-colors">
                            <td className="px-4 py-3">
                              <p className="font-medium text-gray-900 dark:text-gray-100">{t.name}</p>
                              <p className="text-xs text-gray-400">{t.slug}</p>
                            </td>
                            <td className="px-4 py-3 text-gray-600 text-sm">
                              {t.plans?.name || '—'}
                            </td>
                            <td className="px-4 py-3">
                              {t.is_trial ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-700">Trial</span>
                              ) : t.subscription_status === 'active' ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">Ativo</span>
                              ) : t.subscription_status === 'past_due' ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">Inadimplente</span>
                              ) : t.subscription_status === 'suspended' ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">Suspenso</span>
                              ) : t.subscription_status === 'inactive' || t.subscription_status === 'canceled' ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-500">Cancelado</span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600">{t.subscription_status || '—'}</span>
                              )}
                              {t.subscription_cancel_at && (
                                <p className="mt-1 text-xs font-medium text-amber-600">
                                  Cancela em {new Date(t.subscription_cancel_at).toLocaleDateString('pt-BR')}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-center">
                              {(t.payment_failure_count ?? 0) > 0
                                ? <span className="font-bold text-red-600">{t.payment_failure_count}</span>
                                : <span className="text-gray-400">0</span>
                              }
                            </td>
                            <td className="px-4 py-3 text-gray-400 text-xs">
                              {t.last_payment_failure_at
                                ? new Date(t.last_payment_failure_at).toLocaleString('pt-BR')
                                : '—'}
                            </td>
                            <td className="px-4 py-3 text-xs">
                              {t.subscription_status === 'past_due' && t.first_payment_failure_at ? (() => {
                                const deadline = new Date(t.first_payment_failure_at).getTime() + 7 * 24 * 60 * 60 * 1000;
                                const daysLeft = Math.ceil((deadline - Date.now()) / (24 * 60 * 60 * 1000));
                                return daysLeft > 0 ? (
                                  <span className={`font-medium ${daysLeft <= 2 ? 'text-red-600' : 'text-amber-600'}`}>
                                    vence em {daysLeft} {daysLeft === 1 ? 'dia' : 'dias'}
                                  </span>
                                ) : (
                                  <span className="font-medium text-red-600">prazo vencido — aguardando sync</span>
                                );
                              })() : (
                                <span className="text-gray-300">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                {t.stripe_customer_id && (
                                  <a
                                    href={`https://dashboard.stripe.com/customers/${t.stripe_customer_id}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-xs text-blue-600 hover:text-blue-700 flex items-center gap-1"
                                  >
                                    Stripe <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                                {t.subscription_status !== 'suspended' && t.subscription_status !== 'canceled' && !t.is_trial && (
                                  <button
                                    onClick={() => handleSetSubscriptionStatus(t.id, 'suspended', t.name)}
                                    className="text-xs text-red-600 hover:text-red-700 font-medium"
                                  >
                                    Suspender agora
                                  </button>
                                )}
                                {(t.subscription_status === 'suspended' || t.subscription_status === 'past_due') && (
                                  <button
                                    onClick={() => handleSetSubscriptionStatus(t.id, 'active', t.name)}
                                    className="text-xs text-emerald-600 hover:text-emerald-700 font-medium"
                                  >
                                    Reativar
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

    </div>
  );
}