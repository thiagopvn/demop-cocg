import { useState } from 'react';
import { Box, Divider, InputAdornment, MenuItem, Popover, TextField } from '@mui/material';
import { ArrowDropDown } from '@mui/icons-material';
import EscolherLocal from './EscolherLocal';

const RAPIDOS = [
    { valor: '', label: 'Todos' },
    { valor: 'sem_local', label: 'Sem local definido' },
    { valor: 'com_local', label: 'Com local definido' },
];

/**
 * Filtro "Local no DEMOP" da tela de Material: em vez de uma lista com mais de cem linhas, as três
 * opções gerais e o mesmo seletor em dois toques (tipo e número) usado para guardar material.
 * O valor continua no formato de sempre: '' | 'sem_local' | 'com_local' | 'tipo:<key>' | 'local:<id>'.
 */
export default function FiltroLocal({ valor = '', onChange, locais = [], tipos = [], sx }) {
    const [ancora, setAncora] = useState(null);
    const local = valor.startsWith('local:') ? locais.find((l) => l.id === valor.slice(6)) || null : null;
    const tipoKey = valor.startsWith('tipo:') ? valor.slice(5) : null;
    const tipo = tipoKey ? tipos.find((t) => t.key === tipoKey) : null;

    const texto = local
        ? local.nome
        : tipoKey
            ? `Qualquer local em ${tipo?.plural || tipo?.label || tipoKey}`
            : RAPIDOS.find((r) => r.valor === valor && r.valor)?.label || '';

    const escolher = (v) => { onChange(v); setAncora(null); };

    return (
        <>
            <TextField
                size="small"
                label="Local no DEMOP"
                value={texto}
                onClick={(e) => setAncora(e.currentTarget)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); setAncora(e.currentTarget); } }}
                slotProps={{
                    input: { readOnly: true, endAdornment: <InputAdornment position="end"><ArrowDropDown sx={{ color: 'action.active' }} /></InputAdornment>, sx: { cursor: 'pointer', borderRadius: 2, fontSize: '0.85rem' } },
                    htmlInput: { 'aria-haspopup': 'dialog', 'aria-expanded': Boolean(ancora), sx: { cursor: 'pointer', textOverflow: 'ellipsis' } },
                    inputLabel: { shrink: Boolean(texto) },
                }}
                sx={sx}
            />
            <Popover
                open={Boolean(ancora)}
                anchorEl={ancora}
                onClose={() => setAncora(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                slotProps={{ paper: { sx: { width: 360, maxWidth: 'calc(100vw - 32px)', mt: 0.5 }, role: 'dialog', 'aria-label': 'Filtrar por local no DEMOP' } }}
            >
                <Box sx={{ py: 0.5 }}>
                    {RAPIDOS.map((r) => (
                        <MenuItem key={r.valor || 'todos'} selected={valor === r.valor} onClick={() => escolher(r.valor)} sx={{ fontSize: '0.875rem', minHeight: 40 }}>
                            {r.label}
                        </MenuItem>
                    ))}
                </Box>
                {locais.length > 0 && (
                    <>
                        <Divider />
                        <Box sx={{ p: 1.5, maxHeight: 320, overflowY: 'auto' }}>
                            <EscolherLocal
                                locais={locais}
                                tipos={tipos}
                                valor={local}
                                onChange={(l) => escolher(l ? `local:${l.id}` : '')}
                                aoEscolherTipo={(k) => escolher(`tipo:${k}`)}
                                tipoMarcado={tipoKey}
                                rotulo="Local"
                            />
                        </Box>
                    </>
                )}
            </Popover>
        </>
    );
}
