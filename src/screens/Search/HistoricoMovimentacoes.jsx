import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Box, Paper, Typography, Button, ToggleButtonGroup, ToggleButton, Autocomplete, TextField, ButtonBase, Skeleton,
    Alert,
} from '@mui/material';
import {
    FileDownloadOutlined, AssignmentOutlined, AssignmentReturnOutlined, MoveToInboxOutlined,
    OutboxOutlined, BuildOutlined, SwapHorizOutlined, NoteAltOutlined, CompareArrowsOutlined, ExpandMore, PersonOutline,
} from '@mui/icons-material';
import { collection, getDocs, limit, orderBy, query, startAfter, Timestamp, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportToExcel } from '../../firebase/xlsx';
import { useUsuariosPesquisa } from '../../hooks/useListasPesquisa';
import { useDebounce } from '../../hooks/useDebounce';
import { ACOES, GRUPOS, chaveAutor, eventosDaMovimentacao } from '../../utils/historicoMovimentacoes';
import { fmtDataHora } from '../../utils/cautelaPrazo';
import { normalizar } from '../../components/dashboard/painelUtils';
import { CampoBusca, FiltroPilulas, StatusRotulo, EstadoVazio } from '../../components/pesquisa/PesquisaUi';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import UserAvatar, { ROLE_LABELS } from '../../components/UserAvatar';

const PAGINA = 1000;
const MOSTRAR = 150;
const PERIODOS = [
    { valor: '7', label: '7 dias' },
    { valor: '30', label: '30 dias' },
    { valor: '90', label: '90 dias' },
    { valor: '365', label: '1 ano' },
    { valor: 'tudo', label: 'Tudo' },
];
const PAPEIS_ADMIN = ['admin', 'admingeral', 'BensPatrimoniais'];

const ICONE_GRUPO = {
    cautela: AssignmentOutlined, devolucao: AssignmentReturnOutlined, entrada: MoveToInboxOutlined, saida: OutboxOutlined,
    reparo: BuildOutlined, troca: SwapHorizOutlined, justificativa: NoteAltOutlined, outros: CompareArrowsOutlined,
};

/** Junta os documentos das consultas num Map por id (atual = null recomeça do zero). */
const mesclar = (atual, snaps) => {
    const novo = atual ? new Map(atual) : new Map();
    for (const snap of snaps) for (const d of snap.docs) novo.set(d.id, { id: d.id, ...d.data() });
    return novo;
};

const inicioPeriodo = (p) => (p === 'tudo' ? null : new Date(Date.now() - Number(p) * 86400000));

function rotuloDia(d) {
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const dia = new Date(d); dia.setHours(0, 0, 0, 0);
    const diff = Math.round((hoje - dia) / 86400000);
    if (diff === 0) return 'Hoje';
    if (diff === 1) return 'Ontem';
    const txt = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return txt.charAt(0).toUpperCase() + txt.slice(1);
}

