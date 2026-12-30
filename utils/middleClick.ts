import type React from 'react';

// clique-meio-v1 (30/12/2026, dono: "ajuste o botão de rolamento do mouse para abrir outra página e não abrir o rolamento"):
// o card do produto é uma <div>, então o clique do meio ligava a rolagem do navegador. Agora abre o endereço em outra aba, como num link.
export function openInNewTab(url: string): void {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    document.body.appendChild(link);
    // ctrlKey: o navegador abre a aba atrás, igual ao clique do meio num link de verdade
    link.dispatchEvent(new MouseEvent('click', { bubbles: false, cancelable: true, view: window, ctrlKey: true, metaKey: /Mac/i.test(navigator.platform) }));
    link.remove();
}

/** Botão do meio num elemento que não é link: sem rolagem e abre `getUrl()` em outra aba. O de dentro vence o de fora. */
export function middleClickProps(getUrl: () => string, open: (url: string) => void = openInNewTab) {
    return {
        onMouseDown: (e: React.MouseEvent) => { if (e.button === 1) e.preventDefault(); },
        onAuxClick: (e: React.MouseEvent) => {
            if (e.button !== 1) return;
            e.preventDefault();
            e.stopPropagation();
            open(getUrl());
        },
    };
}
