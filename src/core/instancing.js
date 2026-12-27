// Instanciado de modelos glTF por bloques espaciales (compartido por los escenarios).
import * as THREE from 'three';

/**
 * Copia de la geometría con la matriz aplicada. Los modelos vienen comprimidos en enteros normalizados, donde solo
 * caben valores de −1 a 1: se pasan antes a decimales, o lo que salga de ese rango se desborda y estira los triángulos.
 */
export function geometriaEnSitio(geometry, matrix) {
  const g = geometry.clone();
  for (const k of ['position', 'normal', 'tangent']) {
    const a = g.attributes[k];
    if (!a || a.array instanceof Float32Array) continue;
    const n = a.itemSize, f = new Float32Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < n; j++) f[i * n + j] = a.getComponent(i, j);
    g.setAttribute(k, new THREE.BufferAttribute(f, n));
  }
  return g.applyMatrix4(matrix);
}

/**
 * Instancia las mallas de un glTF según una lista de transformaciones, en bloques espaciales
 * (cada bloque es un InstancedMesh con su propia esfera envolvente → recorte por frustum y distancia).
 */
export function instanceGltf(gltfScene, items, { cast = true, receive = true, chunk = 60, maxDist = Infinity } = {}) {
  const meshes = [];
  gltfScene.updateMatrixWorld(true);
  gltfScene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const group = new THREE.Group();
  group.userData.maxDist = maxDist;
  const buckets = new Map();
  for (const it of items) {
    const mi = it.mesh ?? 0;
    const k = `${mi}:${Math.floor(it.pos.x / chunk)}:${Math.floor(it.pos.z / chunk)}`;
    if (!buckets.has(k)) buckets.set(k, { mi, list: [] });
    buckets.get(k).list.push(it);
  }
  const geos = meshes.map((src) => geometriaEnSitio(src.geometry, src.matrixWorld));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
  for (const { mi, list } of buckets.values()) {
    const src = meshes[mi % meshes.length];
    const im = new THREE.InstancedMesh(geos[mi % meshes.length], src.material, list.length);
    list.forEach((it, i) => {
      q.setFromEuler(e.set(it.tilt?.[0] ?? 0, it.rot ?? 0, it.tilt?.[1] ?? 0));
      m.compose(it.pos, q, sc.setScalar(it.scale ?? 1));
      im.setMatrixAt(i, m);
      if (it.color) im.setColorAt(i, it.color);
    });
    im.castShadow = cast; im.receiveShadow = receive;
    im.computeBoundingSphere();
    im.userData.full = list.length;
    group.add(im);
  }
  return group;
}

/** Oculta los bloques lejanos de un grupo creado con instanceGltf. */
export function cullGroup(group, camPos, fraction = 1) {
  const md = group.userData.maxDist;
  for (const im of group.children) {
    const c = im.boundingSphere.center;
    const d = Math.hypot(c.x - camPos.x, c.z - camPos.z) - im.boundingSphere.radius;
    im.visible = d < md;
    im.count = Math.max(1, Math.floor(im.userData.full * fraction));
  }
}
