import { createRoot } from 'react-dom/client';
import { createInertiaApp } from '@inertiajs/react';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { LanguageProvider } from './hooks/use-language';
import '../css/app.css';

if (typeof window !== 'undefined') {
    window.addEventListener('beforeprint', () => {
        if (document.querySelector('.kaldi-print-area')) {
            document.body.classList.add('kaldi-printing');
        }
    });
    window.addEventListener('afterprint', () => {
        document.body.classList.remove('kaldi-printing');
    });
    window.addEventListener('vite:preloadError', () => {
        const key = 'kaldi-chunk-reload';
        const last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last > 10000) {
            sessionStorage.setItem(key, String(Date.now()));
            window.location.reload();
        }
    });
}

createInertiaApp({
    title: (title) => title || "Kaldi's Procurement",
    resolve: (name) =>
        resolvePageComponent(
            `./Pages/${name}.jsx`,
            import.meta.glob('./Pages/**/*.jsx', { eager: true })
        ),
    setup({ el, App, props }) {
        createRoot(el).render(
            <LanguageProvider>
                <App {...props} />
            </LanguageProvider>
        );
    },
});
