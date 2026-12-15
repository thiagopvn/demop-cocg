/** Papéis que o sistema conhece: rotas (src/App.jsx), menu e regras do Firestore. */
export const PAPEIS = ['user', 'chefe', 'admin', 'admingeral', 'BensPatrimoniais'];

/** O cadastro tem um papel que já não existe (ex.: "editor", da primeira versão)? */
export const papelAntigo = (role) => Boolean(role) && !PAPEIS.includes(role);

/**
 * Papel que vale na prática. Um papel antigo ou desconhecido entra como militar comum (`user`):
 * antes, quem tinha esse papel caía numa tela em branco, porque nenhuma rota o aceitava.
 * Nunca promove ninguém — para dar mais acesso, o administrador escolhe o papel na tela de Usuários.
 */
export const papelEfetivo = (role) => (PAPEIS.includes(role) ? role : 'user');
