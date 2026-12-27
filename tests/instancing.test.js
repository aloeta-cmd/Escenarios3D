import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { geometriaEnSitio, instanceGltf } from '../src/core/instancing.js';

/** Triángulo en enteros de 16 bits normalizados, como los modelos comprimidos del repo. */
const modelo = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Int16Array([-32767, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array([0, 0, 127, 0, 0, 127, 0, 0, 127]), 3, true));
  return g;
};

describe('colocar modelos comprimidos', () => {
  it('conserva la posición aunque salga del rango de −1 a 1', () => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(1.007, 0, -4), new THREE.Quaternion(), new THREE.Vector3(0.5, 0.5, 0.5));
    const p = geometriaEnSitio(modelo(), m).attributes.position;
    expect(p.getX(0)).toBeCloseTo(0.507, 4); expect(p.getX(1)).toBeCloseTo(1.507, 4); expect(p.getY(2)).toBeCloseTo(0.5, 4); expect(p.getZ(1)).toBeCloseTo(-4, 4);
  });
  it('no toca la geometría original', () => {
    const g = modelo(); geometriaEnSitio(g, new THREE.Matrix4().makeTranslation(3, 0, 0));
    expect(g.attributes.position.array).toBeInstanceOf(Int16Array); expect(g.attributes.position.getX(1)).toBeCloseTo(1, 4);
  });
  it('instanceGltf coloca bien un nodo desplazado', () => {
    const o = new THREE.Mesh(modelo(), new THREE.MeshBasicMaterial()); o.position.x = 2;
    const im = instanceGltf(new THREE.Group().add(o), [{ pos: new THREE.Vector3() }]).children[0];
    im.geometry.computeBoundingBox(); expect(im.geometry.boundingBox.min.x).toBeCloseTo(1, 4); expect(im.geometry.boundingBox.max.x).toBeCloseTo(3, 4);
  });
});
