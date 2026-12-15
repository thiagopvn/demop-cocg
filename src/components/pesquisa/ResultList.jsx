import { useEffect, useMemo, useState } from 'react';
import {
    Box, Paper, Table, TableBody, TableCell, TableHead, TableRow, TablePagination, TableSortLabel, Typography, Skeleton,
    useMediaQuery, useTheme,
} from '@mui/material';
import { EstadoVazio } from './PesquisaUi';

const comparar = (a, b) => {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    return typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'pt-BR', { numeric: true, sensitivity: 'base' });
};

/**
 * Lista de resultados da pesquisa.
 * - computador: tabela, linha clicável, cabeçalho clicável para ordenar (colunas com `ordenar`);
 * - celular: um cartão por registro (`mobile(row)`), ou rótulo: valor das colunas.
 *
 * columns: [{ key, label, render(row), ordenar(row) => número|texto, width, minWidth, align, hideOnMobile }]
 * Sem clique no cabeçalho, vale a ordem em que `rows` chega.
 */
export default function ResultList({
    rows = [],
    columns = [],
    loading = false,
    onRowClick,
    mobile,
    getRowId = (r) => r.id,
    pageSize = 25,
    pageSizeOptions = [10, 25, 50, 100],
    vazio = { titulo: 'Nada encontrado', descricao: 'Tente outro filtro ou outra busca.' },
    semBorda = false,
}) {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('md'));
    const [page, setPage] = useState(0);
    const [porPagina, setPorPagina] = useState(pageSize);
    const [ordem, setOrdem] = useState(null); // { key, dir }

    const ordenadas = useMemo(() => {
        const col = ordem && columns.find((c) => c.key === ordem.key && c.ordenar);
        if (!col) return rows;
        const sinal = ordem.dir === 'asc' ? 1 : -1;
        return [...rows].sort((a, b) => sinal * comparar(col.ordenar(a), col.ordenar(b)));
        // `columns` é recriado a cada render pelas telas; a chave basta para refazer a ordenação
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows, ordem]);

    // Volta para uma página válida quando a lista encolhe (filtro/busca)
    useEffect(() => {
        const ultima = Math.max(0, Math.ceil(rows.length / porPagina) - 1);
        if (page > ultima) setPage(ultima);
    }, [rows.length, porPagina, page]);

    const alternar = (key) => {
        setOrdem((o) => (o?.key !== key ? { key, dir: 'asc' } : o.dir === 'asc' ? { key, dir: 'desc' } : null));
        setPage(0);
    };

    const visiveis = ordenadas.slice(page * porPagina, page * porPagina + porPagina);
    const moldura = semBorda ? {} : { border: '1px solid', borderColor: 'divider', borderRadius: 1 };

    const paginacao = rows.length > pageSizeOptions[0] && (
        <TablePagination
            component="div"
            count={rows.length}
            page={page}
            onPageChange={(_, p) => { setPage(p); }}
            rowsPerPage={porPagina}
            onRowsPerPageChange={(e) => { setPorPagina(parseInt(e.target.value, 10)); setPage(0); }}
            rowsPerPageOptions={pageSizeOptions}
            labelRowsPerPage={isMobile ? 'Por página:' : 'Linhas por página:'}
            labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
            sx={{ borderTop: '1px solid', borderColor: 'divider', '.MuiTablePagination-toolbar': { flexWrap: 'wrap', justifyContent: 'center', px: { xs: 0.5, sm: 2 } } }}
        />
    );

    if (loading) {
        return (
            <Paper elevation={0} sx={{ ...moldura, p: 2, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} variant="rounded" height={isMobile ? 84 : 44} />)}
            </Paper>
        );
    }

    if (rows.length === 0) {
        return <Paper elevation={0} sx={moldura}><EstadoVazio {...vazio} /></Paper>;
    }

    if (isMobile) {
        return (
            <Box>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {visiveis.map((row) => (
                        <Paper
                            key={getRowId(row)}
                            elevation={0}
                            onClick={onRowClick ? () => onRowClick(row) : undefined}
                            sx={{
                                p: 1.5, borderRadius: 1, border: '1px solid', borderColor: 'divider',
                                cursor: onRowClick ? 'pointer' : 'default',
                                '&:active': onRowClick ? { bgcolor: 'action.hover' } : {},
                            }}
                        >
                            {mobile ? mobile(row) : (
                                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                                    {columns.filter((c) => !c.hideOnMobile).map((c, i) => (
                                        <Box key={c.key} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                                            {i > 0 && c.label && <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0, pt: 0.25 }}>{c.label}</Typography>}
                                            <Box sx={{ minWidth: 0, textAlign: i > 0 ? 'right' : 'left', flex: i > 0 ? undefined : 1 }}>{c.render ? c.render(row) : (row[c.key] ?? '—')}</Box>
                                        </Box>
                                    ))}
                                </Box>
                            )}
                        </Paper>
                    ))}
                </Box>
                {paginacao && <Paper elevation={0} sx={{ mt: 1, borderRadius: 1, border: '1px solid', borderColor: 'divider', '& > div': { borderTop: 0 } }}>{paginacao}</Paper>}
            </Box>
        );
    }

    return (
        <Paper elevation={0} sx={{ ...moldura, overflow: 'hidden' }}>
            <Box sx={{ overflowX: 'auto' }}>
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            {columns.map((c) => (
                                <TableCell
                                    key={c.key}
                                    align={c.align || 'left'}
                                    sortDirection={ordem?.key === c.key ? ordem.dir : false}
                                    sx={{ width: c.width, minWidth: c.minWidth, whiteSpace: 'nowrap', py: 1.25, fontSize: '0.8125rem', fontWeight: 600, color: 'text.secondary', borderBottom: '1px solid', borderColor: 'divider' }}
                                >
                                    {c.ordenar ? (
                                        <TableSortLabel active={ordem?.key === c.key} direction={ordem?.key === c.key ? ordem.dir : 'asc'} onClick={() => alternar(c.key)}>
                                            {c.label}
                                        </TableSortLabel>
                                    ) : c.label}
                                </TableCell>
                            ))}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {visiveis.map((row) => (
                            <TableRow
                                key={getRowId(row)}
                                hover={Boolean(onRowClick)}
                                onClick={onRowClick ? () => onRowClick(row) : undefined}
                                sx={{ cursor: onRowClick ? 'pointer' : 'default', '&:last-child td': { borderBottom: 0 } }}
                            >
                                {columns.map((c) => (
                                    <TableCell key={c.key} align={c.align || 'left'} sx={{ py: 1.25, verticalAlign: 'top', borderBottom: '1px solid', borderColor: 'divider' }}>
                                        {c.render ? c.render(row) : (row[c.key] ?? '—')}
                                    </TableCell>
                                ))}
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </Box>
            {paginacao}
        </Paper>
    );
}
