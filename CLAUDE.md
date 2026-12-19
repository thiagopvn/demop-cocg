# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

React-based equipment custody management system ("Controle de Cautela") for a Brazilian fire department. Tracks material assignments to users and vehicles, maintenance scheduling, and inventory. Built with Vite, Firebase Firestore, and Material-UI.

## Key Commands

```bash
npm run dev         # Start Vite dev server on localhost:5173
npm run build       # Build for production
npm run preview     # Preview production build
npm run lint        # ESLint checks
```

No test framework is configured.

## Architecture

### Tech Stack
- React 19 + React Router DOM v7 + Vite 6
- Material-UI v6 (Emotion CSS-in-JS)
- Firebase v11 Firestore (real-time NoSQL)
- JWT auth via jose v6 (HS256, 5h expiry)
- Recharts for charts, xlsx for Excel export

### Provider Hierarchy (src/main.jsx)
```
CategoriaProvider → MaterialProvider → ThemeProviderWrapper → App
```

### Role-Based Access Control

Five roles (`PAPEIS` in `src/utils/papeis.js`), enforced by `PrivateRoute` in `src/App.jsx` and by `firestore.rules` (claim `role` of the Firebase Auth token):

| Role | Access |
|------|--------|
| `user` | `/home` (own cautelas: sign, comprovantes), `/perfil`, chat |
| `chefe` | Same routes as `user`; the rules also let it update `materials` / `viaturas` / `viatura_materiais` (conference) |
| `admin` | All operational screens, including `/usuario` |
| `BensPatrimoniais` | Same as `admin` + `/bens-patrimoniais` and `/orcamento` |
| `admingeral` | Everything (+ `/atividades`, `/acessos`, Histórico, deletes, Operações editing) |

The old role `editor` no longer exists in any route or rule: `papelEfetivo()` (used by `token.js` and `useCurrentUser`) treats any unknown role as `user` (never promotes). The Usuários screen lists those cadastros under "Para conferir → Papel antigo" so an admin picks a real role.

- Routes are protected by `PrivateRoute` wrapper with `allowedRoles` array
- Menu items in `MenuContext.jsx` are filtered by role
- Unauthenticated → redirects to `/`; unauthorized → redirects to `/home`

### Authentication Flow
1. Login at `/` → JWT generated via `src/firebase/token.js` → stored in `localStorage`
2. `PrivateRoute` verifies token + checks role on every protected route
3. JWT payload: `{ username, userId, role }`
4. Secret key is hardcoded as `'suaChaveSecreta'` in `token.js`

