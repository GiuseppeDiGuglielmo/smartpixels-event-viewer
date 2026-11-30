import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

/** Helpers shared by the 3D and barrel renderers. */

/**
 * Free GPU resources of a rebuilt group. Long-lived shared resources (the
 * pixel texture) are passed in `keep` and disposed only
 * in dispose(). ArrowHelper shares module-level geometries, so only its
 * materials are released.
 */
export function disposeTree(object, keep = new Set()) {
  object.traverse((child) => {
    const sharedGeometry = child.parent?.type === 'ArrowHelper';
    if (!sharedGeometry && child.geometry && !keep.has(child.geometry)) child.geometry.dispose();
    const materials = Array.isArray(child.material) ? child.material : child.material ? [child.material] : [];
    for (const material of materials) {
      if (material.map && !keep.has(material.map)) material.map.dispose();
      material.dispose?.();
    }
    if (child.isInstancedMesh) child.dispose(); // frees the instanceMatrix buffer
    if (child.isCSS2DObject) child.element.remove();
  });
}

export function makeLabel(text, className, center = [0, 1.25]) {
  const element = document.createElement('div');
  element.className = `scene-label ${className}`;
  element.textContent = text;
  const label = new CSS2DObject(element);
  label.center.set(center[0], center[1]);
  return label;
}
