import test from "node:test";
import assert from "node:assert/strict";
import { enregistrerBrouillon, reprendreBrouillon } from "../src/lib/live-brouillon.js";

function faux() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}
const SAISIE = { declaration: "Baisser la TVA à 5,5 %", mode: "approfondie", candidatId: "3", sourceUrl: "", urlValue: "" };

test("brouillon : retrouvé une fois après la connexion, puis effacé", () => {
  const stockage = faux();
  enregistrerBrouillon(SAISIE, { stockage, maintenant: 1000 });
  assert.deepEqual(reprendreBrouillon({ stockage, maintenant: 2000 }), SAISIE);
  assert.equal(reprendreBrouillon({ stockage, maintenant: 2000 }), null);
});

test("brouillon : périmé après une heure", () => {
  const stockage = faux();
  enregistrerBrouillon(SAISIE, { stockage, maintenant: 0 });
  assert.equal(reprendreBrouillon({ stockage, maintenant: 60 * 60 * 1000 + 1 }), null);
});

test("brouillon : contenu illisible ou stockage bloqué, jamais d'erreur", () => {
  const stockage = faux();
  stockage.setItem("live_brouillon", "{pas du json");
  assert.equal(reprendreBrouillon({ stockage }), null);
  const bloque = { getItem() { throw new Error("bloqué"); }, setItem() { throw new Error("bloqué"); } };
  enregistrerBrouillon(SAISIE, { stockage: bloque });
  assert.equal(reprendreBrouillon({ stockage: bloque }), null);
  assert.equal(reprendreBrouillon({ stockage: null }), null);
});
