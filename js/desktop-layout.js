// Keep the last chat bubble above the fixed composer, including multiline/reply states.
(() => {
    const composer = document.querySelector('.input-area-wrapper');
    const chat = document.querySelector('.chat-container');
    if (!composer || !chat) return;
    const desktop = matchMedia('(min-width: 900px)');
    const update = () => {
        const root = document.documentElement;
        if (!desktop.matches) {
            root.style.removeProperty('--milk-composer-height');
            return;
        }
        const height = Math.ceil(composer.getBoundingClientRect().height);
        if (!height) return;
        const wasAtBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
        root.style.setProperty('--milk-composer-height', `${height}px`);
        if (wasAtBottom) requestAnimationFrame(() => { chat.scrollTop = chat.scrollHeight; });
    };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(update).observe(composer);
    window.addEventListener('resize', update);
    update();
})();
