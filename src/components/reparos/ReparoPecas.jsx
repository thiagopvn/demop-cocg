import { useState } from 'react';
import { Box, ButtonBase, IconButton, Tooltip, Typography, useTheme } from '@mui/material';
import { ContentCopy, ImageOutlined, InsertDriveFileOutlined, OpenInNew, PictureAsPdfOutlined } from '@mui/icons-material';
import { fmtData } from '../../utils/cautelaPrazo';
import { formatFileSize } from '../../services/attachmentService';
import {
    REPARO_ABERTO, REPARO_RETORNOU, ROTULO_SITUACAO, localDoReparo, periodoReparo, rotuloSei, seiDoReparo, situacaoReparo,
} from '../../utils/reparos';

const ehPdf = (a) => a?.fileType === 'application/pdf' || /\.pdf$/i.test(a?.fileName || '');
const ehImagem = (a) => String(a?.fileType || '').startsWith('image/');

/** Um arquivo anexado: a linha inteira abre o PDF ou a foto em outra aba. */
export function ArquivoLink({ anexo }) {
    const Icone = ehPdf(anexo) ? PictureAsPdfOutlined : ehImagem(anexo) ? ImageOutlined : InsertDriveFileOutlined;
    const tipo = ehPdf(anexo) ? 'PDF' : ehImagem(anexo) ? 'Foto' : 'Arquivo';
    const detalhes = [tipo, anexo.fileSize ? formatFileSize(anexo.fileSize) : null, anexo.uploadedAt ? `anexado em ${fmtData(anexo.uploadedAt)}` : null].filter(Boolean).join(' · ');
    return (
        <ButtonBase
            component="a"
            href={anexo.downloadURL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir ${tipo.toLowerCase()} ${anexo.fileName}`}
            sx={{
                display: 'flex', alignItems: 'center', gap: 1.25, width: '100%', minHeight: 48, px: 1.25, py: 0.75, textAlign: 'left',
                border: '1px solid', borderColor: 'divider', borderRadius: 1, color: 'text.primary',
                transition: 'border-color 0.15s ease',
                '&:hover': { borderColor: 'text.secondary' },
                '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 1 },
            }}
        >
            <Icone sx={{ fontSize: 22, color: 'text.secondary', flexShrink: 0 }} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>{anexo.fileName || 'Arquivo'}</Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{detalhes}</Typography>
            </Box>
            <OpenInNew sx={{ fontSize: 16, color: 'text.secondary', flexShrink: 0 }} />
        </ButtonBase>
    );
}

/** Os arquivos de um reparo, um por linha. */
export function ListaAnexos({ anexos = [], vazio = null }) {
    if (!anexos.length) return vazio ? <Typography variant="body2" color="text.secondary">{vazio}</Typography> : null;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {anexos.map((a) => <ArquivoLink key={a.id || a.storagePath || a.downloadURL} anexo={a} />)}
        </Box>
    );
}

/** Nº SEI com o botão de copiar ao lado. */
export function SeiCopiavel({ sei, sx }) {
    const [copiado, setCopiado] = useState(false);
    if (!sei) return null;
    const copiar = (e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(sei).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500); }).catch(() => {});
    };
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, minWidth: 0, ...sx }}>
            <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums', wordBreak: 'break-all' }}>{rotuloSei(sei)}</Box>
            <Tooltip title={copiado ? 'Copiado!' : 'Copiar o nº SEI'}>
                <IconButton size="small" onClick={copiar} aria-label="Copiar o nº SEI" sx={{ '@media (pointer: coarse)': { width: 40, height: 40 } }}><ContentCopy sx={{ fontSize: 14 }} /></IconButton>
            </Tooltip>
        </Box>
    );
}

/** Situação do reparo: ponto + texto (a cor nunca é a única pista). */
export function SituacaoReparo({ mov, sx }) {
    const theme = useTheme();
    const situacao = situacaoReparo(mov);
    const cor = situacao === REPARO_ABERTO ? theme.palette.warning.main : situacao === REPARO_RETORNOU ? theme.palette.success.main : theme.palette.text.disabled;
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: '0.875rem', whiteSpace: 'nowrap', ...sx }}>
            <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: cor, flexShrink: 0 }} />
            {ROTULO_SITUACAO[situacao]}
        </Box>
    );
}

/** Uma ida ao reparo, com o que ela tem: período, local, SEI, motivo e os documentos DELA. */
function ReparoItem({ m, agora, atual, ultimo, onAbrir }) {
    const theme = useTheme();
    const periodo = periodoReparo(m, agora);
    const sei = seiDoReparo(m);
    const local = localDoReparo(m);
    const anexos = Array.isArray(m.anexos) ? m.anexos : [];
    const corPonto = periodo.situacao === REPARO_ABERTO ? theme.palette.warning.main : periodo.situacao === REPARO_RETORNOU ? theme.palette.success.main : theme.palette.text.disabled;
    const pessoas = [m.sender_name ? `enviado por ${m.sender_name}` : null, m.devolvido_por_nome ? `recebido por ${m.devolvido_por_nome}` : null].filter(Boolean).join(' · ');

    return (
        <Box component="li" sx={{ display: 'flex', gap: 1.5, listStyle: 'none' }}>
            {/* trilho da linha do tempo */}
            <Box aria-hidden sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', pt: 0.75, flexShrink: 0 }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: corPonto }} />
                {!ultimo && <Box sx={{ flex: 1, width: '1px', bgcolor: 'divider', mt: 0.5 }} />}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0, pb: ultimo ? 0 : 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
                    <Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {periodo.ida ? `Foi em ${fmtData(periodo.ida)}` : 'Data de envio não registrada'}
                    </Typography>
                    {atual && <Typography variant="caption" color="text.secondary">este registro</Typography>}
                    {onAbrir && !atual && (
                        <ButtonBase onClick={() => onAbrir(m)} sx={{ ml: 'auto', px: 1, minHeight: 28, borderRadius: 1, typography: 'caption', fontWeight: 700, color: 'primary.main', '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' }, '@media (pointer: coarse)': { minHeight: 40, px: 1.5 } }}>
                            Abrir
                        </ButtonBase>
                    )}
                </Box>
                <Typography variant="body2" color="text.secondary">{periodo.frase}</Typography>
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                    {[local || 'Local não informado', m.quantity != null ? `${m.quantity} un.` : null].filter(Boolean).join(' · ')}
                </Typography>
                {sei && <Typography variant="body2" component="div"><SeiCopiavel sei={sei} /></Typography>}
                {m.motivoReparo && m.motivoReparo !== local && (
                    <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-word' }}>{m.motivoReparo}</Typography>
                )}
                <Box sx={{ mt: 0.75 }}>
                    <ListaAnexos anexos={anexos} vazio="Sem PDF ou foto neste reparo." />
                </Box>
                {pessoas && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, '&::first-letter': { textTransform: 'uppercase' } }}>{pessoas}</Typography>}
            </Box>
        </Box>
    );
}

/**
 * Os reparos de um material em linha do tempo (mais novo em cima), cada um com os seus documentos.
 * `atualId` marca o registro que está aberto na tela; `onAbrir` torna os outros clicáveis.
 */
export default function ReparosDoMaterial({ reparos = [], atualId, agora, onAbrir }) {
    if (!reparos.length) return null;
    return (
        <Box component="ol" sx={{ m: 0, p: 0 }}>
            {reparos.map((m, i) => (
                <ReparoItem key={m.id} m={m} agora={agora} atual={m.id === atualId} ultimo={i === reparos.length - 1} onAbrir={onAbrir} />
            ))}
        </Box>
    );
}
