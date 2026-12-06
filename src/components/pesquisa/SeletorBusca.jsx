import { useMemo, useState } from 'react';
import { Autocomplete, TextField, Box, Typography, InputAdornment, CircularProgress, Avatar, alpha, useTheme } from '@mui/material';
import { Search } from '@mui/icons-material';
import { normalizar } from '../dashboard/painelUtils';

const LIMITE = 60;

/**
 * Campo de escolha (material, militar ou viatura) com busca por várias palavras,
 * sem acento e sem diferenciar maiúsculas. Mostra no máximo 60 sugestões.
 */
export default function SeletorBusca({
    itens = [], valor, onChange, textoBusca, titulo, subtitulo, imagem, icon: Icon, cor, placeholder, loading = false, autoFocus = false,
}) {
    const theme = useTheme();
    const c = cor || theme.palette.primary.main;
    const [texto, setTexto] = useState('');

    const indice = useMemo(() => itens.map((i) => ({ item: i, t: normalizar(textoBusca(i)) })), [itens, textoBusca]);

    const opcoes = useMemo(() => {
        const palavras = normalizar(texto).split(/\s+/).filter(Boolean);
        if (palavras.length === 0) return [];
        const out = [];
        for (const { item, t } of indice) {
            if (palavras.every((p) => t.includes(p))) {
                out.push(item);
                if (out.length >= LIMITE) break;
            }
        }
        return out;
    }, [texto, indice]);

    return (
        <Autocomplete
            options={valor && !opcoes.some((o) => o.id === valor.id) ? [valor, ...opcoes] : opcoes}
            value={valor || null}
            onChange={(_, v) => onChange(v)}
            inputValue={texto}
            onInputChange={(_, v, motivo) => setTexto(motivo === 'reset' ? '' : v)}
            filterOptions={(x) => x}
            getOptionLabel={(o) => titulo(o) || ''}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            loading={loading}
            blurOnSelect
            clearOnBlur
            noOptionsText={texto.trim() ? 'Nada encontrado. Tente parte do nome.' : 'Digite para buscar'}
            renderOption={(props, o) => {
                const { key, ...rest } = props;
                const sub = subtitulo?.(o);
                const img = imagem?.(o);
                return (
                    <Box component="li" key={key} {...rest} sx={{ display: 'flex', gap: 1.25, alignItems: 'center', py: '8px !important' }}>
                        {img ? (
                            <Avatar src={img} variant="rounded" sx={{ width: 34, height: 34 }} />
                        ) : Icon ? (
                            <Box sx={{ width: 34, height: 34, borderRadius: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(c, 0.12), color: c, flexShrink: 0 }}>
                                <Icon sx={{ fontSize: 18 }} />
                            </Box>
                        ) : null}
                        <Box sx={{ minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>{titulo(o)}</Typography>
                            {sub && <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{sub}</Typography>}
                        </Box>
                    </Box>
                );
            }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    autoFocus={autoFocus}
                    placeholder={valor ? 'Buscar outro...' : placeholder}
                    sx={{ '& .MuiOutlinedInput-root': { borderRadius: 3, bgcolor: 'background.paper', py: '5px !important' } }}
                    InputProps={{
                        ...params.InputProps,
                        startAdornment: <InputAdornment position="start" sx={{ pl: 0.75 }}><Search sx={{ color: c }} /></InputAdornment>,
                        endAdornment: <>{loading ? <CircularProgress size={18} /> : null}{params.InputProps.endAdornment}</>,
                    }}
                />
            )}
        />
    );
}
