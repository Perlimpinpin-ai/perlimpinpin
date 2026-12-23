import test from "node:test";
import assert from "node:assert/strict";
import { achatPaye, creditsAdhesion, intentionAnnoncee, quantiteValide, urlCgv } from "../src/lib/go-credits-core.js";

// Règles des crédits de PerlimpinpinGo, sans base ni réseau.

test("quantité : entier de 1 à 100, rien d'autre", () => {
  assert.equal(quantiteValide("5"), 5);
  assert.equal(quantiteValide(100), 100);
  for (const v of ["0", "101", "-5", "2.5", "1e2", "", " ", null, undefined, {}, "5 000"]) assert.equal(quantiteValide(v), null, String(v));
});

test("CGV : https obligatoire, sinon l'achat reste fermé", () => {
  assert.equal(urlCgv({}), null);
  assert.equal(urlCgv({ GO_CGV_URL: "http://perlimpinpin.ai/cgv" }), null);
  assert.equal(urlCgv({ GO_CGV_URL: "https://perlimpinpin.ai/cgv" }), "https://perlimpinpin.ai/cgv");
});

test("adhésion : 1 crédit par euro encaissé, don ajouté non compté", () => {
  const order = {
    items: [{ id: 1, type: "Membership" }, { id: 2, type: "Donation" }],
    payments: [{ id: 9, state: "Authorized", amount: 2550, items: [{ id: 1, shareAmount: 550 }, { id: 2, shareAmount: 2000 }] }],
  };
  assert.deepEqual(creditsAdhesion(order), [{ cle: "adhesion:9", delta: 5 }]);
});

test("adhésion mensuelle : une ligne par paiement encaissé, pas pour les échéances à venir", () => {
  const order = {
    items: [{ id: 1, type: "Membership" }],
    payments: [
      { id: 1, state: "Authorized", amount: 200 },
      { id: 2, state: "Authorized", amount: 200 },
      { id: 3, state: "Pending", amount: 200 },
      { id: 4, state: "AuthorizedPreprod", amount: 200 },
    ],
  };
  assert.deepEqual(creditsAdhesion(order).map((l) => l.cle), ["adhesion:1", "adhesion:2"]);
  assert.equal(creditsAdhesion(order, { sandbox: true }).length, 3);
});

test("achat : payé seulement si le bon paiement, de la bonne association, couvre le montant", () => {
  const achat = { checkoutIntentId: 77, montantCentimes: 500 };
  const cfg = { organisation: "perlimpinpin" };
  const intention = (o = {}) => ({ id: 77, order: { organizationSlug: "Perlimpinpin", payments: [{ state: "Authorized", amount: 500 }], ...o } });
  assert.equal(achatPaye(intention(), achat, cfg), true);
  assert.equal(achatPaye({ id: 77 }, achat, cfg), false);
  assert.equal(achatPaye({ ...intention(), id: 78 }, achat, cfg), false);
  assert.equal(achatPaye(intention({ organizationSlug: "autre" }), achat, cfg), false);
  assert.equal(achatPaye(intention({ payments: [{ state: "Authorized", amount: 100 }] }), achat, cfg), false);
  assert.equal(achatPaye(intention({ payments: [{ state: "Pending", amount: 500 }] }), achat, cfg), false);
  assert.equal(achatPaye(intention({ payments: [{ state: "Authorized", amount: 500 }, { state: "Refunded", amount: 500 }] }), achat, cfg), false);
  assert.equal(achatPaye(intention({ payments: [{ state: "AuthorizedPreprod", amount: 500 }] }), achat, cfg), false);
});

test("notification : seul un paiement Checkout annonce une intention", () => {
  assert.equal(intentionAnnoncee({ eventType: "Order", data: { formType: "Checkout", checkoutIntentId: 24768 } }), 24768);
  assert.equal(intentionAnnoncee({ eventType: "Order", data: { formType: "Membership", checkoutIntentId: 1 } }), null);
  assert.equal(intentionAnnoncee({ eventType: "Payment", data: { order: { formType: "Checkout" } } }), null);
  assert.equal(intentionAnnoncee(null), null);
});
