import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Box, Paper, Tabs, Tab, Typography, Chip, Button, IconButton, Tooltip, TextField, Menu, MenuItem, ListItemIcon,
    ListItemText, alpha, useTheme,
} from '@mui/material';
import {
    ImportExportOutlined, MoveToInboxOutlined, OutboxOutlined, LocalShippingOutlined, ShoppingCartOutlined, DeleteForever,
    FileDownloadOutlined, GridOnOutlined, PictureAsPdfOutlined, Refresh, EditOutlined, Save, Close,
} from '@mui/icons-material';
import { collection, doc, getDocs, orderBy, query, updateDoc, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useDebounce } from '../../hooks/useDebounce';
import { fmtData, fmtHora } from '../../utils/cautelaPrazo';
import { normalizar } from '../../components/dashboard/painelUtils';
import { PageHeader, CampoBusca, AssinaturaChip, BotaoWhatsApp, FiltroPilulas, clamp } from '../../components/pesquisa/PesquisaUi';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import ExcluirMovDialog from '../../components/pesquisa/ExcluirMovDialog';
import ExportMovimentacoesPdfDialog from '../../dialogs/ExportMovimentacoesPdfDialog';

const TIPO_DA_ABA = { entradas: 'entrada', saidas: 'saída' };

/** Observação da entrada, editável na própria linha (admin / admingeral). */
function ObservacaoInline({ mov, podeEditar, onSalva }) {
    const [editando, setEditando] = useState(false);
    const [texto, setTexto] = useState('');
    const [salvando, setSalvando] = useState(false);

    const salvar = async () => {
        setSalvando(true);
        try {
            const novo = texto.trim() || null;
            await updateDoc(doc(db, 'movimentacoes', mov.id), { observacoes: novo });
            onSalva(mov, novo);
            setEditando(false);
        } catch (e) {
            console.error('Observação:', e);
            alert(`Erro ao salvar observação: ${e.message}`);
        } finally {
            setSalvando(false);
        }
    };

    if (editando) {
        return (
            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'flex-start' }} onClick={(e) => e.stopPropagation()}>
                <TextField
                    value={texto} onChange={(e) => setTexto(e.target.value)} multiline minRows={1} maxRows={6} size="small" autoFocus fullWidth disabled={salvando}
                    placeholder="Digite a observação..."
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) salvar(); if (e.key === 'Escape') setEditando(false); }}
                    sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2, fontSize: '0.8rem' } }}
                />
                <Tooltip title="Salvar (Ctrl+Enter)"><span><IconButton size="small" color="success" onClick={salvar} disabled={salvando}><Save fontSize="small" /></IconButton></span></Tooltip>
                <Tooltip title="Cancelar (Esc)"><span><IconButton size="small" onClick={() => setEditando(false)} disabled={salvando}><Close fontSize="small" /></IconButton></span></Tooltip>
            </Box>
        );
    }
    return (
        <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'flex-start', '&:hover .editar': { opacity: 1 } }}>
            <Typography variant="body2" sx={{ flex: 1, fontSize: '0.82rem', whiteSpace: 'normal', wordBreak: 'break-word', color: mov.observacoes ? 'text.primary' : 'text.disabled', fontStyle: mov.observacoes ? 'normal' : 'italic' }}>
                {mov.observacoes || 'Sem observação'}
            </Typography>
            {podeEditar && (
                <Tooltip title="Editar observação">
                    <IconButton className="editar" size="small" onClick={(e) => { e.stopPropagation(); setTexto(mov.observacoes || ''); setEditando(true); }} sx={{ opacity: { xs: 1, md: 0 }, transition: 'opacity 0.15s', color: 'primary.main' }}>
                        <EditOutlined sx={{ fontSize: 16 }} />
                    </IconButton>
                </Tooltip>
            )}
        </Box>
    );
}

