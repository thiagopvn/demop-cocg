/* global __DEMOP_BUILD__ */
/**
 * Versao em uso neste aparelho × versao publicada.
 *
 * O service worker (src/main.jsx) ja troca o app sozinho, mas so onde ele funciona. Num aparelho
 * em que ele nao roda ou trava, a tela aberta ficava na versao antiga indefinidamente e seguia
 * gravando com a regra antiga: em 15/12/2026 um aparelho encerrou reparos como "Retirado da
 * Prateleira 03" quase 4 horas depois de a correcao estar no ar.
 *
 * Por isso esta segunda checagem, que nao depende dele. O build grava a mesma identidade dentro
 * do app (`__DEMOP_BUILD__`) e em `/version.json`, que nunca fica em cache (vite.config.js). Se
 * forem diferentes a tela recarrega; se a recarga nao bastar, solta o cache do app e recarrega.
 */

export const BUILD = typeof __DEMOP_BUILD__ !== 'undefined' && __DEMOP_BUILD__ ? __DEMOP_BUILD__ : { em: null };

/** "Versão de 15/12/2026 15:37" — vai no rodape, para conferir o que cada aparelho esta rodando. */
export const rotuloVersao = () => {
    const d = BUILD.em ? new Date(BUILD.em) : null;
    if (!d || Number.isNaN(d.getTime())) return 'Versão de desenvolvimento';
    return `Versão de ${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};

const CHAVE = 'demop-atualizacao';
const INTERVALO_MS = 60 * 1000;
const MINIMO_ENTRE_CHECAGENS_MS = 15 * 1000;
const MAX_TENTATIVAS = 3;

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Quantas recargas ja foram feitas atras desta versao (por aba; sobrevive a recarga)
const lerTentativas = (para) => {
    try {
        const estado = JSON.parse(sessionStorage.getItem(CHAVE) || 'null');
        return estado?.para === para ? Number(estado.tentativas) || 0 : 0;
    } catch { return 0; }
};
const gravarTentativas = (para, tentativas) => {
    try { sessionStorage.setItem(CHAVE, JSON.stringify({ para, tentativas })); } catch { /* sem storage */ }
};
const esquecerTentativas = () => { try { sessionStorage.removeItem(CHAVE); } catch { /* sem storage */ } };

/** Identidade do build que esta publicado agora (null = nao deu para saber; tenta na proxima). */
export async function versaoPublicada() {
    try {
        const resposta = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        // Sem o arquivo, a Vercel (e o vite dev) devolvem o index.html: nao e resposta valida
        if (!resposta.ok || !(resposta.headers.get('content-type') || '').includes('json')) return null;
        const dados = await resposta.json();
        return typeof dados?.em === 'string' && dados.em ? dados.em : null;
    } catch { return null; }
}

/** O service worker do app — nao o do push, que tem outro escopo e nao guarda arquivos. */
const registroDoApp = async () => {
    if (!('serviceWorker' in navigator)) return null;
    const registros = await navigator.serviceWorker.getRegistrations();
    return registros.find((r) => /\/sw\.js$/.test((r.active || r.waiting || r.installing)?.scriptURL || '')) || null;
};

/** 1ª tentativa: pede ao service worker que busque a versao nova e da um tempo para ele assumir. */
async function acordarServiceWorker() {
    const registro = await registroDoApp();
    if (!registro) return;
    await Promise.race([registro.update().catch(() => {}), esperar(5000)]);
    const novo = registro.installing || registro.waiting;
    if (!novo) return;
    await Promise.race([
        new Promise((ok) => novo.addEventListener('statechange', () => { if (novo.state === 'activated' || novo.state === 'redundant') ok(); })),
        esperar(20000),
    ]);
}

/** Da 2ª em diante: o cache do aparelho esta preso na versao antiga; tira-o do caminho. */
async function soltarCacheDoApp() {
    const registro = await registroDoApp();
    if (registro) await registro.unregister();
    if ('caches' in window) {
        const nomes = await caches.keys();
        await Promise.all(nomes.filter((n) => /workbox|precache/i.test(n)).map((n) => caches.delete(n)));
    }
}

/** Aviso por cima da tela. Sem `acoes` ele so informa (e segura os toques ate a recarga). */
function aviso(texto, acoes = []) {
    document.getElementById('demop-aviso-versao')?.remove();
    const fundo = document.createElement('div');
    fundo.id = 'demop-aviso-versao';
    fundo.setAttribute('role', 'status');
    fundo.setAttribute('aria-live', 'polite');
    fundo.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(15,23,42,0.55);font-family:Inter,Roboto,system-ui,sans-serif';
    const cartao = document.createElement('div');
    cartao.style.cssText = 'max-width:360px;background:#1e3a5f;color:#fff;border-radius:12px;padding:20px 22px;box-shadow:0 20px 50px rgba(0,0,0,0.35);text-align:center';
    const frase = document.createElement('p');
    frase.textContent = texto;
    frase.style.cssText = 'margin:0;font-size:15px;line-height:1.5;font-weight:600';
    cartao.appendChild(frase);
    if (acoes.length > 0) {
        const linha = document.createElement('div');
        linha.style.cssText = 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px';
        acoes.forEach(({ rotulo, aoClicar, principal }) => {
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.textContent = rotulo;
            botao.style.cssText = `min-height:44px;padding:0 18px;border-radius:10px;font:inherit;font-size:14px;font-weight:700;cursor:pointer;border:1px solid ${principal ? '#ff6b35' : 'rgba(255,255,255,0.45)'};background:${principal ? '#ff6b35' : 'transparent'};color:#fff`;
            botao.addEventListener('click', aoClicar);
            linha.appendChild(botao);
        });
        cartao.appendChild(linha);
    }
    fundo.appendChild(cartao);
    document.body.appendChild(fundo);
    return fundo;
}

