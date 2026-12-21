import { Layers, Table as TableIcon } from 'lucide-react';
import Table from '../ui/Table';

export default function DatabaseTablesPanel({ metrics, isLoading }) {
    const tables = Array.isArray(metrics?.database?.top_tables) ? metrics.database.top_tables : [];
    const totalDbMb = metrics?.database?.total_mb || 1;

    const headers = [
        { label: 'Tabla', sortKey: 'name', sortType: 'string' },
        { label: 'Filas Estimadas', sortKey: 'rows', sortType: 'number', className: 'text-right' },
        { label: 'Datos (MB)', sortKey: 'data_mb', sortType: 'number', className: 'text-right' },
        { label: 'Índices (MB)', sortKey: 'index_mb', sortType: 'number', className: 'text-right' },
        { label: 'Total (MB)', sortKey: 'size_mb', sortType: 'number', className: 'text-right' },
        { label: 'Proporción de BD', sortKey: 'size_mb', sortType: 'number', className: 'text-right' },
    ];

    return (
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-indigo-500" />
                    <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                        Tablas con Mayor Consumo en Base de Datos
                    </h3>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {metrics?.database?.total_mb || 0} MB totales (Datos: {metrics?.database?.data_mb || 0} MB • Índices: {metrics?.database?.index_mb || 0} MB) en {metrics?.database?.total_tables || 0} tablas
                </span>
            </div>

            <Table
                headers={headers}
                data={tables}
                isLoading={isLoading}
                compact
                emptyMessage="No hay información de tablas disponible."
                renderRow={(table) => {
                    const tablePercent = Math.min(100, Math.round(((table.size_mb || 0) / totalDbMb) * 100));
                    return (
                        <tr key={table.name} className="hover:bg-slate-50 dark:hover:bg-slate-700/40 transition-colors">
                            <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-200 text-[12px]">
                                <div className="flex items-center gap-2">
                                    <TableIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <code className="text-[12px]">{table.name}</code>
                                </div>
                            </td>
                            <td className="px-3 py-2 text-right text-[12px] text-slate-600 dark:text-slate-300 font-mono">
                                {(table.rows || 0).toLocaleString()}
                            </td>
                            <td className="px-3 py-2 text-right text-[12px] text-slate-600 dark:text-slate-300 font-mono">
                                {(table.data_mb || 0).toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right text-[12px] text-slate-600 dark:text-slate-300 font-mono">
                                {(table.index_mb || 0).toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right text-[12px] font-bold text-slate-800 dark:text-white font-mono">
                                {(table.size_mb || 0).toFixed(2)} MB
                            </td>
                            <td className="px-3 py-2 text-right">
                                <div className="flex items-center justify-end gap-2">
                                    <div className="w-20 bg-slate-100 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden hidden sm:block">
                                        <div
                                            className="h-full bg-indigo-500 rounded-full"
                                            style={{ width: `${tablePercent}%` }}
                                        />
                                    </div>
                                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 w-9 text-right">
                                        {tablePercent}%
                                    </span>
                                </div>
                            </td>
                        </tr>
                    );
                }}
            />
        </div>
    );
}