export default function EntradasSaidas() {
    const theme = useTheme();
    const [params, setParams] = useSearchParams();
    const currentUser = useCurrentUser();
    const aba = params.get('aba') === 'saidas' ? 'saidas' : 'entradas';

    const [dados, setDados] = useState({ entradas: null, saidas: null });
    const [carregando, setCarregando] = useState(false);
    const [busca, setBusca] = useState('');
    const buscaDeb = useDebounce(busca, 250);
    const [destino, setDestino] = useState('todos');
    const [detalhe, setDetalhe] = useState(null);
    const [excluindo, setExcluindo] = useState(null);
    const [pdfAberto, setPdfAberto] = useState(false);
    const [menuExportar, setMenuExportar] = useState(null);

    const role = currentUser.role;
    const isAdminGeral = role === 'admingeral';
    const podeEditarObs = role === 'admin' || role === 'admingeral';

    const carregar = useCallback(async (qual) => {
        setCarregando(true);
        try {
            const snap = await getDocs(query(collection(db, 'movimentacoes'), where('type', '==', TIPO_DA_ABA[qual]), orderBy('date', 'desc')));
            setDados((d) => ({ ...d, [qual]: snap.docs.map((x) => ({ id: x.id, ...x.data() })) }));
        } catch (e) {
            console.error(`Movimentações (${qual}):`, e);
            setDados((d) => ({ ...d, [qual]: [] }));
        } finally {
            setCarregando(false);
        }
    }, []);

    useEffect(() => { if (dados[aba] === null) carregar(aba); }, [aba, dados, carregar]);

    const atualizarLocal = (mov, patch) => {
        setDados((d) => ({ entradas: d.entradas?.map((m) => (m.id === mov.id ? { ...m, ...patch } : m)) ?? null, saidas: d.saidas?.map((m) => (m.id === mov.id ? { ...m, ...patch } : m)) ?? null }));
        setDetalhe((x) => (x && x.id === mov.id ? { ...x, ...patch } : x));
    };
    const removerLocal = (mov) => {
        setDados((d) => ({ entradas: d.entradas?.filter((m) => m.id !== mov.id) ?? null, saidas: d.saidas?.filter((m) => m.id !== mov.id) ?? null }));
        if (detalhe?.id === mov.id) setDetalhe(null);
    };

    const lista = dados[aba];
    const contagemDestino = useMemo(() => {
        const s = dados.saidas || [];
        return { todos: s.length, viatura: s.filter((m) => m.subtype === 'viatura').length, consumo: s.filter((m) => m.subtype !== 'viatura').length };
    }, [dados.saidas]);

    const linhas = useMemo(() => {
        let base = lista || [];
        if (aba === 'saidas' && destino !== 'todos') base = base.filter((m) => (destino === 'viatura' ? m.subtype === 'viatura' : m.subtype !== 'viatura'));
        if (buscaDeb.trim()) {
            const palavras = normalizar(buscaDeb).split(/\s+/).filter(Boolean);
            base = base.filter((m) => {
                const t = normalizar([m.material_description, m.user_name, m.sender_name, m.viatura_description, m.observacoes, m.categoria].filter(Boolean).join(' '));
                return palavras.every((p) => t.includes(p));
            });
        }
        return base;
    }, [lista, aba, destino, buscaDeb]);

    const colMaterial = {
        key: 'material', label: 'Material', minWidth: 200,
        render: (m) => (
            <Box>
                <Typography variant="body2" sx={{ fontWeight: 700, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                {m.categoria && <Typography variant="caption" color="text.secondary">{m.categoria}</Typography>}
            </Box>
        ),
    };
    const colQtd = { key: 'qtd', label: 'Qtd', align: 'center', width: 70, render: (m) => <Chip size="small" label={m.quantity ?? '—'} sx={{ fontWeight: 800, minWidth: 44 }} color={aba === 'entradas' ? 'info' : 'secondary'} /> };
    const colData = {
        key: 'data', label: 'Data', minWidth: 110,
        render: (m) => <Typography variant="body2" sx={{ fontWeight: 600 }}>{fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box></Typography>,
    };
    const colPor = { key: 'por', label: 'Registrada por', minWidth: 130, render: (m) => <Typography variant="caption" color="text.secondary">{m.sender_name || '—'}</Typography> };
    const colAcoes = isAdminGeral ? [{
        key: 'acoes', label: '', align: 'right', width: 60,
        render: (m) => (
            <Tooltip title="Excluir movimentação">
                <IconButton size="small" sx={{ color: 'error.main' }} onClick={(e) => { e.stopPropagation(); setExcluindo(m); }}><DeleteForever fontSize="small" /></IconButton>
            </Tooltip>
        ),
    }] : [];

    const colunas = aba === 'entradas'
        ? [colMaterial, colQtd, { key: 'obs', label: 'Observação', minWidth: 260, width: 380, render: (m) => <ObservacaoInline mov={m} podeEditar={podeEditarObs} onSalva={(mov, novo) => atualizarLocal(mov, { observacoes: novo })} /> }, colData, colPor, ...colAcoes]
        : [
            colMaterial, colQtd,
            {
                key: 'destino', label: 'Destino', minWidth: 160,
                render: (m) => (m.subtype === 'viatura'
                    ? <Chip size="small" variant="outlined" color="info" icon={<LocalShippingOutlined sx={{ fontSize: '1rem !important' }} />} label={m.viatura_description || 'Viatura'} sx={{ fontWeight: 600, maxWidth: 240 }} />
                    : <Chip size="small" variant="outlined" icon={<ShoppingCartOutlined sx={{ fontSize: '1rem !important' }} />} label={m.subtype === 'consumo' ? 'Consumo' : 'Saída'} sx={{ fontWeight: 600 }} />),
            },
            {
                key: 'militar', label: 'Responsável', minWidth: 160,
                render: (m) => (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Typography variant="body2" sx={{ ...clamp(2) }}>{m.user_name || '—'}</Typography>
                        <BotaoWhatsApp telefone={m.telefone_responsavel} />
                    </Box>
                ),
            },
            { key: 'assin', label: 'Assinatura', minWidth: 130, render: (m) => (m.signed === undefined ? '—' : <AssinaturaChip signed={m.signed} />) },
            colData, colPor, ...colAcoes,
        ];

    const mudarAba = (v) => { const p = new URLSearchParams(params); if (v === 'saidas') p.set('aba', 'saidas'); else p.delete('aba'); setParams(p, { replace: true }); };

    return (
        <Box>
            <PageHeader
                icon={ImportExportOutlined}
                cor={theme.palette.info.main}
                titulo="Entradas e saídas"
                subtitulo="Entradas no estoque e saídas por consumo ou para viatura"
                voltarPara="/search"
                acoes={(
                    <Button variant="outlined" startIcon={<FileDownloadOutlined />} onClick={(e) => setMenuExportar(e.currentTarget)} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                        Exportar
                    </Button>
                )}
            />

            <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, mb: 2, overflow: 'hidden' }}>
                <Box sx={{ borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}`, bgcolor: alpha(theme.palette.info.main, theme.palette.mode === 'dark' ? 0.1 : 0.04), px: { xs: 0.5, sm: 1.5 } }}>
                    <Tabs value={aba} onChange={(_, v) => mudarAba(v)} sx={{ '& .MuiTab-root': { textTransform: 'none', fontWeight: 700, minHeight: 50 }, '& .MuiTabs-indicator': { height: 3, borderRadius: 3 } }}>
                        <Tab value="entradas" icon={<MoveToInboxOutlined sx={{ fontSize: 20 }} />} iconPosition="start" label={`Entradas${dados.entradas ? ` (${dados.entradas.length})` : ''}`} />
                        <Tab value="saidas" icon={<OutboxOutlined sx={{ fontSize: 20 }} />} iconPosition="start" label={`Saídas${dados.saidas ? ` (${dados.saidas.length})` : ''}`} />
                    </Tabs>
                </Box>
                <Box sx={{ p: { xs: 1.25, sm: 1.75 }, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>
                            <CampoBusca value={busca} onChange={setBusca} placeholder={aba === 'entradas' ? 'Buscar por material, observação ou quem registrou...' : 'Buscar por material, viatura, responsável...'} />
                        </Box>
                        <Tooltip title="Recarregar"><span><IconButton onClick={() => carregar(aba)} disabled={carregando} aria-label="Recarregar"><Refresh /></IconButton></span></Tooltip>
                        <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto', fontWeight: 600 }}>{carregando || lista === null ? 'Carregando...' : `${linhas.length} registro(s)`}</Typography>
                    </Box>
                    {aba === 'saidas' && (
                        <FiltroPilulas
                            valor={destino}
                            onChange={setDestino}
                            opcoes={[
                                { valor: 'todos', label: 'Todas', contagem: contagemDestino.todos },
                                { valor: 'viatura', label: 'Para viatura', contagem: contagemDestino.viatura, cor: 'info' },
                                { valor: 'consumo', label: 'Consumo', contagem: contagemDestino.consumo, cor: 'secondary' },
                            ]}
                        />
                    )}
                </Box>
            </Paper>

            <ResultList
                rows={linhas}
                columns={colunas}
                loading={carregando || lista === null}
                onRowClick={setDetalhe}
                vazio={{ titulo: aba === 'entradas' ? 'Nenhuma entrada encontrada' : 'Nenhuma saída encontrada', descricao: busca ? 'Nada bate com a busca.' : 'Não há registros.' }}
            />

            <Menu anchorEl={menuExportar} open={Boolean(menuExportar)} onClose={() => setMenuExportar(null)}>
                <MenuItem disabled={linhas.length === 0} onClick={() => { setMenuExportar(null); exportarMovimentacoes(linhas, aba === 'entradas' ? 'movimentacoes_entradas' : 'movimentacoes_saidas'); }}>
                    <ListItemIcon><GridOnOutlined fontSize="small" color="success" /></ListItemIcon>
                    <ListItemText primary="Planilha Excel" secondary={`${linhas.length} registro(s) da lista atual`} />
                </MenuItem>
                <MenuItem onClick={() => { setMenuExportar(null); setPdfAberto(true); }}>
                    <ListItemIcon><PictureAsPdfOutlined fontSize="small" color="error" /></ListItemIcon>
                    <ListItemText primary="Relatório em PDF" secondary="Por período e tipos de movimentação" />
                </MenuItem>
            </Menu>

            <MovDetalhesDrawer open={Boolean(detalhe)} mov={detalhe} onClose={() => setDetalhe(null)} podeEditarObs={podeEditarObs} onObsSalva={(mov, novo) => atualizarLocal(mov, { observacoes: novo })} />
            <ExcluirMovDialog mov={excluindo} onClose={() => setExcluindo(null)} onExcluida={removerLocal} />
            <ExportMovimentacoesPdfDialog open={pdfAberto} onClose={() => setPdfAberto(false)} searchTerm={busca} />
        </Box>
    );
}

