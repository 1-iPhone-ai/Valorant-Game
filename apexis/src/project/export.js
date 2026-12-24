// Puts a project into the player page: the standalone HTML game an export gives. Browser-free.

import { serializeProject } from './format.js';

export const PROJECT_PLACE = '__APEXIS_PROJECT__';

const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function exportGame(template, project) {
    const parts = template.split(PROJECT_PLACE);
    if (parts.length !== 2) throw new Error('the player page has no single place for a project');
    // "<" written as an escape: nothing in the project can end the script element or open a comment
    const data = serializeProject(project).replace(/</g, '\\u003c');
    const head = parts[0].replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(project.name)}</title>`);
    return head + data + parts[1];
}

/** A file name from a project name. */
export function fileName(name, extension) {
    const stem = name.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).toLowerCase();
    return `${stem || 'apexis-project'}.${extension}`;
}
