// Carga de modelos compartida por los escenarios: un .glb por modelo con geometría
// comprimida con meshopt (ver scripts/optimize-models.mjs) y texturas WebP incrustadas.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const MODELS = import.meta.env.BASE_URL + 'assets/models/';

/**
 * Devuelve loadModel(nombre) → Promise<THREE.Group | null>. Un modelo que falla no rompe la escena:
 * se avisa en consola y la escena sigue sin él.
 */
export function createModelLoader(manager) {
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
  return (name) => new Promise((resolve) => loader.load(`${MODELS}${name}/${name}.glb`, (g) => resolve(g.scene), undefined, (e) => {
    console.warn('No se pudo cargar el modelo', name, e?.message ?? e);
    resolve(null);
  }));
}
