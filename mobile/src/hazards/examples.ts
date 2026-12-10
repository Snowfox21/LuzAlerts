/**
 * Ilustraciones de ejemplo de avería (no son fotos reales). Hay dos por escena y
 * en cada arranque de la app se elige una al azar; durante la sesión es siempre
 * la misma. Los archivos ya vienen recortados alrededor de lo importante (la
 * chispa del cable en el piso, el tronco del árbol), porque Image no tiene
 * object-position:
 * - ejemplo-*.jpg, 3:2, para las miniaturas y el ejemplo de la cámara;
 * - banner-cable-*.jpg, 3:1, para las franjas anchas (onboarding, novedades).
 */
const CABLE = [require('../../assets/averia/ejemplo-cable-1.jpg'), require('../../assets/averia/ejemplo-cable-2.jpg')];
const CABLE_BANNER = [require('../../assets/averia/banner-cable-1.jpg'), require('../../assets/averia/banner-cable-2.jpg')];
const TREE = [require('../../assets/averia/ejemplo-arbol-1.jpg'), require('../../assets/averia/ejemplo-arbol-2.jpg')];

const cableIndex = Math.floor(Math.random() * CABLE.length);
const treeIndex = Math.floor(Math.random() * TREE.length);

export const EXAMPLES = { cable: CABLE[cableIndex], tree: TREE[treeIndex] };
/** La misma escena que EXAMPLES.cable, en formato ancho. */
export const CABLE_BANNER_IMAGE = CABLE_BANNER[cableIndex];
