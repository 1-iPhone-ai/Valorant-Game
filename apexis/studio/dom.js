// Building the Studio's panels. Text always goes in as text, never as markup: names come from
// project files.

export function el(doc, tag, attrs = {}, ...children) {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value === undefined || value === null || value === false) continue;
        if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
        else if (key === 'class') node.className = value;
        else if (key === 'checked') node.checked = true;
        else if (key !== 'value') node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of children.flat(3)) {
        if (child !== null && child !== undefined && child !== false) node.append(child);
    }
    if (attrs.value !== undefined && attrs.value !== null) node.value = String(attrs.value); // after a select's options
    return node;
}

/** A <select> of [[value, label]]. */
export function select(doc, attrs, options, value) {
    return el(doc, 'select', { ...attrs, value }, options.map(([v, label]) => el(doc, 'option', { value: v }, label)));
}
