import { createKinetraBundle } from "../animations/kinetra-runtime.js";
import { serializeAuthoringProject } from "./project-model.js";

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("No se pudo incrustar un recurso"));
    reader.readAsDataURL(blob);
  });
}

export async function portableAuthoringProject(project) {
  const portable = serializeAuthoringProject(project);
  const knownAssets = new Map(portable.assets.map((asset) => [asset.id, asset]));
  const inMemoryAssets = new Map((project.assets || []).map((asset) => [asset.id, asset]));
  const assetIds = new Set(
    portable.parts.flatMap((layer) => [layer.assetId, ...(layer.variants || []).map((variant) => variant.assetId)])
  );

  for (const id of assetIds) {
    const existing = knownAssets.get(id);
    if (existing?.src?.startsWith("data:")) continue;
    const inMemory = inMemoryAssets.get(id);
    const source = inMemory?.blob || inMemory?.src || existing?.src;
    if (!source) throw new Error(`No se encontró el recurso ${id}`);
    let blob;
    if (source instanceof Blob) {
      blob = source;
    } else {
      const response = await fetch(source);
      if (!response.ok) throw new Error(`No se pudo leer el recurso ${id}`);
      blob = await response.blob();
    }
    const asset = {
      ...existing,
      id,
      name: existing?.name || `${id}.png`,
      type: blob.type || existing?.type || "image/png",
      size: blob.size,
      src: await blobToDataUrl(blob)
    };
    if (existing) Object.assign(existing, asset);
    else portable.assets.push(asset);
  }
  // Blobs belong to the restored editor session, not the portable JSON.
  for (const asset of portable.assets) delete asset.blob;
  for (const layer of portable.parts) layer.source = "asset";
  return portable;
}

export async function exportPortableBundle(project) {
  return createKinetraBundle(await portableAuthoringProject(project));
}

export function downloadJson(name, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
