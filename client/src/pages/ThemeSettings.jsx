import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Palette } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { ThemeSettingsTab } from '../components/settings';
import { parseUserPermissions } from '../components/layout/sidebar/sidebarPermissions';

const ThemeSettings = () => {
    const { user } = useAuth();
    const queryClient = useQueryClient();

    const permissions = parseUserPermissions(user);
    const canSaveCompanyTheme =
        user?.role === 'SuperAdmin' ||
        permissions.includes('manage_system_settings') ||
        permissions.includes('manage_settings') ||
        permissions.includes('manage_companies');

    const { data: settings } = useQuery({
        queryKey: ['system-settings'],
        queryFn: async () => (await axios.get('/api/settings')).data,
    });

    const saveCompanyMutation = useMutation({
        mutationFn: (payload) => axios.put('/api/settings', payload),
        onSuccess: () => {
            queryClient.invalidateQueries(['system-settings']);
            queryClient.invalidateQueries(['public-settings']);
            toast.success('Tema predeterminado de la empresa guardado correctamente');
        },
        onError: (err) => {
            toast.error(err.response?.data?.message || 'Error al guardar el tema de la empresa');
        },
    });

    const handleSaveCompanyTheme = (themePreset, themeCustomJson) => {
        saveCompanyMutation.mutate({
            theme_preset: themePreset,
            theme_custom_json: themePreset === 'custom' ? themeCustomJson : (themeCustomJson || null),
        });
    };

    return (
        <div className="max-w-5xl mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                    <Palette size={22} />
                </div>
                <div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                        Tema y Apariencia
                    </h2>
                    <p className="text-sm sm:text-base text-slate-500 font-medium">
                        Personaliza tu entorno visual con Color SIPE o los modos de lectura ergonómica
                    </p>
                </div>
            </div>

            <ThemeSettingsTab
                companyPreset={settings?.theme_preset}
                onSaveCompanyTheme={canSaveCompanyTheme ? handleSaveCompanyTheme : undefined}
                isSavingCompany={saveCompanyMutation.isPending}
            />
        </div>
    );
};

export default ThemeSettings;
