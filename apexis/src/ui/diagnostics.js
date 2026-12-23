// The visible failure screen: a game that cannot start says why, instead of showing black.

export function showFatal(doc, { title = 'The drill could not start', message, detail = '' }) {
    let panel = doc.getElementById('boot-error');
    if (!panel) {
        panel = doc.createElement('div');
        panel.id = 'boot-error';
        panel.setAttribute('role', 'alert');
        doc.body.appendChild(panel);
    }
    panel.hidden = false;
    panel.textContent = '';
    const add = (tag, text) => {
        const el = doc.createElement(tag);
        el.textContent = text;
        panel.appendChild(el);
        return el;
    };
    add('h1', title);
    add('p', message);
    if (detail) add('pre', detail);
    const build = doc.querySelector('meta[name="apexis-build"]');
    if (build) add('p', `APEXIS build ${build.content}`).className = 'muted';
}