let ocupado = false;
let ultimaChecagem = 0;
let desistiuDe = null;

async function conferir() {
    if (ocupado || document.visibilityState !== 'visible') return;
    if (Date.now() - ultimaChecagem < MINIMO_ENTRE_CHECAGENS_MS) return;
    ultimaChecagem = Date.now();

    const publicada = await versaoPublicada();
    if (!publicada) return;
    if (publicada === BUILD.em) { esquecerTentativas(); return; }
    if (publicada === desistiuDe) return;

    ocupado = true;
    const tentativas = lerTentativas(publicada);
    if (tentativas >= MAX_TENTATIVAS) {
        // Nao recarrega para sempre: avisa e deixa a pessoa decidir
        desistiuDe = publicada;
        ocupado = false;
        const caixa = aviso('Saiu uma versão nova do sistema e este aparelho não conseguiu atualizar sozinho. Feche o app por completo e abra de novo.', [
            { rotulo: 'Tentar de novo', principal: true, aoClicar: () => { esquecerTentativas(); soltarCacheDoApp().catch(() => {}).finally(() => window.location.reload()); } },
            { rotulo: 'Agora não', aoClicar: () => caixa.remove() },
        ]);
        return;
    }
    gravarTentativas(publicada, tentativas + 1);
    aviso('Atualizando o sistema para a versão nova…');
    try {
        if (tentativas === 0) await acordarServiceWorker();
        else await soltarCacheDoApp();
    } catch { /* segue para a recarga */ }
    window.location.reload();
}

/** Liga a checagem: ao abrir, a cada minuto e sempre que a pessoa volta para o app. */
export function vigiarVersao() {
    if (typeof window === 'undefined') return;
    document.documentElement.dataset.build = BUILD.em || 'dev';
    if (import.meta.env.DEV || !BUILD.em) return;
    setTimeout(conferir, 4000);
    setInterval(conferir, INTERVALO_MS);
    document.addEventListener('visibilitychange', conferir);
    window.addEventListener('focus', conferir);
    window.addEventListener('online', conferir);
    window.addEventListener('pageshow', conferir);
}