export default function HistoricoMovimentacoes() {
    const { itens: usuarios } = useUsuariosPesquisa();

    const [periodo, setPeriodo] = useState('30');
    const [autorSel, setAutorSel] = useState(null); // { chave, id, nome }
    const [grupo, setGrupo] = useState('todos');
    const [busca, setBusca] = useState('');
    const buscaDeb = useDebounce(busca, 250);

    const [docs, setDocs] = useState(() => new Map());
    const [carregando, setCarregando] = useState(true);
    const [erro, setErro] = useState('');
    const [cursor, setCursor] = useState(null); // último doc da consulta principal (paginação)
    const [temMais, setTemMais] = useState(false);
    const [mostrar, setMostrar] = useState(MOSTRAR);
    const [detalhe, setDetalhe] = useState(null);
    const geracao = useRef(0);

    const usuariosPorId = useMemo(() => new Map(usuarios.map((u) => [u.id, u])), [usuarios]);

    const carregar = useCallback(async () => {
        const minha = ++geracao.current;
        setCarregando(true);
        setErro('');
        setMostrar(MOSTRAR);
        const col = collection(db, 'movimentacoes');
        try {
            if (autorSel?.id) {
                // Todos os registros deste administrador (consultas de igualdade, sem índice composto)
                const snaps = await Promise.all([
                    getDocs(query(col, where('sender', '==', autorSel.id))),
                    getDocs(query(col, where('devolvido_por', '==', autorSel.id))),
                    getDocs(query(col, where('transferred_by', '==', autorSel.id))),
                    getDocs(query(col, where('justificativa_atraso.autor_id', '==', autorSel.id))),
                    getDocs(query(col, where('ultimo_comentario.autor_id', '==', autorSel.id))),
                ]);
                if (minha !== geracao.current) return;
                setDocs(() => mesclar(null, snaps));
                setCursor(null);
                setTemMais(false);
            } else {
                const ini = inicioPeriodo(periodo);
                const principal = ini
                    ? query(col, where('date', '>=', Timestamp.fromDate(ini)), orderBy('date', 'desc'), limit(PAGINA))
                    : query(col, orderBy('date', 'desc'), limit(PAGINA));
                const extras = ini ? [
                    // Encerramentos, mudanças de tipo e justificativas de registros mais antigos que o período
                    query(col, where('returned_date', '>=', Timestamp.fromDate(ini)), orderBy('returned_date', 'desc'), limit(PAGINA)),
                    query(col, where('transferred_at', '>=', Timestamp.fromDate(ini)), orderBy('transferred_at', 'desc'), limit(PAGINA)),
                    query(col, where('justificativa_atraso.em', '>=', Timestamp.fromDate(ini)), orderBy('justificativa_atraso.em', 'desc'), limit(PAGINA)),
                    query(col, where('ultimo_comentario.em', '>=', Timestamp.fromDate(ini)), orderBy('ultimo_comentario.em', 'desc'), limit(PAGINA)),
                ] : [];
                const resultados = await Promise.allSettled([getDocs(principal), ...extras.map((q) => getDocs(q))]);
                if (minha !== geracao.current) return;
                const [r0, ...rs] = resultados;
                if (r0.status !== 'fulfilled') throw r0.reason;
                rs.forEach((r) => { if (r.status !== 'fulfilled') console.warn('Histórico (consulta extra):', r.reason); });
                setDocs(() => mesclar(null, [r0.value, ...rs.filter((r) => r.status === 'fulfilled').map((r) => r.value)]));
                setCursor(r0.value.docs[r0.value.docs.length - 1] || null);
                setTemMais(r0.value.docs.length === PAGINA);
            }
        } catch (e) {
            console.error('Histórico de movimentações:', e);
            if (minha === geracao.current) { setErro('Não foi possível carregar o histórico. Tente de novo.'); setDocs(new Map()); }
        } finally {
            if (minha === geracao.current) setCarregando(false);
        }
    }, [periodo, autorSel]);

    useEffect(() => { carregar(); }, [carregar]);

    const carregarMais = async () => {
        if (!cursor) return;
        setCarregando(true);
        try {
            const col = collection(db, 'movimentacoes');
            const ini = inicioPeriodo(periodo);
            const q = ini
                ? query(col, where('date', '>=', Timestamp.fromDate(ini)), orderBy('date', 'desc'), startAfter(cursor), limit(PAGINA))
                : query(col, orderBy('date', 'desc'), startAfter(cursor), limit(PAGINA));
            const snap = await getDocs(q);
            setDocs((atual) => mesclar(atual, [snap]));
            setCursor(snap.docs[snap.docs.length - 1] || cursor);
            setTemMais(snap.docs.length === PAGINA);
        } catch (e) {
            console.error('Histórico (mais):', e);
        } finally {
            setCarregando(false);
        }
    };

    const nomeAutor = useCallback((ev) => usuariosPorId.get(ev.autorId)?.full_name || ev.autorNome || 'Não registrado', [usuariosPorId]);

    // Todos os eventos do período (antes do filtro de administrador)
    const eventosPeriodo = useMemo(() => {
        const ini = inicioPeriodo(periodo);
        const out = [];
        for (const m of docs.values()) for (const ev of eventosDaMovimentacao(m)) if (!ini || ev.data >= ini) out.push(ev);
        return out.sort((a, b) => b.data - a.data);
    }, [docs, periodo]);

    const eventosFiltrados = useMemo(() => {
        const palavras = normalizar(buscaDeb).split(/\s+/).filter(Boolean);
        return eventosPeriodo.filter((ev) => {
            if (grupo !== 'todos' && ACOES[ev.acao]?.grupo !== grupo) return false;
            if (palavras.length) {
                const t = normalizar(`${nomeAutor(ev)} ${ev.frase} ${ev.texto || ''} ${ev.mov.user_name || ''} ${ev.mov.viatura_description || ''}`);
                if (!palavras.every((p) => t.includes(p))) return false;
            }
            return true;
        });
    }, [eventosPeriodo, grupo, buscaDeb, nomeAutor]);

    const ranking = useMemo(() => {
        const mapa = new Map();
        for (const ev of eventosFiltrados) {
            if (ev.porMilitar) continue;
            const k = chaveAutor(ev);
            if (!mapa.has(k)) mapa.set(k, { chave: k, id: ev.autorId, nome: nomeAutor(ev), total: 0, porGrupo: {} });
            const r = mapa.get(k);
            r.total++;
            const g = ACOES[ev.acao]?.grupo || 'outros';
            r.porGrupo[g] = (r.porGrupo[g] || 0) + 1;
        }
        return [...mapa.values()].sort((a, b) => b.total - a.total);
    }, [eventosFiltrados, nomeAutor]);

    const eventos = useMemo(() => (autorSel ? eventosFiltrados.filter((ev) => !ev.porMilitar && chaveAutor(ev) === autorSel.chave) : eventosFiltrados), [eventosFiltrados, autorSel]);

    const contagemGrupos = useMemo(() => {
        const base = autorSel ? eventosPeriodo.filter((ev) => !ev.porMilitar && chaveAutor(ev) === autorSel.chave) : eventosPeriodo;
        const c = { todos: base.length };
        for (const ev of base) { const g = ACOES[ev.acao]?.grupo || 'outros'; c[g] = (c[g] || 0) + 1; }
        return c;
    }, [eventosPeriodo, autorSel]);

    const opcoesAdmin = useMemo(() => {
        const mapa = new Map();
        for (const u of usuarios) if (PAPEIS_ADMIN.includes(u.role)) mapa.set(u.id, { chave: u.id, id: u.id, nome: u.full_name || u.username, role: u.role, foto: u.foto_url });
        for (const r of ranking) if (!mapa.has(r.chave) && r.chave !== 'desconhecido') mapa.set(r.chave, { chave: r.chave, id: r.id, nome: r.nome, role: usuariosPorId.get(r.id)?.role });
        return [...mapa.values()].sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    }, [usuarios, ranking, usuariosPorId]);

    const grupos = useMemo(() => {
        const out = [];
        let atual = null;
        for (const ev of eventos.slice(0, mostrar)) {
            const k = ev.data.toDateString();
            if (!atual || atual.k !== k) { atual = { k, rotulo: rotuloDia(ev.data), itens: [] }; out.push(atual); }
            atual.itens.push(ev);
        }
        return out;
    }, [eventos, mostrar]);

    const exportar = () => {
        exportToExcel(eventos.map((ev) => ({
            'Data/hora': ev.data.toLocaleString('pt-BR'),
            'Quem fez': nomeAutor(ev),
            'Ação': ACOES[ev.acao]?.label || ev.acao,
            'Descrição': `${nomeAutor(ev)} ${ev.frase}`,
            'Material': ev.material,
            'Quantidade': ev.quantidade ?? '',
            'Militar': ev.mov.user_name || '',
            'Viatura': ev.mov.viatura_description || '',
            'Situação atual': ev.mov.status || '',
            'Comentário': ev.texto || '',
            'ID do registro': ev.mov.id,
        })), autorSel ? `historico_${autorSel.nome}` : 'historico_movimentacoes', 'Histórico');
    };

    const selecionarAutor = (a) => setAutorSel(a ? { chave: a.chave, id: a.id || null, nome: a.nome } : null);
    const resumoAutor = autorSel ? ranking.find((r) => r.chave === autorSel.chave) : null;
    const usuarioSel = autorSel?.id ? usuariosPorId.get(autorSel.id) : null;

    return (
        <Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, maxWidth: '75ch' }}>
                Tudo o que cada administrador registrou: cautelas, devoluções, entradas, saídas, reparos e comentários. Só o Admin Geral vê esta lista.
            </Typography>

            <Box sx={{ mb: 2, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                    <ToggleButtonGroup size="small" exclusive value={periodo} onChange={(_, v) => v && setPeriodo(v)} sx={{ '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 700, px: 1.5 } }}>
                        {PERIODOS.map((p) => <ToggleButton key={p.valor} value={p.valor}>{p.label}</ToggleButton>)}
                    </ToggleButtonGroup>
                    <Autocomplete
                        size="small"
                        options={opcoesAdmin}
                        value={opcoesAdmin.find((o) => o.chave === autorSel?.chave) || null}
                        onChange={(_, v) => selecionarAutor(v)}
                        getOptionLabel={(o) => o.nome || ''}
                        isOptionEqualToValue={(a, b) => a.chave === b.chave}
                        sx={{ minWidth: 260, flex: '1 1 260px' }}
                        renderOption={(props, o) => {
                            const { key, ...rest } = props;
                            return (
                                <Box component="li" key={key} {...rest} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                                    <UserAvatar src={o.foto} name={o.nome} role={o.role} size={26} />
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{o.nome}</Typography>
                                        {o.role && <Typography variant="caption" color="text.secondary">{ROLE_LABELS[o.role] || o.role}</Typography>}
                                    </Box>
                                </Box>
                            );
                        }}
                        renderInput={(params) => <TextField {...params} label="Administrador" placeholder="Todos" />}
                    />
                    <Box sx={{ flex: '2 1 260px', minWidth: 0 }}>
                        <CampoBusca value={busca} onChange={setBusca} placeholder="Filtrar por material, militar, viatura ou texto" />
                    </Box>
                    <Button variant="outlined" startIcon={<FileDownloadOutlined />} disabled={eventos.length === 0} onClick={exportar} sx={{ textTransform: 'none', fontWeight: 700 }}>Excel</Button>
                </Box>
                <FiltroPilulas rotulo="Tipo de registro" valor={grupo} onChange={setGrupo} opcoes={GRUPOS.map((g) => ({ valor: g.valor, label: g.label, contagem: contagemGrupos[g.valor] || 0 }))} />
                {autorSel?.id && (
                    <Typography variant="caption" color="text.secondary">
                        Mostrando todos os registros de {autorSel.nome} no período escolhido (busca completa, sem limite de quantidade).
                    </Typography>
                )}
            </Box>

            {erro && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={carregar}>Tentar de novo</Button>}>{erro}</Alert>}

            {/* Quem registrou: ranking (todos) ou resumo do selecionado */}
            {!autorSel && ranking.length > 0 && (
                <Box sx={{ mb: 2 }}>
                    <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 700 }}>Quem registrou</Typography>
                    <Box sx={{ display: 'flex', gap: 1.25, overflowX: 'auto', pb: 1, mt: 0.5 }}>
                        {ranking.slice(0, 12).map((r) => {
                            const u = usuariosPorId.get(r.id);
                            return (
                                <ButtonBase key={r.chave} onClick={() => selecionarAutor(r)} sx={{ borderRadius: 1, flexShrink: 0, textAlign: 'left', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 } }}>
                                    <Paper elevation={0} sx={{ p: 1.5, width: 220, borderRadius: 1, border: '1px solid', borderColor: 'divider', '&:hover': { borderColor: 'text.secondary' } }}>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                            {r.chave === 'desconhecido'
                                                ? <Box sx={{ width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'action.hover' }}><PersonOutline fontSize="small" /></Box>
                                                : <UserAvatar src={u?.foto_url} name={r.nome} role={u?.role} size={34} />}
                                            <Box sx={{ minWidth: 0, flex: 1 }}>
                                                <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>{r.nome}</Typography>
                                                <Typography variant="caption" color="text.secondary" noWrap>{u?.role ? ROLE_LABELS[u.role] : r.chave === 'desconhecido' ? 'registros antigos' : '—'}</Typography>
                                            </Box>
                                            <Typography sx={{ fontWeight: 700, fontSize: '1.1rem', fontVariantNumeric: 'tabular-nums' }}>{r.total}</Typography>
                                        </Box>
                                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }} noWrap>
                                            {Object.entries(r.porGrupo).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g, n]) => `${n} ${GRUPOS.find((x) => x.valor === g)?.label.toLowerCase() || g}`).join(' · ')}
                                        </Typography>
                                    </Paper>
                                </ButtonBase>
                            );
                        })}
                    </Box>
                </Box>
            )}

            {autorSel && (
                <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, mb: 2, borderRadius: 1, border: '1px solid', borderColor: 'divider', display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
                    <UserAvatar src={usuarioSel?.foto_url} name={autorSel.nome} role={usuarioSel?.role} size={48} />
                    <Box sx={{ flex: 1, minWidth: 180 }}>
                        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>{autorSel.nome}</Typography>
                        <Typography variant="body2" color="text.secondary">{usuarioSel?.role ? ROLE_LABELS[usuarioSel.role] : 'Administrador'} · {resumoAutor?.total || 0} registro(s) no período</Typography>
                    </Box>
                    <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {resumoAutor ? Object.entries(resumoAutor.porGrupo).sort((a, b) => b[1] - a[1]).map(([g, n]) => `${n} ${GRUPOS.find((x) => x.valor === g)?.label.toLowerCase() || g}`).join(' · ') : ''}
                    </Typography>
                    <Button size="small" onClick={() => setAutorSel(null)} sx={{ textTransform: 'none', fontWeight: 700 }}>Ver todos</Button>
                </Paper>
            )}

            {/* Linha do tempo */}
            {carregando && docs.size === 0 ? (
                <Paper elevation={0} sx={{ p: 2, borderRadius: 1, border: '1px solid', borderColor: 'divider', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} variant="rounded" height={52} />)}
                </Paper>
            ) : eventos.length === 0 ? (
                <Paper elevation={0} sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider' }}>
                    <EstadoVazio titulo="Nenhum registro" descricao="Não há movimentações com estes filtros. Aumente o período ou limpe a busca." />
                </Paper>
            ) : (
                <Paper elevation={0} sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider', overflow: 'clip' }}>
                    <Box sx={{ px: 2, py: 1, display: 'flex', alignItems: 'center', borderBottom: '1px solid', borderColor: 'divider' }}>
                        <Typography variant="body2" color="text.secondary" sx={{ flex: 1, fontVariantNumeric: 'tabular-nums' }}>{eventos.length} {eventos.length === 1 ? 'registro' : 'registros'}</Typography>
                        {carregando && <Typography variant="caption" color="text.secondary">Atualizando...</Typography>}
                    </Box>
                    {grupos.map((g) => (
                        <Box key={g.k}>
                            <Box sx={{ px: 2, py: 0.75, position: 'sticky', top: 0, zIndex: 1, bgcolor: 'background.default', borderBottom: '1px solid', borderColor: 'divider' }}>
                                <Typography variant="body2" component="h3" sx={{ fontWeight: 700 }}>{g.rotulo} <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}>· {g.itens.length}</Box></Typography>
                            </Box>
                            {g.itens.map((ev) => {
                                const grp = ACOES[ev.acao]?.grupo || 'outros';
                                const Icon = ICONE_GRUPO[grp] || CompareArrowsOutlined;
                                return (
                                    <ButtonBase key={ev.id} onClick={() => setDetalhe(ev.mov)} sx={{ display: 'flex', width: '100%', textAlign: 'left', alignItems: 'flex-start', gap: 1.5, px: 2, py: 1.25, borderBottom: '1px solid', borderColor: 'divider', '&:hover': { bgcolor: 'action.hover' }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
                                        <Typography variant="body2" sx={{ width: 44, flexShrink: 0, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                                            {ev.data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                        </Typography>
                                        <Icon sx={{ fontSize: 19, color: 'text.secondary', flexShrink: 0, mt: 0.1 }} />
                                        <Box sx={{ flex: 1, minWidth: 0 }}>
                                            <Typography variant="body2" sx={{ lineHeight: 1.45 }}>
                                                <Box component="span" sx={{ fontWeight: 700, color: ev.autorNome || ev.autorId ? 'text.primary' : 'text.secondary' }}>{nomeAutor(ev)}</Box>{' '}
                                                {ev.frase}
                                            </Typography>
                                            {ev.texto && <Typography variant="body2" sx={{ mt: 0.25, fontSize: '0.8125rem', color: 'text.secondary' }}>“{ev.texto}”</Typography>}
                                            <Box sx={{ display: 'flex', columnGap: 1.25, rowGap: 0.25, mt: 0.25, flexWrap: 'wrap', alignItems: 'center' }}>
                                                <Typography variant="caption" color="text.secondary">{ACOES[ev.acao]?.label || ev.acao}</Typography>
                                                <StatusRotulo mov={ev.mov} sx={{ fontSize: '0.75rem', color: 'text.secondary' }} />
                                                {ev.porMilitar && <Typography variant="caption" color="text.secondary">feito pelo militar no app</Typography>}
                                            </Box>
                                        </Box>
                                        <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'none', md: 'block' }, pt: 0.25, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{fmtDataHora(ev.data)}</Typography>
                                    </ButtonBase>
                                );
                            })}
                        </Box>
                    ))}
                    {(eventos.length > mostrar || temMais) && (
                        <Box sx={{ p: 1.5, display: 'flex', justifyContent: 'center', gap: 1, flexWrap: 'wrap' }}>
                            {eventos.length > mostrar && (
                                <Button variant="outlined" startIcon={<ExpandMore />} onClick={() => setMostrar((n) => n + MOSTRAR)} sx={{ textTransform: 'none', fontWeight: 700 }}>
                                    Mostrar mais ({eventos.length - mostrar} restantes)
                                </Button>
                            )}
                            {eventos.length <= mostrar && temMais && !autorSel && (
                                <Button variant="outlined" startIcon={<ExpandMore />} onClick={carregarMais} disabled={carregando} sx={{ textTransform: 'none', fontWeight: 700 }}>
                                    Carregar registros mais antigos
                                </Button>
                            )}
                        </Box>
                    )}
                </Paper>
            )}

            <MovDetalhesDrawer open={Boolean(detalhe)} mov={detalhe} onClose={() => setDetalhe(null)} />
        </Box>
    );
}
