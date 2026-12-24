// A project's assets as the renderer takes them: texture layers for its pictures, meshes for its
// models and the material table. Also turns a chosen image file into a stored picture. The
// browser decodes the images.

import { buildTextureLayers } from '../render/textures.js';
import { IMAGE_SIZE, MAX_SOURCE_BYTES, base64ToBytes, decodeMesh, imageLayer } from '../project/assets.js';
import { imageAssetIds, meshAssetIds, projectMaterials } from '../project/format.js';

/** Draws an image (a Blob) onto a square canvas of the texture size, stretched to fit. */
async function drawSquare(win, blob) {
    const bitmap = await win.createImageBitmap(blob, { resizeWidth: IMAGE_SIZE, resizeHeight: IMAGE_SIZE, resizeQuality: 'high' });
    const canvas = win.document.createElement('canvas');
    canvas.width = canvas.height = IMAGE_SIZE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return { canvas, context };
}

/** An image file as a stored picture: base64 PNG of IMAGE_SIZE. */
export async function importImage(win, file) {
    if (file.size > MAX_SOURCE_BYTES) throw new Error(`the image is larger than ${MAX_SOURCE_BYTES / 1048576} MB`);
    let drawn;
    try { drawn = await drawSquare(win, file); } catch { throw new Error('the browser could not read the image'); }
    const url = drawn.canvas.toDataURL('image/png');
    return url.slice(url.indexOf(',') + 1);
}

/**
 * {textures, materials, models, broken} for createRenderer. `base` is buildTextureLayers(), made
 * once and reused. A picture the browser cannot decode is drawn plain grey and listed in `broken`.
 */
export async function loadContent(win, project, base = buildTextureLayers()) {
    const pictures = imageAssetIds(project);
    const layerBytes = base.width * base.height * 4;
    const data = new Uint8Array(base.data.length + pictures.length * layerBytes);
    data.set(base.data);
    const broken = [];
    for (let i = 0; i < pictures.length; i++) {
        const bytes = base64ToBytes(project.assets[pictures[i]].data);
        const at = base.data.length + i * layerBytes;
        try {
            const { context } = await drawSquare(win, new win.Blob([bytes], { type: 'image/png' }));
            data.set(imageLayer(context.getImageData(0, 0, IMAGE_SIZE, IMAGE_SIZE).data), at);
        } catch {
            broken.push(pictures[i]);
            data.fill(128, at, at + layerBytes);
        }
    }
    return {
        broken,
        textures: { width: base.width, height: base.height, layers: base.layers + pictures.length, data },
        materials: projectMaterials(project),
        models: Object.fromEntries(meshAssetIds(project).map((id) => [id, decodeMesh(project.assets[id].data)])),
    };
}
