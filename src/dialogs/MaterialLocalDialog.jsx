import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Dialog, DialogTitle, DialogContent, DialogActions, Box, Typography, Button, IconButton, TextField, Alert,
    Collapse, Tooltip, CircularProgress, useTheme, useMediaQuery,
} from '@mui/material';
import { Add, Remove, Close, DeleteOutline } from '@mui/icons-material';
import { useLocaisArmazenamento, useAlocacoesDoMaterial } from '../hooks/useLocais';
import {
    resumirLocalizacao, alocacaoComoLocal, ordenarLocais, definirQuantidadeNoLocal, guardarNoLocal, planejarGuarda,
    resolverOrigem, ORIGEM_NOVAS, moverEntreLocais, ajustarExcedente, sincronizarInoperantesNoLocal, preposicaoLocal,
} from '../services/localizacaoService';
import EscolherLocal from '../components/locais/EscolherLocal';
import OrigemUnidades from '../components/locais/OrigemUnidades';
import QuantidadeField from '../components/QuantidadeField';
import { Resumo } from '../components/pesquisa/PesquisaUi';
import { descreverInoperanciaPeloLocal } from '../services/inoperanciaService';
import useReparosDoMaterial from '../hooks/useReparosDoMaterial';
import { situacaoReparo, localDoReparo, REPARO_ABERTO } from '../utils/reparos';

const unidades = (n) => `${n} ${n === 1 ? 'unidade' : 'unidades'}`;
const juntar = (...partes) => partes.filter(Boolean).join(' ');
const frase = (texto) => (texto ? `${texto.charAt(0).toUpperCase()}${texto.slice(1)}.` : null);

const Titulo = ({ children, sx }) => (
    <Typography variant="subtitle2" component="h3" sx={{ fontWeight: 700, mb: 1, ...sx }}>{children}</Typography>
);

/**
 * Onde um material fica guardado no DEMOP.
 *
 * A tarefa principal vem primeiro: escolher o local (dois toques: tipo e número), a quantidade e
 * guardar. Se a quantidade passa do que está sem local, a janela pergunta de onde saem as
 * unidades — de outro local (o estoque não muda) ou se são unidades novas (o estoque sobe).
 * Ao guardar ou mover, a janela fecha e a tela mostra a confirmação (`onGuardado`).
 * Embaixo, "Onde está hoje" permite ajustar, mover e tirar.
 * Tudo em tempo real: a lista reflete a coleção material_locais assim que grava.
 *
 * @param onGuardado (mensagem) => void — chamada quando guarda/move com sucesso; a janela fecha em seguida.
 *                   Sem ela, a confirmação aparece dentro da própria janela.
 */
