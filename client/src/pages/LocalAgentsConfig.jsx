import { useState, useEffect, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Printer } from 'lucide-react';
import { checkPrintAgentHealth } from '../utils/localPrintAgent';
import {
    PrintAgentStatusCard,
    PrintAgentDownloadCard,
    OtherAgentsOverview,
    UnifiedAgentBranchPanel
} from '../components/agents';

const LocalAgentsConfig = () => {
    const [agentHealth, setAgentHealth] = useState({ online: false });
    const [isCheckingHealth, setIsCheckingHealth] = useState(true);

    const { data: serverMeta } = useQuery({
        queryKey: ['print-agent-version'],
        queryFn: async () => (await axios.get('/api/print-agent/version')).data,
        staleTime: 60000
    });

    const refreshHealth = useCallback(async () => {
        setIsCheckingHealth(true);
        try {
            const status = await checkPrintAgentHealth({ timeoutMs: 2000 });
            setAgentHealth(status);
        } finally {
            setIsCheckingHealth(false);
        }
    }, []);

    useEffect(() => {
        refreshHealth();
    }, [refreshHealth]);

    return (
        <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
            <div>
                <h1 className="text-xl md:text-2xl font-bold text-slate-900 flex items-center gap-2.5">
                    <Printer className="text-indigo-600" size={24} />
                    <span>Agentes y Conectores Locales</span>
                </h1>
                <p className="text-xs md:text-sm text-slate-500 mt-1">
                    Agente unificado automático por sucursal (Impresión POS, Fusion FFC, Cámaras CCTV y Biométrico ZKTeco) y utilidades de impresión.
                </p>
            </div>

            <UnifiedAgentBranchPanel />

            <PrintAgentStatusCard
                agentHealth={agentHealth}
                serverMeta={serverMeta}
                isCheckingHealth={isCheckingHealth}
                onRefreshHealth={refreshHealth}
            />

            <PrintAgentDownloadCard serverMeta={serverMeta} />

            <OtherAgentsOverview />
        </div>
    );
};

export default LocalAgentsConfig;
