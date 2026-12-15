import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Box, Grid, Paper, Typography, Button, IconButton, Tooltip, Badge, TextField, MenuItem, Skeleton,
    ToggleButtonGroup, ToggleButton, Dialog, DialogTitle, DialogContent, DialogActions, Alert, useTheme,
} from '@mui/material';
import {
    AttachFile, CheckCircleOutline, DeleteForever, ViewModuleOutlined, ViewListOutlined, FileDownloadOutlined,
} from '@mui/icons-material';
import { collection, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import { logAudit } from '../../firebase/auditLog';
import { aposRetornoDeReparo } from '../../services/inoperanciaService';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useDebounce } from '../../hooks/useDebounce';
import { useAgora } from '../../hooks/useCautelasAbertas';
import { diasDesde, fmtData, paraData } from '../../utils/cautelaPrazo';
import { normalizar } from '../../components/dashboard/painelUtils';
import { CampoBusca, FiltroPilulas, EstadoVazio, clamp } from '../../components/pesquisa/PesquisaUi';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import ExcluirMovDialog from '../../components/pesquisa/ExcluirMovDialog';
import MaterialLocalHint from '../../components/locais/MaterialLocalHint';
import AnexosDialog from '../../dialogs/AnexosDialog';
import { SeiCopiavel, SituacaoReparo } from '../../components/reparos/ReparoPecas';
import {
    REPARO_ABERTO, REPARO_ANTIGO, REPARO_RETORNOU, anexosAcumulados, localDoReparo, ordemDoReparo, periodoReparo,
    reparosPorMaterial, rotuloSei, seiDoReparo, situacaoReparo, textoDoReparo,
} from '../../utils/reparos';

const ABAS = ['emReparo', 'retornaram', 'registrosAntigos', 'todos'];
const SITUACAO_DA_ABA = { emReparo: REPARO_ABERTO, retornaram: REPARO_RETORNOU, registrosAntigos: REPARO_ANTIGO };
const LIMITE_ANTIGO = 30;
const POR_PAGINA_CARTOES = 24;

/** Cor do texto pelo tempo em reparo: neutro até 15 dias, âmbar até 30, depois vermelho. */
const corIdade = (theme, dias, retornou) => {
    const tom = theme.palette.mode === 'dark' ? 'light' : 'dark';
    if (retornou) return theme.palette.success[tom];
    if (dias > LIMITE_ANTIGO) return theme.palette.error[tom];
    if (dias > 15) return theme.palette.warning[tom];
    return theme.palette.text.secondary;
};

const textoBusca = (m) => normalizar(textoDoReparo(m));

/** "Enviado em … · há 12 dias" / "… · voltou em … · 20 dias fora" / registro antigo. */
function TempoReparo({ m, agora }) {
    const theme = useTheme();
    const p = periodoReparo(m, agora);
    const enviado = `Enviado em ${fmtData(m.date)}`;
    if (p.situacao === REPARO_ANTIGO) return <>{enviado} · registro antigo, sem retorno lançado</>;
    if (p.situacao === REPARO_RETORNOU) {
        if (!p.volta) return <>{enviado} · voltou (data não registrada)</>;
        return <>{enviado} · voltou em {fmtData(p.volta)} · <Box component="span" sx={{ fontWeight: 700, color: corIdade(theme, p.dias, true) }}>{p.dias === 0 ? 'no mesmo dia' : `${p.dias} ${p.dias === 1 ? 'dia' : 'dias'} fora`}</Box></>;
    }
    return <>{enviado} · <Box component="span" sx={{ fontWeight: 700, color: corIdade(theme, p.dias, false) }}>{p.dias === 0 ? 'hoje' : `há ${p.dias} ${p.dias === 1 ? 'dia' : 'dias'}`}</Box></>;
}

/** Botão "Anexos" com o total ACUMULADO do material (os deste reparo + os dos outros). */
function rotuloAcumulado(acumulado) {
    const deOutros = acumulado.total - acumulado.proprios.length;
    if (!deOutros) return 'Anexos e comprovantes deste reparo';
    return `${acumulado.proprios.length} deste reparo · ${deOutros} de outros reparos deste material`;
}

