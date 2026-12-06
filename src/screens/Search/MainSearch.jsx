import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Box, CircularProgress, ButtonBase, alpha, useTheme } from '@mui/material';
import {
    Inventory2Outlined, PersonSearchOutlined, LocalShippingOutlined, AssignmentOutlined, BuildOutlined,
    ImportExportOutlined, ManageHistoryOutlined,
} from '@mui/icons-material';
import MenuContext from '../../contexts/MenuContext';
import PrivateRoute from '../../contexts/PrivateRoute';
import useCurrentUser from '../../hooks/useCurrentUser';

const SearchHub = lazy(() => import('./SearchHub'));
const PesquisaMaterial = lazy(() => import('./PesquisaMaterial'));
const PesquisaMilitar = lazy(() => import('./PesquisaMilitar'));
const PesquisaViatura = lazy(() => import('./PesquisaViatura'));
const Cautelas = lazy(() => import('./Cautelas'));
const Reparos = lazy(() => import('./Reparos'));
const EntradasSaidas = lazy(() => import('./EntradasSaidas'));
const HistoricoMovimentacoes = lazy(() => import('./HistoricoMovimentacoes'));

/** Seções da Central de Pesquisa (ordem do atalho no topo das telas). */
export const SECOES = [
    { path: 'material', label: 'Material', icon: Inventory2Outlined },
    { path: 'militar', label: 'Militar', icon: PersonSearchOutlined },
    { path: 'viatura', label: 'Viatura', icon: LocalShippingOutlined },
    { path: 'cautelas', label: 'Cautelas', icon: AssignmentOutlined, divisor: true },
    { path: 'reparo', label: 'Reparo', icon: BuildOutlined },
    { path: 'entradas-saidas', label: 'Entradas e saídas', icon: ImportExportOutlined },
    { path: 'historico', label: 'Histórico', icon: ManageHistoryOutlined, roles: ['admingeral'] },
];

// Links antigos (/search?tab=N) continuam funcionando
const ABA_ANTIGA = { 0: 'material', 1: 'material', 2: 'militar', 3: 'viatura', 4: 'reparo', 5: 'cautelas' };

const Carregando = (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}><CircularProgress /></Box>
);

/** Atalho entre as seções (aparece dentro das telas, não na Central). */
function AtalhoSecoes({ role }) {
    const theme = useTheme();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const atual = pathname.replace(/^\/search\/?/, '').split('/')[0];
    if (!atual) return null;
    const secoes = SECOES.filter((s) => !s.roles || s.roles.includes(role));
    return (
        <Box sx={{ display: 'flex', gap: 0.5, mb: 2, overflowX: 'auto', pb: 0.5, scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}>
            {secoes.map((s) => {
                const ativo = s.path === atual;
                const Icon = s.icon;
                return (
                    <Box key={s.path} sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                        {s.divisor && <Box sx={{ width: '1px', height: 20, bgcolor: 'divider', mx: 0.75 }} />}
                        <ButtonBase
                            onClick={() => navigate(`/search/${s.path}`)}
                            aria-current={ativo ? 'page' : undefined}
                            sx={{
                                px: 1.25, py: 0.6, gap: 0.6, borderRadius: 999, fontSize: '0.8rem', fontWeight: ativo ? 800 : 600,
                                color: ativo ? 'primary.main' : 'text.secondary',
                                bgcolor: ativo ? alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.2 : 0.09) : 'transparent',
                                '&:hover': { color: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.06) },
                            }}
                        >
                            <Icon sx={{ fontSize: 17 }} />
                            {s.label}
                        </ButtonBase>
                    </Box>
                );
            })}
        </Box>
    );
}

export default function MainSearch() {
    const [searchParams] = useSearchParams();
    const { pathname } = useLocation();
    const { role, loading } = useCurrentUser();

    const abaAntiga = searchParams.get('tab');
    if ((pathname === '/search' || pathname === '/search/') && abaAntiga !== null && ABA_ANTIGA[abaAntiga]) {
        return <Navigate to={`/search/${ABA_ANTIGA[abaAntiga]}`} replace />;
    }

    return (
        <PrivateRoute>
            <MenuContext>
                <Box className="root-protected" sx={{ minHeight: '100dvh', bgcolor: 'background.default' }}>
                    <Box sx={{ width: '100%', maxWidth: 1600, mx: 'auto', px: { xs: 1.5, sm: 2, md: 3 }, py: { xs: 2, sm: 3 } }}>
                        <AtalhoSecoes role={role} />
                        <Suspense fallback={Carregando}>
                            <Routes>
                                <Route index element={<SearchHub />} />
                                <Route path="material" element={<PesquisaMaterial />} />
                                <Route path="militar" element={<PesquisaMilitar />} />
                                <Route path="viatura" element={<PesquisaViatura />} />
                                <Route path="cautelas" element={<Cautelas />} />
                                <Route path="reparo" element={<Reparos />} />
                                <Route path="entradas-saidas" element={<EntradasSaidas />} />
                                <Route
                                    path="historico"
                                    element={loading ? Carregando : role === 'admingeral' ? <HistoricoMovimentacoes /> : <Navigate to="/search" replace />}
                                />
                                <Route path="*" element={<Navigate to="/search" replace />} />
                            </Routes>
                        </Suspense>
                    </Box>
                </Box>
            </MenuContext>
        </PrivateRoute>
    );
}
