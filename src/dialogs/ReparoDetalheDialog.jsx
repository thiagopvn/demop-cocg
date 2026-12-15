import { useEffect, useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, Divider, IconButton, Skeleton, Typography, useMediaQuery, useTheme } from '@mui/material';
import { AttachFile, Close } from '@mui/icons-material';
import useCurrentUser from '../hooks/useCurrentUser';
import useReparosDoMaterial from '../hooks/useReparosDoMaterial';
import { useAgora } from '../hooks/useCautelasAbertas';
import { fmtDataHora } from '../utils/cautelaPrazo';
import { REPARO_RETORNOU, localDoReparo, ordemDoReparo, periodoReparo, seiDoReparo } from '../utils/reparos';
import ReparosDoMaterial, { ListaAnexos, SeiCopiavel, SituacaoReparo } from '../components/reparos/ReparoPecas';
import AnexosDialog from './AnexosDialog';

function Linha({ label, children }) {
    if (children === null || children === undefined || children === '') return null;
    return (
        <Box sx={{ display: 'flex', gap: 1.5, py: 0.5, alignItems: 'flex-start' }}>
            <Typography variant="body2" color="text.secondary" sx={{ width: 104, flexShrink: 0 }}>{label}</Typography>
            <Box sx={{ flex: 1, minWidth: 0, fontSize: '0.875rem', wordBreak: 'break-word' }}>{children}</Box>
        </Box>
    );
}

const Titulo = ({ children }) => (
    <Typography variant="subtitle2" component="h3" sx={{ fontWeight: 700, mb: 1 }}>{children}</Typography>
);

/**
 * Um reparo aberto por inteiro: primeiro o que se procura (nº SEI e os PDFs/fotos DELE), depois os
 * dados do envio e do retorno e, embaixo, os outros reparos do mesmo material com os documentos
 * de cada um. Lê os reparos do material em tempo real: um anexo novo aparece na hora.
 *
 * @param mov registro de reparo clicado (precisa de `id` e `material`)
 */
export default function ReparoDetalheDialog({ open, onClose, mov }) {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const { role, username } = useCurrentUser();
    const [idAtual, setIdAtual] = useState(mov?.id || null);
    const [anexandoMov, setAnexandoMov] = useState(null); // registro fixado ao abrir os anexos (a janela não reinicia a cada atualização)
    const { reparos, carregando } = useReparosDoMaterial(open ? mov?.material : null);
    const agora = useAgora();

    useEffect(() => { if (open) setIdAtual(mov?.id || null); }, [open, mov?.id]);

    if (!mov) return null;
    const atual = reparos.find((m) => m.id === idAtual) || (mov.id === idAtual ? mov : null) || mov;
    const outros = reparos.filter((m) => m.id !== atual.id);
    const periodo = periodoReparo(atual, agora);
    const sei = seiDoReparo(atual);
    const local = localDoReparo(atual);
    const anexos = Array.isArray(atual.anexos) ? atual.anexos : [];
    const ordem = ordemDoReparo(reparos, atual.id);
    const podeAnexar = role === 'admin' || role === 'admingeral';

    return (
        <>
            <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth fullScreen={isMobile} aria-labelledby="reparo-detalhe-titulo">
                <Box sx={{ px: 2.5, pt: 2, pb: 1.5, display: 'flex', gap: 1, alignItems: 'flex-start', borderBottom: '1px solid', borderColor: 'divider' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.4, display: 'block' }}>
                            {reparos.length > 1 && ordem ? `Reparo ${ordem} de ${reparos.length} deste material` : 'Reparo'}
                        </Typography>
                        <Typography id="reparo-detalhe-titulo" variant="h6" component="h2" sx={{ fontWeight: 700, lineHeight: 1.25, wordBreak: 'break-word' }}>
                            {atual.material_description || 'Material'}
                        </Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
                            <SituacaoReparo mov={atual} />
                            <Typography variant="body2" color="text.secondary">{periodo.frase}</Typography>
                        </Box>
                    </Box>
                    <IconButton onClick={onClose} aria-label="Fechar" sx={{ mr: -1, mt: -0.5 }}><Close /></IconButton>
                </Box>

                <DialogContent sx={{ px: 2.5, py: 2 }}>
                    <Box component="section">
                        <Titulo>Nº SEI e documentos deste reparo</Titulo>
                        {sei
                            ? <Typography variant="body1" component="div" sx={{ fontWeight: 600, mb: 1 }}><SeiCopiavel sei={sei} /></Typography>
                            : <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Sem nº SEI neste reparo.</Typography>}
                        <ListaAnexos anexos={anexos} vazio="Nenhum PDF ou foto anexado a este reparo." />
                        {podeAnexar && (
                            <Button size="small" startIcon={<AttachFile />} onClick={() => setAnexandoMov(atual)} sx={{ mt: 1, textTransform: 'none', fontWeight: 700 }}>
                                {anexos.length ? 'Anexar outro ou remover' : 'Anexar PDF ou foto'}
                            </Button>
                        )}
                    </Box>

                    <Divider sx={{ my: 2 }} />

                    <Box component="section">
                        <Titulo>Ida e volta</Titulo>
                        <Linha label="Foi em">{atual.date ? fmtDataHora(atual.date) : null}</Linha>
                        <Linha label="Enviado por">{atual.sender_name}</Linha>
                        <Linha label="Local">{local}</Linha>
                        <Linha label="Quantidade">{atual.quantity != null ? `${atual.quantity} un.` : null}</Linha>
                        <Linha label="Motivo">{atual.motivoReparo && atual.motivoReparo !== local ? atual.motivoReparo : null}</Linha>
                        {periodo.situacao === REPARO_RETORNOU && (
                            <Linha label="Voltou em">{periodo.volta ? fmtDataHora(periodo.volta) : 'Data não registrada'}</Linha>
                        )}
                        <Linha label="Recebido por">{atual.devolvido_por_nome}</Linha>
                        <Linha label="Observação">{atual.observacoes && atual.observacoes !== atual.motivoReparo ? atual.observacoes : null}</Linha>
                    </Box>

                    {(carregando || outros.length > 0) && (
                        <>
                            <Divider sx={{ my: 2 }} />
                            <Box component="section">
                                <Titulo>{carregando ? 'Outros reparos deste material' : `Outros reparos deste material (${outros.length})`}</Titulo>
                                {carregando
                                    ? <Skeleton variant="rounded" height={72} />
                                    : <ReparosDoMaterial reparos={outros} agora={agora} onAbrir={(m) => setIdAtual(m.id)} />}
                            </Box>
                        </>
                    )}
                </DialogContent>

                <DialogActions sx={{ px: 2.5, py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
                    <Button onClick={onClose} variant="outlined" sx={{ textTransform: 'none', fontWeight: 700 }}>Fechar</Button>
                </DialogActions>
            </Dialog>

            <AnexosDialog open={Boolean(anexandoMov)} onClose={() => setAnexandoMov(null)} movimentacao={anexandoMov} userRole={role} username={username} />
        </>
    );
}