function CartaoReparo({ m, agora, doMaterial, onAbrir, onAnexos, onRetorno, onExcluir }) {
    const situacao = situacaoReparo(m);
    const retornou = situacao === REPARO_RETORNOU;
    const acumulado = anexosAcumulados(doMaterial, m.id);
    const deOutros = acumulado.total - acumulado.proprios.length;
    const responsavel = m.sender_name || m.user_name;
    const sei = seiDoReparo(m);
    const local = localDoReparo(m);

    return (
        <Paper
            elevation={0}
            onClick={() => onAbrir(m)}
            sx={{
                height: '100%', borderRadius: 1, border: '1px solid', borderColor: 'divider', overflow: 'hidden', cursor: 'pointer',
                display: 'flex', flexDirection: 'column', transition: 'border-color 0.15s ease',
                '&:hover': { borderColor: 'text.secondary' },
            }}
        >
            <Box sx={{ p: 1.75, display: 'flex', flexDirection: 'column', gap: 0.75, flex: 1 }}>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.3, flex: 1, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                    <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{m.quantity || 0} un.</Typography>
                </Box>

                <Typography variant="body2">{local || 'Local não informado'}</Typography>
                {sei && <Typography variant="body2" color="text.secondary" component="div"><SeiCopiavel sei={sei} /></Typography>}

                {m.motivoReparo && m.motivoReparo !== local && (
                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8125rem', ...clamp(2) }} title={m.motivoReparo}>
                        {m.motivoReparo}
                    </Typography>
                )}

                <Box sx={{ mt: 'auto', pt: 0.5 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}>
                        <TempoReparo m={m} agora={agora} />
                    </Typography>
                    {(responsavel || (retornou && m.devolvido_por_nome)) && (
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                            {responsavel ? `Enviado por ${responsavel}` : ''}{retornou && m.devolvido_por_nome ? `${responsavel ? ' · ' : ''}recebido por ${m.devolvido_por_nome}` : ''}
                        </Typography>
                    )}
                    {doMaterial.length > 1 && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            Reparo {ordemDoReparo(doMaterial, m.id)} de {doMaterial.length} deste material
                            {deOutros > 0 ? ` · ${deOutros} ${deOutros === 1 ? 'documento' : 'documentos'} de outros reparos` : ''}
                        </Typography>
                    )}
                </Box>
            </Box>
            <Box onClick={(e) => e.stopPropagation()} sx={{ px: 1, py: 0.75, borderTop: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Tooltip describeChild title={rotuloAcumulado(acumulado)}>
                    <Button size="small" onClick={() => onAnexos(m)} startIcon={<AttachFile fontSize="small" />} sx={{ textTransform: 'none', fontWeight: 600, color: acumulado.total ? 'text.primary' : 'text.secondary', minWidth: 0, px: 1, fontVariantNumeric: 'tabular-nums' }}>
                        {acumulado.total ? `Anexos (${acumulado.total})` : 'Anexos'}
                    </Button>
                </Tooltip>
                <Box sx={{ flex: 1 }} />
                {onExcluir && situacao !== REPARO_ANTIGO && (
                    <Tooltip title="Excluir movimentação">
                        <IconButton size="small" onClick={() => onExcluir(m)} sx={{ color: 'error.main' }} aria-label="Excluir"><DeleteForever fontSize="small" /></IconButton>
                    </Tooltip>
                )}
                {situacao !== REPARO_ABERTO ? (
                    <SituacaoReparo mov={m} sx={{ pr: 1 }} />
                ) : (
                    <Button size="small" variant="outlined" color="success" onClick={() => onRetorno(m)} sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap', minWidth: 0, px: 1.5 }}>
                        Registrar retorno
                    </Button>
                )}
            </Box>
        </Paper>
    );
}

export default function Reparos() {
    const theme = useTheme();
    const [params, setParams] = useSearchParams();
    const currentUser = useCurrentUser();
    const agora = useAgora();

    const abaParam = params.get('aba');
    const aba = ABAS.includes(abaParam) ? abaParam : 'emReparo';
    const soAntigos = params.get('f') === 'antigos';

    const [movs, setMovs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busca, setBusca] = useState('');
    const buscaDeb = useDebounce(busca, 250);
    const [categoria, setCategoria] = useState('');
    const [visao, setVisao] = useState(() => localStorage.getItem('reparos_visao') || 'cartoes');
    const [limiteCartoes, setLimiteCartoes] = useState(POR_PAGINA_CARTOES);

    const [detalhe, setDetalhe] = useState(null);
    const [anexosMov, setAnexosMov] = useState(null);
    const [retornoMov, setRetornoMov] = useState(null);
    const [salvandoRetorno, setSalvandoRetorno] = useState(false);
    const [erroRetorno, setErroRetorno] = useState('');
    const [excluindo, setExcluindo] = useState(null);

    const role = currentUser.role;
    const isAdminGeral = role === 'admingeral';
    const nomeUsuario = currentUser.fullName || currentUser.username || '';

    useEffect(() => {
        const q = query(collection(db, 'movimentacoes'), where('type', '==', 'reparo'), orderBy('date', 'desc'));
        return onSnapshot(q, (snap) => {
            // Todos os reparos, inclusive os de 2025 gravados com outra situação ("em Reparo"): ver src/utils/reparos.js
            setMovs(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })));
            setLoading(false);
        }, (e) => { console.error('Reparos:', e); setLoading(false); });
    }, []);

    useEffect(() => { setLimiteCartoes(POR_PAGINA_CARTOES); }, [aba, buscaDeb, categoria, soAntigos]);
    useEffect(() => { localStorage.setItem('reparos_visao', visao); }, [visao]);
    // Detalhe acompanha o tempo real (anexos, retorno)
    useEffect(() => {
        if (!detalhe) return;
        const atual = movs.find((m) => m.id === detalhe.id);
        if (atual && atual !== detalhe) setDetalhe(atual);
    }, [movs, detalhe]);

    const mudar = (novaAba, filtro) => {
        const p = new URLSearchParams(params);
        if (novaAba && novaAba !== 'emReparo') p.set('aba', novaAba); else p.delete('aba');
        if (filtro) p.set('f', filtro); else p.delete('f');
        setParams(p, { replace: true });
    };

    const resumo = useMemo(() => {
        const em = movs.filter((m) => situacaoReparo(m) === REPARO_ABERTO);
        return {
            emReparo: em.length,
            unidades: em.reduce((s, m) => s + (Number(m.quantity) || 0), 0),
            antigos: em.filter((m) => diasDesde(m.date, agora) > LIMITE_ANTIGO).length,
            retornaram: movs.filter((m) => situacaoReparo(m) === REPARO_RETORNOU).length,
            registrosAntigos: movs.filter((m) => situacaoReparo(m) === REPARO_ANTIGO).length,
        };
    }, [movs, agora]);

    // Reparos de cada material: é daí que sai o acumulado de documentos de cada cartão
    const porMaterial = useMemo(() => reparosPorMaterial(movs), [movs]);
    const doMaterial = (m) => porMaterial.get(m.material) || [m];

    const categorias = useMemo(() => [...new Set(movs.map((m) => m.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [movs]);

    const linhas = useMemo(() => {
        let base = movs;
        if (SITUACAO_DA_ABA[aba]) base = base.filter((m) => situacaoReparo(m) === SITUACAO_DA_ABA[aba]);
        if (aba === 'emReparo' && soAntigos) base = base.filter((m) => diasDesde(m.date, agora) > LIMITE_ANTIGO);
        if (categoria) base = base.filter((m) => m.categoria === categoria);
        if (buscaDeb.trim()) {
            const palavras = normalizar(buscaDeb).split(/\s+/).filter(Boolean);
            base = base.filter((m) => { const t = textoBusca(m); return palavras.every((p) => t.includes(p)); });
        }
        if (aba === 'retornaram') return [...base].sort((a, b) => (paraData(b.returned_date)?.getTime() || 0) - (paraData(a.returned_date)?.getTime() || 0));
        return base;
    }, [movs, aba, soAntigos, categoria, buscaDeb, agora]);

    const confirmarRetorno = async () => {
        const mov = retornoMov;
        if (!mov) return;
        setSalvandoRetorno(true);
        setErroRetorno('');
        try {
            await updateDoc(doc(db, 'movimentacoes', mov.id), {
                status: 'devolvidaDeReparo',
                returned_date: serverTimestamp(),
                devolvido_por: currentUser.userId || null,
                devolvido_por_nome: nomeUsuario || null,
            });
            // Volta ao estoque disponível, deixa de ser inoperante e sai da prateleira de inoperantes
            await aposRetornoDeReparo({ movimentacao: mov, userId: currentUser.userId, userName: nomeUsuario, estoqueJaRestaurado: false });
            logAudit({
                action: 'reparo_devolucao',
                userId: currentUser.userId,
                userName: nomeUsuario,
                targetCollection: 'movimentacoes',
                targetId: mov.material,
                targetName: mov.material_description,
                details: {
                    material: mov.material_description,
                    materialId: mov.material,
                    movimentacaoId: mov.id,
                    quantidade: mov.quantity,
                    local_reparo: mov.repairLocation || undefined,
                    sei: mov.seiNumber || undefined,
                    recebido_por: nomeUsuario,
                },
            });
            setRetornoMov(null);
        } catch (e) {
            console.error('Retorno de reparo:', e);
            setErroRetorno(e?.code === 'permission-denied' ? 'Sem permissão. Saia e entre de novo no app.' : (e?.message || 'Não foi possível registrar o retorno.'));
        } finally {
            setSalvandoRetorno(false);
        }
    };

    const colunas = [
        {
            key: 'material', label: 'Material', minWidth: 200, ordenar: (m) => m.material_description || '',
            render: (m) => (
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 600, ...clamp(2) }}>{m.material_description}</Typography>
                    <Typography variant="caption" color="text.secondary">{m.quantity} un.{m.sender_name ? ` · por ${m.sender_name}` : ''}</Typography>
                </Box>
            ),
        },
        { key: 'local', label: 'Local', minWidth: 120, ordenar: (m) => localDoReparo(m), render: (m) => <Typography variant="body2">{localDoReparo(m) || 'Não informado'}</Typography> },
        { key: 'sei', label: 'SEI', minWidth: 120, render: (m) => <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{rotuloSei(seiDoReparo(m)) || '—'}</Typography> },
        { key: 'motivo', label: 'Motivo', minWidth: 180, render: (m) => <Typography variant="body2" sx={{ ...clamp(2), fontSize: '0.8125rem' }} title={m.motivoReparo}>{m.motivoReparo || '—'}</Typography> },
        {
            key: 'tempo', label: 'Enviado em', minWidth: 130, ordenar: (m) => paraData(m.date)?.getTime() || 0,
            render: (m) => {
                const p = periodoReparo(m, agora);
                const texto = p.situacao === REPARO_ANTIGO ? 'sem retorno lançado'
                    : p.situacao === REPARO_RETORNOU ? (p.volta ? `voltou em ${fmtData(p.volta)}` : 'voltou (sem data)')
                        : p.dias === 0 ? 'hoje' : `há ${p.dias} ${p.dias === 1 ? 'dia' : 'dias'}`;
                return (
                    <Box>
                        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(m.date)}</Typography>
                        <Typography variant="caption" sx={{ fontWeight: 700, color: p.situacao === REPARO_ANTIGO ? 'text.secondary' : corIdade(theme, p.dias ?? 0, p.situacao === REPARO_RETORNOU) }}>{texto}</Typography>
                    </Box>
                );
            },
        },
        { key: 'status', label: 'Situação', minWidth: 130, render: (m) => <SituacaoReparo mov={m} /> },
        {
            key: 'acoes', label: '', align: 'right', width: 150,
            render: (m) => (
                <Box sx={{ display: 'flex', gap: 0.25, justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
                    <Tooltip describeChild title={rotuloAcumulado(anexosAcumulados(doMaterial(m), m.id))}>
                        <IconButton size="small" aria-label="Anexos e comprovantes" onClick={() => setAnexosMov(m)}><Badge badgeContent={anexosAcumulados(doMaterial(m), m.id).total} color="primary" max={99}><AttachFile fontSize="small" /></Badge></IconButton>
                    </Tooltip>
                    {m.status === 'emReparo' && (
                        <Tooltip title="Registrar retorno"><IconButton size="small" color="success" aria-label="Registrar retorno" onClick={() => setRetornoMov(m)}><CheckCircleOutline fontSize="small" /></IconButton></Tooltip>
                    )}
                    {isAdminGeral && situacaoReparo(m) !== REPARO_ANTIGO && (
                        <Tooltip title="Excluir movimentação"><IconButton size="small" aria-label="Excluir movimentação" sx={{ color: 'error.main' }} onClick={() => setExcluindo(m)}><DeleteForever fontSize="small" /></IconButton></Tooltip>
                    )}
                </Box>
            ),
        },
    ];

    const filtroAtual = aba === 'emReparo' && soAntigos ? 'antigos' : aba;
    const opcoes = [
        { valor: 'emReparo', label: 'Em reparo', contagem: loading ? undefined : resumo.emReparo },
        { valor: 'antigos', label: `Há mais de ${LIMITE_ANTIGO} dias`, contagem: loading ? undefined : resumo.antigos, cor: 'error' },
        { valor: 'retornaram', label: 'Retornaram', contagem: loading ? undefined : resumo.retornaram },
        // Só aparece quando existe algum: são os reparos de 2025 que antes ficavam fora da tela
        ...(resumo.registrosAntigos > 0 || aba === 'registrosAntigos' ? [{ valor: 'registrosAntigos', label: 'Registros antigos', contagem: loading ? undefined : resumo.registrosAntigos }] : []),
        { valor: 'todos', label: 'Todos' },
    ];
    const vazio = aba === 'emReparo' && !busca && !categoria && !soAntigos
        ? { titulo: 'Nenhum material em reparo', descricao: 'Todos os materiais estão operacionais no momento.' }
        : { titulo: 'Nada encontrado', descricao: 'Tente outro filtro ou outra busca.' };

    return (
        <Box>
            <FiltroPilulas
                rotulo="Quais reparos mostrar"
                valor={filtroAtual}
                onChange={(v) => (v === 'antigos' ? mudar('emReparo', 'antigos') : mudar(v))}
                sx={{ mb: 1.5 }}
                opcoes={opcoes}
            />
            {aba === 'registrosAntigos' && (
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, maxWidth: 720 }}>
                    Reparos lançados em 2025, antes do controle atual, e que nunca tiveram o retorno registrado. Ficam como histórico:
                    não contam como "em reparo" agora e não mexem no estoque. Dá para abrir e anexar o PDF de cada um.
                </Typography>
            )}

            <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
                <Box sx={{ flex: '1 1 280px', minWidth: 0, maxWidth: 520 }}>
                    <CampoBusca value={busca} onChange={setBusca} placeholder="Filtrar por material, local, SEI ou motivo" />
                </Box>
                {categorias.length > 0 && (
                    <TextField select size="small" label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} sx={{ minWidth: 180 }}>
                        <MenuItem value="">Todas</MenuItem>
                        {categorias.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                    </TextField>
                )}
                <Typography variant="body2" color="text.secondary" aria-live="polite" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {loading ? 'Carregando...' : `${linhas.length} ${linhas.length === 1 ? 'registro' : 'registros'}${aba === 'emReparo' || aba === 'todos' ? ` · ${resumo.unidades} un. fora agora` : ''}`}
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 'auto' }}>
                    <ToggleButtonGroup size="small" exclusive value={visao} onChange={(_, v) => v && setVisao(v)} aria-label="Modo de exibição">
                        <ToggleButton value="cartoes" aria-label="Cartões"><Tooltip title="Cartões"><ViewModuleOutlined fontSize="small" /></Tooltip></ToggleButton>
                        <ToggleButton value="lista" aria-label="Lista"><Tooltip title="Lista"><ViewListOutlined fontSize="small" /></Tooltip></ToggleButton>
                    </ToggleButtonGroup>
                    <Button variant="outlined" startIcon={<FileDownloadOutlined />} disabled={linhas.length === 0} onClick={() => exportarMovimentacoes(linhas, { retornaram: 'reparos_retornados', registrosAntigos: 'reparos_registros_antigos', todos: 'reparos_todos' }[aba] || 'materiais_em_reparo')} sx={{ textTransform: 'none', fontWeight: 700 }}>
                        Excel
                    </Button>
                </Box>
            </Box>

            {visao === 'lista' ? (
                <ResultList rows={linhas} columns={colunas} loading={loading} onRowClick={setDetalhe} vazio={vazio} />
            ) : loading ? (
                <Grid container spacing={1.5}>
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Grid item xs={12} sm={6} lg={4} xl={3} key={i}><Skeleton variant="rounded" height={200} /></Grid>
                    ))}
                </Grid>
            ) : linhas.length === 0 ? (
                <Paper elevation={0} sx={{ borderRadius: 1, border: '1px solid', borderColor: 'divider' }}><EstadoVazio {...vazio} /></Paper>
            ) : (
                <>
                    <Grid container spacing={1.5}>
                        {linhas.slice(0, limiteCartoes).map((m) => (
                            <Grid item xs={12} sm={6} lg={4} xl={3} key={m.id}>
                                <CartaoReparo m={m} agora={agora} doMaterial={doMaterial(m)} onAbrir={setDetalhe} onAnexos={setAnexosMov} onRetorno={setRetornoMov} onExcluir={isAdminGeral ? setExcluindo : null} />
                            </Grid>
                        ))}
                    </Grid>
                    {linhas.length > limiteCartoes && (
                        <Box sx={{ textAlign: 'center', mt: 2 }}>
                            <Button variant="outlined" onClick={() => setLimiteCartoes((l) => l + POR_PAGINA_CARTOES)} sx={{ textTransform: 'none', fontWeight: 700 }}>
                                Mostrar mais ({linhas.length - limiteCartoes} restantes)
                            </Button>
                        </Box>
                    )}
                </>
            )}

            <MovDetalhesDrawer
                open={Boolean(detalhe)}
                mov={detalhe}
                agora={agora}
                onClose={() => setDetalhe(null)}
                podeEditarObs={role === 'admin' || role === 'admingeral'}
                acoes={detalhe ? (
                    <>
                        <Button size="small" startIcon={<AttachFile />} onClick={() => setAnexosMov(detalhe)} sx={{ textTransform: 'none', fontWeight: 700 }}>Anexos ({anexosAcumulados(doMaterial(detalhe), detalhe.id).total})</Button>
                        {detalhe.status === 'emReparo' && (
                            <Button size="small" variant="contained" color="success" disableElevation startIcon={<CheckCircleOutline />} onClick={() => setRetornoMov(detalhe)} sx={{ textTransform: 'none', fontWeight: 700 }}>Registrar retorno</Button>
                        )}
                    </>
                ) : null}
            />

            {/* Confirmação do retorno */}
            <Dialog open={Boolean(retornoMov)} onClose={salvandoRetorno ? undefined : () => setRetornoMov(null)} maxWidth="xs" fullWidth>
                <DialogTitle sx={{ fontWeight: 700 }}>Registrar retorno do reparo</DialogTitle>
                <DialogContent>
                    <Typography variant="body2">
                        Confirmar que <strong>{retornoMov?.quantity} un. de {retornoMov?.material_description}</strong> voltaram do reparo
                        {retornoMov?.repairLocation ? <> ({retornoMov.repairLocation})</> : null}?
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                        O material volta ao estoque disponível e deixa de contar como inoperante.
                    </Typography>
                    {retornoMov?.material && <MaterialLocalHint materialId={retornoMov.material} titulo="Guardar em" />}
                    {erroRetorno && <Alert severity="error" sx={{ mt: 1.5 }}>{erroRetorno}</Alert>}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setRetornoMov(null)} disabled={salvandoRetorno} sx={{ textTransform: 'none', fontWeight: 700 }}>Cancelar</Button>
                    <Button onClick={confirmarRetorno} disabled={salvandoRetorno} variant="contained" color="success" disableElevation sx={{ textTransform: 'none', fontWeight: 700 }}>
                        {salvandoRetorno ? 'Registrando...' : 'Confirmar retorno'}
                    </Button>
                </DialogActions>
            </Dialog>

            <AnexosDialog open={Boolean(anexosMov)} onClose={() => setAnexosMov(null)} movimentacao={anexosMov} userRole={role} username={currentUser.username} />

            <ExcluirMovDialog mov={excluindo} onClose={() => setExcluindo(null)} onExcluida={(m) => { if (detalhe?.id === m.id) setDetalhe(null); }} />
        </Box>
    );
}