export default function MaterialLocalDialog({ open, onClose, material, loggedUserId, loggedUserName, onGuardado }) {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const tom = theme.palette.mode === 'dark' ? 'light' : 'dark';
    const { locais, tipos, localInoperantes, loading: loadingLocais } = useLocaisArmazenamento();
    const { alocacoes, loading: loadingAloc } = useAlocacoesDoMaterial(open ? material?.id : null);

    const [novoLocal, setNovoLocal] = useState(null);
    const [novaQtd, setNovaQtd] = useState(1);
    const [origem, setOrigem] = useState(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null);
    const [moverDe, setMoverDe] = useState(null);
    const [moverPara, setMoverPara] = useState(null);
    const [moverQtd, setMoverQtd] = useState(1);
    const [qtdEdicao, setQtdEdicao] = useState({});
    const formRef = useRef(null);

    const resumo = useMemo(() => resumirLocalizacao(material || {}, alocacoes), [material, alocacoes]);
    const ordenadas = useMemo(
        () => [...alocacoes].filter((a) => (Number(a.quantidade) || 0) > 0).sort((a, b) => ordenarLocais(alocacaoComoLocal(a), alocacaoComoLocal(b))),
        [alocacoes]
    );
    const quantidades = useMemo(() => new Map(alocacoes.map((a) => [a.local_id, Number(a.quantidade) || 0])), [alocacoes]);
    const qtdNoInop = localInoperantes ? quantidades.get(localInoperantes.id) || 0 : 0;
    const inopFaltando = localInoperantes ? Math.max(0, Math.min(resumo.inoperantes, resumo.unidadesDemop) - qtdNoInop) : 0;
    const totalAtual = resumo.unidadesDemop + resumo.emViatura;
    const prep = preposicaoLocal(localInoperantes);
    const artigo = prep === 'na' ? { de: 'da', para: 'para a' } : prep === 'no' ? { de: 'do', para: 'para o' } : { de: 'de', para: 'para' };
    // Inoperante fora da prateleira não é erro: pode estar no reparo (CSM, empresa). O reparo em aberto diz onde.
    const { reparos } = useReparosDoMaterial(open && inopFaltando > 0 ? material?.id : null);
    const ondeEmReparo = useMemo(
        () => [...new Set(reparos.filter((m) => situacaoReparo(m) === REPARO_ABERTO && !m.origem_inoperancia).map((m) => localDoReparo(m)).filter(Boolean))],
        [reparos]
    );

    // De onde saem as unidades a guardar: as sem local primeiro; o que faltar, de outro local ou novas
    const plano = useMemo(() => planejarGuarda(material || {}, alocacoes, novaQtd, novoLocal?.id), [material, alocacoes, novaQtd, novoLocal?.id]);
    const origemEfetiva = resolverOrigem(plano, origem);
    const somaAoEstoque = plano.falta > 0 && origemEfetiva === ORIGEM_NOVAS;

    useEffect(() => {
        if (!open) return;
        setNovoLocal(null);
        setOrigem(null);
        setMsg(null);
        setMoverDe(null);
        setMoverPara(null);
        setQtdEdicao({});
    }, [open, material?.id]);

    useEffect(() => {
        setNovaQtd(resumo.semLocal > 0 ? resumo.semLocal : 1);
    }, [resumo.semLocal]);

    const user = { userId: loggedUserId, userName: loggedUserName };
    const nome = material?.description || 'material';

    /** Ajustes dentro da janela (mais 1, tirar, corrigir): a janela continua aberta. */
    const executar = async (fn, sucesso) => {
        setBusy(true);
        setMsg(null);
        try {
            const r = await fn();
            if (sucesso) setMsg({ tipo: 'success', texto: typeof sucesso === 'function' ? sucesso(r) : sucesso });
            return true;
        } catch (e) {
            console.error(e);
            setMsg({ tipo: 'error', texto: e?.message || 'Não foi possível salvar. Confira a conexão e tente de novo.' });
            return false;
        } finally {
            setBusy(false);
        }
    };

    /** Guardar e mover: deu certo, a janela fecha e a tela mostra a confirmação. */
    const concluir = async (fn, sucesso) => {
        setBusy(true);
        setMsg(null);
        try {
            const r = await fn();
            const texto = sucesso(r);
            setBusy(false);
            if (onGuardado) {
                onGuardado(texto);
                onClose();
            } else {
                setMsg({ tipo: 'success', texto });
                setNovoLocal(null);
                setOrigem(null);
                setMoverDe(null);
                setMoverPara(null);
            }
        } catch (e) {
            console.error(e);
            setBusy(false);
            setMsg({ tipo: 'error', texto: e?.message || 'Não foi possível salvar. Confira a conexão e tente de novo.' });
        }
    };

    const handleGuardar = () => {
        if (!novoLocal) return;
        const qtd = Math.max(0, Math.floor(Number(novaQtd) || 0));
        if (qtd <= 0) return setMsg({ tipo: 'warning', texto: 'Informe uma quantidade maior que zero.' });
        if (plano.falta > 0 && !origemEfetiva) return setMsg({ tipo: 'warning', texto: 'Escolha de onde saem as unidades.' });
        const destino = novoLocal;
        const origemLocal = plano.falta > 0 && origemEfetiva !== ORIGEM_NOVAS ? plano.fontes.find((f) => f.local.id === origemEfetiva)?.local : undefined;
        concluir(
            () => guardarNoLocal({ material, local: destino, quantidade: qtd, origemLocal, permitirEntrada: somaAoEstoque, ...user }),
            (r) => juntar(
                `${unidades(qtd)} de ${nome} ${qtd === 1 ? 'guardada' : 'guardadas'} ${preposicaoLocal(destino)} ${destino.nome}.`,
                r?.movidas > 0 ? `${r.movidas === 1 ? 'Saiu 1' : `Saíram ${r.movidas}`} de ${r.origem}.` : null,
                r?.entrada > 0 ? `Total do material: ${r.totalAntes} → ${r.totalDepois}.` : null,
                frase(descreverInoperanciaPeloLocal(r?.inoperancia)),
            )
        );
    };

    const handleSetQtd = (aloc, valor) => {
        const nova = Math.max(0, Math.floor(Number(valor) || 0));
        const atual = Number(aloc.quantidade) || 0;
        if (nova === atual) return;
        const outras = resumo.alocadas - atual;
        if (outras + nova > resumo.unidadesDemop) {
            return setMsg({ tipo: 'warning', texto: `O máximo aqui é ${Math.max(0, resumo.unidadesDemop - outras)}: o DEMOP tem ${unidades(resumo.unidadesDemop)} deste material. Para pôr mais, use "Guardar em" acima: dá para tirar de outro local ou dizer que são unidades novas.` });
        }
        const local = alocacaoComoLocal(aloc);
        executar(
            () => definirQuantidadeNoLocal({ material, local, quantidade: nova, ...user }),
            (r) => juntar(nova === 0 ? `Tirado de ${local.nome}.` : `${local.nome}: ${unidades(nova)}.`, frase(descreverInoperanciaPeloLocal(r?.inoperancia)))
        );
    };

    /** "+" de uma linha: com unidade sem local, guarda direto; sem, leva para o formulário, que pergunta de onde sai. */
    const maisUm = (aloc, qtd) => {
        if (resumo.semLocal > 0) return handleSetQtd(aloc, qtd + 1);
        setNovoLocal(locais.find((l) => l.id === aloc.local_id) || alocacaoComoLocal(aloc));
        setNovaQtd(1);
        setOrigem(null);
        setMoverDe(null);
        setMsg(null);
        formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const handleMover = () => {
        if (!moverDe || !moverPara) return;
        const qtd = Math.max(0, Math.floor(Number(moverQtd) || 0));
        if (qtd <= 0) return;
        const deLocal = alocacaoComoLocal(moverDe);
        const para = moverPara;
        concluir(
            async () => {
                const r = await moverEntreLocais({ material, deLocal, paraLocal: para, quantidade: qtd, ...user });
                if (!r) throw new Error(`${deLocal.nome} não tem mais unidades deste material. Confira e tente de novo.`);
                return r;
            },
            (r) => juntar(`${unidades(r.movidas)} de ${nome} ${r.movidas === 1 ? 'movida' : 'movidas'} de ${deLocal.nome} para ${para.nome}.`, frase(descreverInoperanciaPeloLocal(r.inoperancia)))
        );
    };

    const handleAjustar = () => executar(
        () => ajustarExcedente({ material, alocacoes, ...user }),
        (r) => `${unidades(r.ajustadas)} ${r.ajustadas === 1 ? 'tirada' : 'tiradas'} dos locais para bater com o estoque do DEMOP.`
    );

    const handleLevarInoperantes = () => executar(
        () => sincronizarInoperantesNoLocal({ material, delta: inopFaltando, ...user }),
        (r) => (r ? `${unidades(r.movidas)} inoperante(s) levada(s) para ${localInoperantes.nome}.` : 'Nada a mover.')
    );

    const abrirMover = (aloc) => {
        setMoverDe((prev) => (prev?.id === aloc.id ? null : aloc));
        setMoverPara(null);
        setMoverQtd(Number(aloc.quantidade) || 1);
    };

    const loading = loadingLocais || loadingAloc;
    const semLocais = !loadingLocais && locais.length === 0;
    const podeGuardar = !busy && Boolean(novoLocal) && Number(novaQtd) > 0 && (plano.falta === 0 || Boolean(origemEfetiva));
    const rotuloGuardar = !novoLocal
        ? 'Escolha o local'
        : somaAoEstoque
            ? `Guardar e somar ${plano.falta} ao estoque`
            : `Guardar ${preposicaoLocal(novoLocal)} ${novoLocal.nome}`;
    const botaoIcone = { width: 40, height: 40 };

    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth fullScreen={isMobile} aria-labelledby="local-demop-titulo">
            <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, pb: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="h6" component="h2" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
                        Local no DEMOP
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', wordBreak: 'break-word' }}>
                        {material?.description}
                    </Typography>
                </Box>
                <IconButton onClick={onClose} disabled={busy} aria-label="Fechar" edge="end" sx={{ mt: -0.5 }}>
                    <Close />
                </IconButton>
            </DialogTitle>

            <DialogContent sx={{ px: { xs: 2, sm: 3 }, pt: '16px !important', pb: 2 }}>
                <Resumo
                    sx={{ mb: 2 }}
                    itens={[
                        { label: 'no DEMOP', valor: resumo.unidadesDemop },
                        { label: 'com local', valor: resumo.alocadas },
                        { label: 'sem local', valor: resumo.semLocal, cor: theme.palette.warning[tom] },
                        { label: 'em viatura', valor: resumo.emViatura },
                    ]}
                />

                {resumo.excedente > 0 && (
                    <Alert
                        severity="warning"
                        sx={{ mb: 2, alignItems: 'center' }}
                        action={<Button color="inherit" size="small" onClick={handleAjustar} disabled={busy} sx={{ textTransform: 'none', fontWeight: 700 }}>Ajustar</Button>}
                    >
                        Há {unidades(resumo.excedente)} a mais nos locais do que existe no DEMOP (o material saiu para viatura ou foi consumido).
                    </Alert>
                )}

                {inopFaltando > 0 && (
                    <Alert severity="info" variant="outlined" sx={{ mb: 2 }}>
                        {inopFaltando === 1 ? '1 unidade inoperante está' : `${inopFaltando} unidades inoperantes estão`} fora {artigo.de} {localInoperantes.nome}
                        {ondeEmReparo.length > 0 ? ` (em reparo: ${ondeEmReparo.join(', ')})` : ''}.
                        {' '}{inopFaltando === 1 ? 'Continua inoperante' : 'Continuam inoperantes'} até o retorno do reparo ser registrado.
                        <Button size="small" onClick={handleLevarInoperantes} disabled={busy} sx={{ display: 'block', mt: 0.5, ml: -0.75, minHeight: 36, textTransform: 'none', fontWeight: 700 }}>
                            Levar {artigo.para} {localInoperantes.nome}
                        </Button>
                    </Alert>
                )}

                {/* Guardar: a tarefa principal */}
                <Box ref={formRef} sx={{ scrollMarginTop: 8 }}>
                    <Titulo>Guardar em</Titulo>
                    {loadingLocais ? (
                        <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={24} /></Box>
                    ) : semLocais ? (
                        <Alert severity="info">
                            Nenhum local cadastrado ainda. Cadastre prateleiras, box, gavetas e armários na tela Locais.
                        </Alert>
                    ) : (
                        <>
                            <EscolherLocal
                                locais={locais}
                                tipos={tipos}
                                valor={novoLocal}
                                onChange={(l) => { setNovoLocal(l); setOrigem(null); setMsg(null); }}
                                quantidades={quantidades}
                                disabled={busy}
                            />
                            {novoLocal?.observacao && (
                                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                                    {novoLocal.nome}: {novoLocal.observacao}
                                </Typography>
                            )}

                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mt: 2, flexWrap: 'wrap' }}>
                                <QuantidadeField value={novaQtd} onChange={setNovaQtd} min={1} disabled={busy} label="Quantidade" aria-label="Quantidade a guardar" />
                                <Typography variant="body2" color="text.secondary">
                                    {resumo.semLocal > 0 ? `${unidades(resumo.semLocal)} sem local` : 'Nenhuma unidade sem local'}
                                    {resumo.emViatura > 0 && resumo.unidadesDemop === 0 ? '; as que existem estão em viatura' : ''}
                                </Typography>
                            </Box>

                            {novoLocal && (
                                <OrigemUnidades plano={plano} totalAtual={totalAtual} valor={origemEfetiva} onChange={setOrigem} disabled={busy} sx={{ mt: 1.5 }} />
                            )}

                            <Button
                                variant="contained"
                                disableElevation
                                fullWidth={isMobile}
                                onClick={handleGuardar}
                                disabled={!podeGuardar}
                                startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}
                                sx={{ mt: 2, textTransform: 'none', fontWeight: 700, minHeight: 44 }}
                            >
                                {rotuloGuardar}
                            </Button>
                        </>
                    )}
                </Box>

                <Collapse in={Boolean(msg)}>
                    {msg && (
                        <Alert severity={msg.tipo} sx={{ mt: 2 }} onClose={() => setMsg(null)} role={msg.tipo === 'error' ? 'alert' : 'status'}>
                            {msg.texto}
                        </Alert>
                    )}
                </Collapse>

                {/* Onde está hoje */}
                <Titulo sx={{ mt: 3, mb: 0.5 }}>Onde está hoje</Titulo>
                {loading ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={24} /></Box>
                ) : ordenadas.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">
                        {resumo.unidadesDemop > 0
                            ? 'Ainda não está em nenhum local.'
                            : 'Nenhuma unidade no DEMOP: as que existem estão em viatura. Chegaram unidades novas? Guarde acima e o estoque é atualizado.'}
                    </Typography>
                ) : (
                    <Box>
                        {ordenadas.map((aloc) => {
                            const local = alocacaoComoLocal(aloc);
                            const qtd = Number(aloc.quantidade) || 0;
                            const emEdicao = qtdEdicao[aloc.id];
                            const movendo = moverDe?.id === aloc.id;
                            return (
                                <Box key={aloc.id} sx={{ borderTop: '1px solid', borderColor: 'divider', py: 1 }}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 1, rowGap: 0.25, flexWrap: 'wrap' }}>
                                        <Box sx={{ flex: { xs: '1 1 100%', sm: '1 1 130px' }, minWidth: 0 }}>
                                            <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>{local.nome}</Typography>
                                            {local.inoperantes && (
                                                <Typography variant="caption" sx={{ display: 'block', color: theme.palette.error[tom], fontWeight: 600 }}>local de inoperantes</Typography>
                                            )}
                                        </Box>
                                        <Box sx={{ display: 'flex', alignItems: 'center', ml: { xs: -1, sm: 0 }, mr: { xs: 'auto', sm: 0 } }}>
                                            <Tooltip title="Tirar 1 (fica sem local)">
                                                <span>
                                                    <IconButton aria-label={`Tirar 1 de ${local.nome}`} sx={botaoIcone} disabled={busy || qtd <= 0} onClick={() => handleSetQtd(aloc, qtd - 1)}>
                                                        <Remove fontSize="small" />
                                                    </IconButton>
                                                </span>
                                            </Tooltip>
                                            <TextField
                                                size="small"
                                                value={emEdicao ?? qtd}
                                                onChange={(e) => setQtdEdicao((prev) => ({ ...prev, [aloc.id]: e.target.value.replace(/[^\d]/g, '') }))}
                                                onFocus={(e) => e.target.select()}
                                                onBlur={() => {
                                                    if (emEdicao !== undefined) {
                                                        if (emEdicao !== '') handleSetQtd(aloc, emEdicao);
                                                        setQtdEdicao((prev) => { const n = { ...prev }; delete n[aloc.id]; return n; });
                                                    }
                                                }}
                                                onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
                                                slotProps={{ htmlInput: { inputMode: 'numeric', pattern: '[0-9]*', 'aria-label': `Unidades em ${local.nome}`, style: { textAlign: 'center', fontWeight: 700, padding: '8px 4px', width: 44, fontVariantNumeric: 'tabular-nums' } } }}
                                                disabled={busy}
                                            />
                                            <Tooltip title={resumo.semLocal > 0 ? 'Guardar mais 1 aqui' : 'Pôr mais 1 aqui (você escolhe de onde sai)'}>
                                                <span>
                                                    <IconButton aria-label={`Pôr mais 1 em ${local.nome}`} sx={botaoIcone} disabled={busy} onClick={() => maisUm(aloc, qtd)}>
                                                        <Add fontSize="small" />
                                                    </IconButton>
                                                </span>
                                            </Tooltip>
                                        </Box>
                                        <Button size="small" onClick={() => abrirMover(aloc)} disabled={busy || locais.length < 2} aria-expanded={movendo} sx={{ textTransform: 'none', fontWeight: 600, minWidth: 0, minHeight: 40 }}>
                                            Mover
                                        </Button>
                                        <Tooltip title="Tirar todas deste local">
                                            <span>
                                                <IconButton aria-label={`Tirar todas de ${local.nome}`} sx={botaoIcone} disabled={busy} onClick={() => handleSetQtd(aloc, 0)}>
                                                    <DeleteOutline fontSize="small" />
                                                </IconButton>
                                            </span>
                                        </Tooltip>
                                    </Box>
                                    <Collapse in={movendo} unmountOnExit>
                                        <Box sx={{ mt: 1, p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>
                                            <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>Mover de {local.nome} para</Typography>
                                            <EscolherLocal locais={locais} tipos={tipos} valor={moverPara} onChange={setMoverPara} quantidades={quantidades} excluirId={aloc.local_id} disabled={busy} rotulo="Destino" />
                                            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', mt: 1.5 }}>
                                                <QuantidadeField value={moverQtd} onChange={setMoverQtd} min={1} max={qtd} width={132} disabled={busy} label="Quantidade" helper={`de ${qtd}`} aria-label="Quantidade a mover" />
                                                <Button variant="contained" disableElevation onClick={handleMover} disabled={busy || !moverPara || !(Number(moverQtd) > 0)} sx={{ textTransform: 'none', fontWeight: 700, minHeight: 40 }}>
                                                    {moverPara ? `Mover para ${moverPara.nome}` : 'Escolha o destino'}
                                                </Button>
                                                <Button onClick={() => setMoverDe(null)} disabled={busy} sx={{ textTransform: 'none', minHeight: 40 }}>Cancelar</Button>
                                            </Box>
                                        </Box>
                                    </Collapse>
                                </Box>
                            );
                        })}
                    </Box>
                )}

                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
                    Cautela e devolução não mudam o local: ele indica onde o material fica guardado.
                    {resumo.inoperantes > 0 ? ' Mudar o local também não muda o estado: um inoperante só volta a operante quando o retorno do reparo é registrado.' : ''}
                </Typography>
            </DialogContent>

            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
                <Button onClick={onClose} disabled={busy} sx={{ textTransform: 'none', fontWeight: 600, minHeight: 40 }}>
                    Fechar
                </Button>
            </DialogActions>
        </Dialog>
    );
}