### Firebase Collections (src/firebase/db.js)
- `users` - Accounts with role, OBM (military unit), contact info
- `materials` - Equipment inventory with quantity, status, category
- `categorias` - Material categories
- `viaturas` - Vehicle registry
- `movimentacoes` - Assignment/movement history (the core "cautela" records)
- `rings` - Ring inventory
- `manutencoes` - Scheduled maintenance tasks (status `pausada` = recurrence suspended because the material is fully inoperante; resumes automatically)
- `historico_manutencoes` - Completed maintenance history
- `locais_armazenamento` - DEMOP storage locations (prateleira/box/gaveta/armário or custom `tipo`); one may be flagged `inoperantes: true`
- `material_locais` - Units of each material per location, doc id `${material_id}_${local_id}` (see `src/services/localizacaoService.js`)
- `conversas/{a_b}` + subcollection `mensagens` - Internal chat (ids are the two user ids sorted, joined by `_`); message `tipo`: texto | cobranca | transferencia | aviso | sistema (see `src/services/chatService.js`)
- `amizades/{a_b}` - Friend requests (`pendente` → `aceita`); users/chefe/BensPatrimoniais can only start chats with admingeral or friends
- `transferencias` - Cautela transfer requests between friends; accept/refuse runs in the `responderTransferencia` Cloud Function (original mov → `status: 'transferido'` + `returned_date`, new mov for the receiver with `signed: true` and `passagens + 1`, max 3 passes before the material must return to DEMOP)
- `presenca/{userId}` and `sessoes` - Online presence (1-min heartbeat, `src/services/presencaService.js`) and login/logout history (screen `/acessos`, admingeral only); stale sessions closed by `encerrarSessoesInativas`
- `fcm_tokens/{userId}` - Web push tokens (FCM). Needs `VITE_FIREBASE_VAPID_KEY`; `/firebase-messaging-sw.js` is generated at build from `src/sw/firebase-messaging-sw.template.js`
- `postos`, `obms` - Extra entries for the rank / OBM dropdowns (defaults live in `src/hooks/useListasMilitares.js`)
- `orcamento_notas`, `orcamento_caixa`, `orcamento_setores` - "Orçamento GOCG" module (`/orcamento`, roles `BensPatrimoniais` + `admingeral` only). Notas fiscais (CNPJ + valor required; objeto, setor, militar nome de guerra/RG, observações optional), caixa movements (`tipo`: saque | retorno | ajuste; saldo = saques − retornos ± ajustes − notas **pagas**; a nota carries `pago` + `pagoEm`, missing field = paga, toggled via `PagamentoChip` in the modal and in the table's actions column) and the editable list of destination setores (seeded with DEMOP/SST/SSCO/SSMT/COMANDANTE). Business rules in `src/services/orcamentoService.js`, listeners in `src/hooks/useOrcamento.js`, one file per tab in `src/screens/Orcamento/`. Every typed text is stored in caixa alta. Militar autocomplete comes from `src/data/militaresGocg.js` (N. Guerra + RG only, generated from the DGP PDF by `scripts/gerarMilitaresGocg.py`) plus names already launched.

- `operacoes` - "Materiais das Operações do CBMERJ" (`/operacoes/:id?`, card no Dashboard ao lado do compressor; menu "Operações CBMERJ"). Uma doc por operação/norma: `categoria` (operacao | norma | outra), `icone`, `cor`, `nota`, `boletim`, `folhas`, `vigencia`, `links[]` (Drive), `secoes[]` → `itens[]` (`nome` como consta na nota, `quantidade` fixada pela nota ou `null` = checklist, `unidade`, `observacao`, `material_id` opcional) e `observacoes[]`. Leitura admin/admingeral/BensPatrimoniais; escrita **só admingeral** (rules + UI `podeEditar`). Semente em `src/data/operacoesCbmerj.js` (criada na 1ª abertura pelo admingeral; "Carregar operações que faltam" compara pela `chave`). O vínculo `material_id` é o que traz nome/foto/local em tempo real (`useMaterials` + `useAlocacoesLocais` + `useMateriaisEmViatura`); `avaliarItem()` em `src/services/operacoesService.js` compara `estoque_atual` com a quantidade da nota e gera o aviso sutil "abaixo do previsto". A quantidade prevista nunca é alterada pelo estoque.

### Pesquisa (`/search/*`), comentários e prazo das cautelas
`src/screens/Search/MainSearch.jsx` é a casca: título "Pesquisa", UM campo de busca (`BuscaUnificada`: material, militar ou viatura; a tecla "/" foca; busca por foto ao lado) e as listas em abas — `cautelas` (índice), `reparo`, `entradas-saidas`, `historico` (**admingeral only**). As fichas `material`, `militar` e `viatura` (`?id=`) não são abas: chega-se a elas pelo campo de busca. Não existe mais o hub de cartões nem seletor por tela. Links antigos `/search?tab=N` redirecionam. Cautelas usa `?aba=abertas|devolvidas|todas&f=sem_assinatura|atrasadas|justificadas|prazo_longo`. Queries only use indexes that already exist (`type|material|user|viatura == X orderBy date`) or single-field ones; don't add composite-index queries here.
- **Peças compartilhadas** (`src/components/pesquisa/`): `PesquisaUi.jsx` (`TipoRotulo`, `StatusRotulo`, `AssinaturaRotulo`, `Resumo` = números em linha, `FiltroPilulas`, `EstadoVazio`, `CampoBusca`), `ResultList` (tabela no desktop / cartões no celular; cabeçalho clicável ordena via `columns[].ordenar`), `MovDetalhesDrawer` (todos os campos + comentários). Direção visual: cor e selo só para exceção (sem assinatura, atrasada); nada de blocos de KPI, gradientes, ícone em quadrado colorido ou sombra ao passar o mouse.
- **Comentários em toda movimentação:** `comentarMovimentacao()` (`src/services/cautelaService.js`) grava `comentarios[] {texto, autor_id, autor_nome, em, atraso?}` (`em` = `Timestamp.now()`, serverTimestamp não é aceito em array) + `ultimo_comentario` (o mais recente, com serverTimestamp); audit `cautela_comentario` (ou `cautela_justificativa` quando a cautela está atrasada). UI: `src/components/cautelas/Comentarios.jsx` (no drawer) e `ComentarioCelula` (nas listas). Leitura sempre por `comentariosDe(m)` (`src/utils/cautelaPrazo.js`), que também traz o legado `justificativas_atraso[]`. Pelas regras do Firestore só admin/admingeral/BensPatrimoniais gravam; o militar não vê nem escreve comentários.
- **Cobrança pelo WhatsApp:** todo botão de WhatsApp de um militar (Cautelas, Entradas e saídas, fichas, `MovDetalhesDrawer`, Usuários) abre a conversa com a mensagem pronta de `mensagensCobranca()` (`src/utils/cobrancaWhatsApp.js`, função pura; conferir com `node scripts/testarMensagemCobranca.mjs`): saudação pela hora, "por ordem do Chefe da SOP" e TODAS as cautelas em aberto do militar em uma mensagem só, menos as de prazo longo. Telas sem a lista de cautelas usam `useMensagensCobranca()` (`null` enquanto carrega ou se a leitura falhar: o botão só aparece com a mensagem pronta). Só abre sem texto quando o militar não tem o que devolver agora (nenhuma cautela em aberto, ou só de prazo longo). No menu "Mais ações", cautela sem assinatura oferece "Cobrar a assinatura (WhatsApp)" (`textoCobranca`).
- **Prazo:** cautela open > 3 days (`PRAZO_CAUTELA_DIAS`; eram 7 até 19/12/2026) is `atrasada`; um comentário escrito com a cautela atrasada vale como justificativa (`justificativa_atraso`) por 5 dias (`VALIDADE_JUSTIFICATIVA_DIAS`), depois volta a `atrasada`. Rules in `situacaoPrazo` (`src/utils/cautelaPrazo.js`); conferir com `node scripts/testarPrazoCautela.mjs`.
- **Prazo longo** (curso, evento, empréstimo de semanas; pedido do usuário, 19/12/2026): a cautela é feita e assinada como sempre, e só depois é marcada com `prazo_longo { motivo, ate, autor_id, autor_nome, em }` (`salvarPrazoLongo`, janela `src/dialogs/PrazoLongoDialog.jsx`, que oferece marcar junto as outras cautelas em aberto do militar; audit `cautela_prazo_longo`). Até o fim do dia `ate` ela não é cobrada em lugar nenhum: sai de "Em aberto", de "Atrasadas", do painel da Home, da mensagem do WhatsApp, da cobrança de devolução pelo chat e do "Com atraso" do Dashboard (`emPrazoLongo`). Passou da data, fica `atrasada` sozinha. **Ela nunca some:** tem a pílula "Prazo longo", aparece em "Todas" e nas fichas, e "Em aberto" avisa quantas ficaram de fora. Sem assinatura, continua em "Sem assinatura". Na transferência entre militares a cautela nova leva o mesmo `prazo_longo`, se ele ainda não venceu (`responderTransferencia`, em `functions/chat.js`). Não pôr o campo na tela de fazer cautela (o usuário pediu para não mexer nela).
- Home (admin/editor) shows `CautelasPendentesPanel` (sem assinatura + atrasadas). **Cautelas do próprio usuário** (assinar, sob responsabilidade, comprovantes) vêm de `src/hooks/useMinhasCautelas.js` em tempo real para TODOS os papéis — nunca voltar a `getDocs` de uma vez só: era o motivo de a cautela nova não aparecer para assinar. A Home só diz "tudo em dia" depois de resposta do servidor.
- **Gravação única:** cautela, saída, reparo e devolução gravam estoque + movimentação (e, na saída para viatura, `viatura_materiais` + `viaturas`) num `writeBatch` só — ou entra tudo, ou nada. Não voltar a `updateDoc` + `addDoc` em sequência. O que depende da gravação (`aoAlterarInoperancia`, `aposRetornoDeReparo`, audit) roda depois do `commit`.
- Devolução and retorno de reparo record `devolvido_por` / `devolvido_por_nome` (used by the Histórico; older docs don't have it and show "Não registrado").
- Histórico de movimentações derives "who did what" events from `movimentacoes` in `src/utils/historicoMovimentacoes.js` (registro by `sender`, devolução by `devolvido_por`, mudança de tipo by `transferred_by`, comentários by `autor_id`).

### Busca por foto (Claude vision)
`identificarMaterialPorFoto` (Cloud Function, `functions/index.js`) recebe a foto em base64, chama `claude-opus-5` (effort `low`, saída estruturada, `fallbacks: "default"`) e devolve `{ objeto, termos[], categoria, descricao, confianca, modelo, tokens }`. **A lista de materiais nunca vai para a API**: `buscarMateriaisPorTermos()` em `src/services/visaoService.js` procura os termos entre os `materials` já carregados no app (inclui semelhantes). Botão de câmera = `src/components/BuscaPorFoto.jsx` (busca de Material, "Buscar em tudo" do Dashboard e Operações); cada consulta grava `busca_por_foto` no `audit_logs`. Papéis: admin/admingeral/BensPatrimoniais. Requer o segredo `ANTHROPIC_API_KEY` (`firebase functions:secrets:set ANTHROPIC_API_KEY`); **sem ele nenhuma função do codebase faz deploy** (a CLI valida todos os segredos).

### Reparos — documentos acumulados por material
Cada ida ao reparo é UM doc de `movimentacoes` (`type: 'reparo'`) com `repairLocation`, `seiNumber`, `motivoReparo` e os seus `anexos[]` (PDF/fotos em Storage `reparos/{movId}/`, `src/services/attachmentService.js`). Voltar e ir de novo cria outro doc, vazio. Por isso as telas mostram os reparos do material **acumulados**, cada documento no reparo em que foi anexado — nada é copiado entre docs, tudo é montado na leitura (`src/utils/reparos.js`: `anexosAcumulados`, `reparosPorMaterial`, `periodoReparo`; hook `useReparosDoMaterial(materialId)`, só igualdades, sem índice composto). Peças em `src/components/reparos/ReparoPecas.jsx` (`ReparosDoMaterial` = linha do tempo, `ListaAnexos`, `SeiCopiavel`, `SituacaoReparo`).
- **Situações** (`situacaoReparo`): `emReparo` = aberto; `devolvidaDeReparo` = retornou (27 antigos sem `returned_date`: "data não registrada", nunca inventar data); qualquer outro status = **registro antigo** (12 docs de 2025 gravados como `"em Reparo"`, com espaço). Registro antigo é só histórico: aparece na pílula "Registros antigos" e no histórico, mas não conta como em reparo, e a tela não oferece "Registrar retorno" nem "Excluir" para ele (os dois mexeriam no estoque de um material que já tem outro registro aberto).
- `seiDoReparo()` / `localDoReparo()`: nos registros antigos o nº SEI foi digitado junto do local ("CSM/SEI-270087/000578/2022"); a tela separa os dois sem alterar o documento.
- **Onde aparece:** Pesquisa > Reparo (cartão "Reparo N de M deste material", "Anexos (total acumulado)"), `AnexosDialog` (seção "De outros reparos deste material"), `MovDetalhesDrawer` (bloco "Outros reparos deste material"), passo do reparo em Movimentações (`ReparosAnterioresAviso`) e no **Histórico completo** do material (`HistoricoDialog`, botão roxo da tela de Material, só admingeral): categoria "Reparos" com os eventos "Foi para o reparo" / "Voltou do reparo" clicáveis, que abrem `ReparoDetalheDialog` (nº SEI + PDFs daquele reparo e os outros reparos do material).

### Carga (cheio / vazio) — extintores e cilindros
Separado da inoperância: um extintor vazio está íntegro, só aguarda recarga. Campos no material: `controla_carga` (bool; se ausente é inferido pelo nome em `src/utils/carga.js`) e `qtd_vazios` (unidades do `estoque_atual` que estão vazias; cheios = disponível − vazios). Registro rápido pelo `CargaBadge` na tabela de Material (`CargaDialog`, audit `material_carga`) ou no MaterialDialog; card "vazios/cheios" e filtros "Com vazios (recarga)" / "Com controle de carga" na tela de Material; a cautela avisa (sem bloquear) quando a quantidade passa dos cheios. Vazio NUNCA vira reparo/inoperante automaticamente.

### Cadastros de militares (duplicados, cautela sem dono)
`src/services/cadastroService.js`. Um RG = um cadastro: criar (ou trocar o RG para o de outro) é barrado na tela (`cadastroComMesmoRg`, compara só os dígitos) e em `createUserAccount`. A tela de Usuários mostra "Para conferir" (RG repetido / Usuário repetido / Papel antigo, só quando há algum) com os repetidos lado a lado. `PassarCadastroDialog` + `passarMovimentacoes()` passam TODAS as movimentações de um cadastro para outro (troca só `user`, `user_name`, `user_rg`, `telefone_responsavel`; guarda `cadastro_anterior*` e `cadastro_trocado_*`; audit `cadastro_movimentacoes_passadas`; estoque, status, datas e assinatura não mudam). Cadastro com cautela em aberto não pode ser excluído (tela + `deleteUserAccount`): primeiro passar ou devolver. Em Pesquisa > Cautelas, cautela em aberto de cadastro que não existe mais aparece como "cadastro apagado" (filtro próprio, ação "Passar para outro cadastro"); só é marcada depois de conferir no servidor (`cadastrosApagados`), nunca pela lista em cache. No login, `verifyLogin` escolhe entre cadastros com a mesma chave pelo que tem a senha informada (`functions/cadastros.js`, função pura).

### Passwords
Strong-password policy (`src/utils/senha.js`, mirrored in `functions/index.js`): letters + numbers, min 8 chars. `verifyLogin` forces a change (`mustChangePassword` + `motivoTroca: 'reset' | 'fraca'`) when the stored password is weak or was reset. New users are always created with `123456`; the initial `ChangePasswordDialog` (forced) picks the real one. Never write a password into `audit_logs`.

### Testing against production data
All ~600 users are real. Playwright scripts live in `C:\Users\ASDFGH\android-twa\e2e`; they may only log in as admin and as the test user "Teste" (RG 12345) and must never trigger `enviarAviso` (broadcast) or create data for other users. `window.__demopFs` (exposed only on localhost by `src/firebase/db.js`) gives scripts the Firestore SDK for setup/cleanup.

### Storage Locations (Locais) — key rule
A location allocation is the material's *home* inside the DEMOP: units that are not permanently in a vehicle (`unidadesDemop = estoque_total - estoque_viatura`). Cautela, devolução and reparo do NOT change `material_locais`; those flows only show "Guardar em / Retirar de" hints (`MaterialLocalHint`). Changes to `qtd_inoperante` must go through `aoAlterarInoperancia()` (`src/services/inoperanciaService.js`), which moves units to the inoperantes location and pauses/resumes recurrent maintenances.

**Local de inoperantes × estado (regra do usuário, 15/12/2026):** o local marcado `inoperantes` (Prateleira 03) é só onde a unidade espera dentro do DEMOP. Ficar inoperante leva a unidade para lá, e guardar lá uma unidade a mais a torna inoperante (`aplicarInoperanciaPeloLocal`, cria o reparo "Guardado na Prateleira 03"). **Tirar ou mover de lá NUNCA devolve a operante**, não mexe no estoque e não encerra reparo: a unidade só mudou de lugar (existe o local "CSM 00" justamente para dizer que está no reparo fora). Um inoperante só volta a operante pelo retorno do reparo (Pesquisa > Reparo, Devoluções) ou baixando a quantidade inoperante na edição do material. A decisão é a função pura `deltaInoperanciaPeloLocal()` (`src/utils/materialStatus.js`), que nunca devolve negativo; a tela responde "Continua inoperante…" (`descreverInoperanciaPeloLocal`). Não voltar a tratar "o que está na prateleira" como a quantidade inoperante.

Stock totals: `getTotalUnidades()` (`src/utils/materialStatus.js`) never returns less than `estoque_atual + estoque_viatura` (legacy docs had a stale `estoque_total`); writers (MaterialDialog, Movimentacoes, guardar em local) use it as the base so documents self-heal. Storing more units than are "sem local" is allowed: `guardarNoLocal()` raises `estoque_total`/`estoque_atual` by the difference. This is a plain quantity edit (audit log only) and must NOT create a `movimentacoes` record. Quantity inputs in dialogs use `src/components/QuantidadeField.jsx` (allows clearing while typing, clamps on blur).

**Guardar em um local** (`MaterialLocalDialog`, `LocalConteudoDialog`): as unidades sem local saem primeiro; quando a quantidade passa disso, a tela pergunta de onde saem (`planejarGuarda` + `resolverOrigem` + `OrigemUnidades`): de outro local (`guardarNoLocal({ origemLocal })` → é uma mudança de lugar, o estoque NÃO muda) ou "unidades novas" (`permitirEntrada: true` → sobe o estoque). O estoque nunca sobe sozinho. O local é escolhido em dois toques com `src/components/locais/EscolherLocal.jsx` (tipo → número) em todo lugar: guardar, mover (inclusive "Mover para" do `LocalConteudoDialog`) e o filtro "Local no DEMOP" da tela de Material (`FiltroLocal.jsx`, que acrescenta Todos / Sem local / Com local e o azulejo "Qualquer" do tipo). No `MaterialLocalDialog`, guardar/mover fecha a janela e a tela mostra a confirmação (`onGuardado(mensagem)`). Locais com quantidade se escrevem como frase — `descreverNoLocal()`: "3 na Prateleira 02" (nunca mais "Prat. 02 ×3").

**Conferência:** `src/services/conferenciaService.js`. Conferir um material na tela de Material (Modo Conferência ou salvar no MaterialDialog) grava `ultima_conferencia` / `conferido_por` / `conferido_por_id` no cadastro E nas linhas dele em `viatura_materiais` (status `alocado`). A conferência da viatura inteira (`viaturas.ultima_conferencia`, pelo ConferenciaViaturaDialog) não é alterada por isso. `src/components/material/ConferenciaInfo.jsx` mostra data, há quanto tempo e quem (no celular fica embaixo da descrição).

### Context System (src/contexts/)
- **MenuContext.jsx** (~876 lines) - Main layout wrapper: sidebar navigation, role-based menu filtering, mobile drawer, logout, maintenance notification badge, admin cleanup FAB
- **CategoriaContext.jsx** - Category list in real time (onSnapshot), exposes `useCategorias()`. Business rules in `src/services/categoriaService.js`: names in caixa alta; `renomearCategoria` propagates the new name to every material (`categoria` + `categoria_id`); `excluirCategoria` requires a destination category when materials exist; `materiaisSemCategoria` feeds the "Sem categoria" card and the `?categoria=__sem_categoria__` filter of `/material`. MaterialDialog's category field is an Autocomplete that creates a category inline ("Criar categoria X").
- **MaterialContext.jsx** - Materials list (real-time via onSnapshot), exposes `useMaterials()` hook
- **ThemeContext.jsx** - Light/dark mode toggle
- **PrivateRoute.jsx** - Auth guard with `useRef` to prevent re-render loops

### Screen Pattern
Each screen lives in `src/screens/[Name]/` and follows a consistent pattern:
1. Real-time Firestore listener via `onSnapshot` (cleanup on unmount)
2. Local search/filter state (often using `useDebounce` hook)
3. MUI DataGrid or Table for display
4. Dialog component from `src/dialogs/` for create/edit
5. Direct Firestore operations (addDoc, updateDoc, deleteDoc)

### Adding a New Feature
1. Create screen in `src/screens/[Name]/`
2. Add dialog in `src/dialogs/` if CRUD is needed
3. Add route in `src/App.jsx` with appropriate `PrivateRoute` allowedRoles
4. Add menu item in `MenuContext.jsx` with role filter
5. Export Firestore collection reference from `src/firebase/db.js`

## Key Conventions

### Firestore
- Always use `doc.id` for document identity, never a custom `id` field
- Remove empty `id` fields from data objects before saving to Firestore
- Use `orderBy` in queries for consistent sorting
- Clean up `onSnapshot` listeners in `useEffect` return

### Custom Utilities
- **useDebounce hook** (`src/hooks/useDebounce.js`) - Debounces values with 300ms default delay; used for search inputs
- **Maintenance notification service** (`src/services/maintenanceNotificationService.js`) - Handles overdue/upcoming maintenance queries, browser notifications, and recurrence scheduling (diaria through anual)
- **Excel export** (`src/firebase/xlsx.js`) - Data export utilities

### Theme (src/theme/theme.js)
- Primary: navy blue `#1e3a5f`, Secondary: orange `#ff6b35`
- Border radius: 12px default
- Font: Inter/Roboto stack
- Buttons have hover lift animations
- **Área segura do celular (PWA / app):** o tema reserva `env(safe-area-inset-*)` no `MuiDialog` (container), nas gavetas laterais e nos avisos (`MuiSnackbar`), e `paperFullScreen` ocupa a área útil inteira no celular. Nenhuma janela pode entrar embaixo da barra de status: não pôr `position: fixed; top: 0` nem `100vh` em janelas sem somar a área segura. Scripts conferem isso com o CDP `Emulation.setSafeAreaInsetsOverride`. As barras do app no celular (topo e embaixo) usam `zIndex` 1250; o tema põe toda gaveta temporária (`MuiDrawer`, `modal`) no nível das janelas (1300), acima delas, para o X e os botões do rodapé nunca ficarem cobertos. Atrás da barra de status há sempre uma faixa azul-marinho (`body::before` em `src/App.css`, altura = `env(safe-area-inset-top)`), porque o iPhone escreve relógio e bateria em branco e o topo do app é branco no modo claro.

## Environment Variables

Required in `.env` (Vite prefix `VITE_`):
```
VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_STORAGE_BUCKET
VITE_FIREBASE_MESSAGING_SENDER_ID
VITE_FIREBASE_APP_ID
VITE_FIREBASE_MEASUREMENT_ID
```

## Deployment
- Vercel with SPA rewrite in `vercel.json`
- Build output: `dist/`

### Versão em uso × versão publicada
Publicar não basta: o aparelho com o app aberto precisa trocar de versão. São duas checagens, e a segunda existe porque a primeira não cobre todo aparelho (15/12/2026: um aparelho seguiu horas na versão antiga e continuou encerrando reparos pela regra antiga).
1. **Service worker** (`registerSW` em `src/main.jsx`, `registerType: 'autoUpdate'`): procura `sw.js` novo a cada minuto e recarrega a página. Só funciona onde o service worker funciona.
2. **`/version.json`** (`src/utils/versaoApp.js`, ligada por `vigiarVersao()` no `main.jsx`): o build grava a mesma identidade (`{ em: <ISO> }`) dentro do app (`__DEMOP_BUILD__`, via `define` no `vite.config.js`) e em `/version.json` (plugin `versaoDoBuild`; fora do precache, servido sem cache). O app compara ao abrir, a cada minuto e ao voltar para a tela; se diferem, mostra "Atualizando o sistema…" e recarrega — 1ª vez pedindo a atualização ao service worker, da 2ª em diante soltando o cache do app (`soltarCacheDoApp`); depois de 3 recargas sem sucesso avisa e para (nunca entra em laço). Não roda em `npm run dev`.

O rodapé (telas internas e login) mostra `rotuloVersao()` — "Versão de 15/12/2026 15:37" — para conferir o que cada aparelho está rodando. Antes de tratar "continua acontecendo" como defeito de código, conferir essa linha no aparelho de quem reclamou e comparar com `/version.json`.
