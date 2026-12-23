// Saves text the page made to the player's own disk. Nothing leaves the machine.

export function downloadText(doc, win, filename, text, type) {
    const url = win.URL.createObjectURL(new win.Blob([text], { type }));
    const link = doc.createElement('a');
    link.href = url;
    link.download = filename;
    doc.body.appendChild(link);
    link.click();
    link.remove();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 10000);
}
