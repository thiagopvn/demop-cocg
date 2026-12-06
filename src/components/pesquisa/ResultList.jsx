import { useEffect, useState } from 'react';
import {
    Box, Paper, Table, TableBody, TableCell, TableHead, TableRow, TablePagination, Typography, Skeleton,
    alpha, useMediaQuery, useTheme,
} from '@mui/material';
import { EstadoVazio } from './PesquisaUi';

/**
 * Lista de resultados da Central de Pesquisa.
 * - computador: tabela enxuta, cabeçalho fixo, linha clicável;
 * - celular: um cartão por registro (`mobile(row)`), ou rótulo: valor das colunas.
 *
 * columns: [{ key, label, render(row), width, minWidth, align, hideOnMobile }]
 */
export default function ResultList({
    rows = [],
    columns = [],
    loading = false,
    onRowClick,
    mobile,
    rowSx,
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

    // Volta para uma página válida quando a lista encolhe (filtro/busca)
    useEffect(() => {
        const ultima = Math.max(0, Math.ceil(rows.length / porPagina) - 1);
        if (page > ultima) setPage(ultima);
    }, [rows.length, porPagina, page]);

    const visiveis = rows.slice(page * porPagina, page * porPagina + porPagina);
    const borda = semBorda ? 'none' : `1px solid ${alpha(theme.palette.divider, 1)}`;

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
            sx={{ borderTop: semBorda ? 'none' : `1px solid ${alpha(theme.palette.divider, 1)}`, '.MuiTablePagination-toolbar': { flexWrap: 'wrap', justifyContent: 'center', px: { xs: 0.5, sm: 2 } } }}
        />
    );

    if (loading) {
        return (
            <Paper elevation={0} sx={{ borderRadius: semBorda ? 0 : 3, border: borda, p: 2, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} variant="rounded" height={isMobile ? 84 : 44} />)}
            </Paper>
        );
    }

    if (rows.length === 0) {
        return (
            <Paper elevation={0} sx={{ borderRadius: semBorda ? 0 : 3, border: borda }}>
                <EstadoVazio {...vazio} />
            </Paper>
        );
    }

    if (isMobile) {
        return (
            <Box>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    {visiveis.map((row) => (
                        <Paper
                            key={getRowId(row)}
                            elevation={0}
                            onClick={onRowClick ? () => onRowClick(row) : undefined}
                            sx={{
                                p: 1.5, borderRadius: 2.5, border: `1px solid ${alpha(theme.palette.divider, 1)}`,
                                cursor: onRowClick ? 'pointer' : 'default',
                                '&:active': onRowClick ? { bgcolor: alpha(theme.palette.primary.main, 0.04) } : {},
                                ...(rowSx ? rowSx(row) : {}),
                            }}
                        >
                            {mobile ? mobile(row) : (
                                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                                    {columns.filter((c) => !c.hideOnMobile).map((c, i) => (
                                        <Box key={c.key} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                                            {i > 0 && <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, flexShrink: 0, pt: 0.25 }}>{c.label}</Typography>}
                                            <Box sx={{ minWidth: 0, textAlign: i > 0 ? 'right' : 'left', flex: i > 0 ? undefined : 1 }}>{c.render ? c.render(row) : (row[c.key] ?? '—')}</Box>
                                        </Box>
                                    ))}
                                </Box>
                            )}
                        </Paper>
                    ))}
                </Box>
                {paginacao && <Paper elevation={0} sx={{ mt: 1.25, borderRadius: 2.5, border: `1px solid ${alpha(theme.palette.divider, 1)}` }}>{paginacao}</Paper>}
            </Box>
        );
    }

    return (
        <Paper elevation={0} sx={{ borderRadius: semBorda ? 0 : 3, border: borda, overflow: 'hidden' }}>
            <Box sx={{ overflowX: 'auto' }}>
                <Table size="small" stickyHeader>
                    <TableHead>
                        <TableRow>
                            {columns.map((c) => (
                                <TableCell
                                    key={c.key}
                                    align={c.align || 'left'}
                                    sx={{
                                        width: c.width, minWidth: c.minWidth, whiteSpace: 'nowrap', py: 1.25,
                                        fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'text.secondary',
                                        bgcolor: theme.palette.mode === 'dark' ? alpha(theme.palette.primary.main, 0.1) : alpha(theme.palette.primary.main, 0.035),
                                        borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}`,
                                    }}
                                >
                                    {c.label}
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
                                sx={{ cursor: onRowClick ? 'pointer' : 'default', '&:last-child td': { borderBottom: 0 }, ...(rowSx ? rowSx(row) : {}) }}
                            >
                                {columns.map((c) => (
                                    <TableCell key={c.key} align={c.align || 'left'} sx={{ py: 1.25, verticalAlign: 'middle', borderBottom: `1px solid ${alpha(theme.palette.divider, 0.7)}` }}>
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
