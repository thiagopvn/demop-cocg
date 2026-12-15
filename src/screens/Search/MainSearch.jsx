import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Box, CircularProgress, Tabs, Tab, Typography } from '@mui/material';
import MenuContext from '../../contexts/MenuContext';
import PrivateRoute from '../../contexts/PrivateRoute';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useMaterials } from '../../contexts/MaterialContext';
import BuscaUnificada from '../../components/pesquisa/BuscaUnificada';
import BuscaPorFoto from '../../components/BuscaPorFoto';
import { normalizar } from '../../components/dashboard/painelUtils';

const PesquisaMaterial = lazy(() => import('./PesquisaMaterial'));
const PesquisaMilitar = lazy(() => import('./PesquisaMilitar'));
const PesquisaViatura = lazy(() => import('./PesquisaViatura'));
const Cautelas = lazy(() => import('./Cautelas'));
const Reparos = lazy(() => import('./Reparos'));
const EntradasSaidas = lazy(() => import('./EntradasSaidas'));
const HistoricoMovimentacoes = lazy(() => import('./HistoricoMovimentacoes'));

/** Listas da pesquisa. Material, militar e viatura não são abas: chega-se a eles pelo campo de busca. */
const LISTAS = [
    { path: 'cautelas', label: 'Cautelas' },
    { path: 'reparo', label: 'Reparo' },
    { path: 'entradas-saidas', label: 'Entradas e saídas' },
    { path: 'historico', label: 'Histórico', roles: ['admingeral'] },
];

// Links antigos (/search?tab=N) continuam funcionando
const ABA_ANTIGA = { 0: 'material', 1: 'material', 2: 'militar', 3: 'viatura', 4: 'reparo', 5: 'cautelas' };
const COM_FOTO = ['admin', 'admingeral', 'BensPatrimoniais'];

const Carregando = (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}><CircularProgress /></Box>
);

/**
 * Pesquisa: um campo de busca (material, militar ou viatura) sempre no mesmo lugar
 * e as listas em abas. Abre direto nas cautelas.
 */
export default function MainSearch() {
    const [searchParams] = useSearchParams();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const { role, loading } = useCurrentUser();
    const { materials } = useMaterials();

    const naRaiz = pathname === '/search' || pathname === '/search/';
    const abaAntiga = searchParams.get('tab');
    if (naRaiz && abaAntiga !== null && ABA_ANTIGA[abaAntiga]) {
        return <Navigate to={`/search/${ABA_ANTIGA[abaAntiga]}`} replace />;
    }

    const atual = pathname.replace(/^\/search\/?/, '').split('/')[0];
    const listas = LISTAS.filter((l) => !l.roles || l.roles.includes(role));
    const abrirMaterial = (m) => { if (m?.id) navigate(`/search/material?id=${m.id}`); };

    return (
        <PrivateRoute>
            <MenuContext>
                <Box>
                    <Box sx={{ width: '100%', maxWidth: 1500, mx: 'auto', px: { xs: 0.5, sm: 0 } }}>
                        <Typography variant="h4" component="h1" sx={{ fontSize: { xs: '1.35rem', sm: '1.6rem' }, fontWeight: 700, mb: 1.5 }}>
                            Pesquisa
                        </Typography>

                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', maxWidth: 760 }}>
                            <Box sx={{ flex: 1, minWidth: 0 }}><BuscaUnificada /></Box>
                            {COM_FOTO.includes(role) && (
                                <BuscaPorFoto
                                    variant="button"
                                    onSelecionarMaterial={abrirMaterial}
                                    onTermo={(termo) => { const n = normalizar(termo); abrirMaterial(materials.find((x) => normalizar(x.description).includes(n))); }}
                                />
                            )}
                        </Box>

                        <Tabs
                            value={listas.some((l) => l.path === atual) ? atual : false}
                            onChange={(_, v) => navigate(`/search/${v}`)}
                            variant="scrollable"
                            allowScrollButtonsMobile
                            aria-label="Listas da pesquisa"
                            sx={{ mt: 2, mb: 2.5, borderBottom: '1px solid', borderColor: 'divider', minHeight: 44, '& .MuiTab-root': { textTransform: 'none', fontWeight: 600, fontSize: '0.95rem', minHeight: 44, minWidth: 0, px: 1.75 } }}
                        >
                            {listas.map((l) => <Tab key={l.path} value={l.path} label={l.label} />)}
                        </Tabs>

                        <Suspense fallback={Carregando}>
                            <Routes>
                                <Route index element={<Navigate to="/search/cautelas" replace />} />
                                <Route path="material" element={<PesquisaMaterial />} />
                                <Route path="militar" element={<PesquisaMilitar />} />
                                <Route path="viatura" element={<PesquisaViatura />} />
                                <Route path="cautelas" element={<Cautelas />} />
                                <Route path="reparo" element={<Reparos />} />
                                <Route path="entradas-saidas" element={<EntradasSaidas />} />
                                <Route
                                    path="historico"
                                    element={loading ? Carregando : role === 'admingeral' ? <HistoricoMovimentacoes /> : <Navigate to="/search/cautelas" replace />}
                                />
                                <Route path="*" element={<Navigate to="/search/cautelas" replace />} />
                            </Routes>
                        </Suspense>
                    </Box>
                </Box>
            </MenuContext>
        </PrivateRoute>
    );
}
