// Boot for APEXIS Studio: open the project library in browser storage and start the editor.
// Address-bar flag for testing: #test exposes it as window.apexisStudio.

import { Studio } from './studio.js';
import { Library } from './library.js';
import { browserStorage } from '../src/platform/storage.js';
import { showFatal } from '../src/ui/diagnostics.js';

async function boot() {
    const studio = new Studio({
        win: window,
        doc: document,
        library: new Library(browserStorage(window)),
        // the exported game's page, carried inside this one
        playerTemplate: () => JSON.parse(document.getElementById('apexis-player').textContent),
    });
    await studio.start();
    if (location.hash.includes('test')) window.apexisStudio = studio;
}

boot().catch((error) => showFatal(document, { title: 'The Studio could not start', message: error.message, detail: error.stack }));
