import { test } from "node:test";
import assert from "node:assert/strict";
import { attributionObligatoire, creditImageTheme, creditPhotoCandidat, licenceConnue, lienLicence, lireCredits, MENTION_CREDITS, publicationsCredits, SOURCE_INCONNUE, texteCredits } from "../src/lib/credits-photos.js";
import { choisirIllustration } from "../src/lib/illustrations.js";
import { TEXTES_FIN } from "../src/lib/mise-en-page-carrousel.js";

const commons = { slug: "x", n: 1, auteur: "Jean Photo", licence: "CC BY-SA 4.0", lien: "https://commons.wikimedia.org/wiki/File:1.jpg", modification: "photo modifiée : détourage, noir et blanc" };
const theme = { fichier: "illustrations/sante/hopital.jpg", theme: "sante", motsCles: ["hopital"], source: "Wikimedia Commons", auteur: "Olybrius", licence: "CC BY-SA 3.0", lien: "https://commons.wikimedia.org/wiki/File:H.jpg" };

test("mention de la slide de fin et liens de licence", () => {
  assert.equal(MENTION_CREDITS, "Crédits photos : perlimpinpin.ai/credits-photos");
  assert.equal(TEXTES_FIN.credits, MENTION_CREDITS);
  assert.equal(lienLicence("CC BY-SA 3.0"), "https://creativecommons.org/licenses/by-sa/3.0/deed.fr");
  assert.equal(lienLicence("CC BY 2.0"), "https://creativecommons.org/licenses/by/2.0/deed.fr");
  assert.equal(lienLicence("CC0"), "https://creativecommons.org/publicdomain/zero/1.0/deed.fr");
  assert.equal(lienLicence("Licence Pexels"), null);
  assert.equal(attributionObligatoire("CC BY-SA 4.0"), true);
  assert.equal(attributionObligatoire("CC0"), false);
});

test("licence connue : renseignée, et auteur connu si la licence impose une attribution", () => {
  assert.equal(licenceConnue(theme), true);
  assert.equal(licenceConnue({ ...theme, licence: "" }), false);
  assert.equal(licenceConnue({ ...theme, licence: "à compléter" }), false);
  assert.equal(licenceConnue({ ...theme, auteur: "" }), false, "CC BY-SA sans auteur");
  assert.equal(licenceConnue({ ...theme, licence: "CC0", auteur: "" }), true);
  assert.equal(licenceConnue({ ...theme, licence: "Licence Pexels", source: "Pexels" }), true);
});

test("credits.txt : écrit puis relu (Commons, image de thème, photo déposée à compléter)", () => {
  const deposee = { slug: "x", n: 2, deposee: true, credit: "à compléter", source: "à compléter" };
  const texte = texteCredits({ entete: "Carrousel Perlimpinpin · X · Titre", entrees: [creditPhotoCandidat(commons), creditImageTheme(theme), { ...creditPhotoCandidat(deposee), role: "Photo de Y" }] });
  assert.match(texte, /^Carrousel Perlimpinpin · X · Titre\n\nPhoto du candidat\n  Auteur : Jean Photo\n  Licence : CC BY-SA 4\.0\n  Texte de la licence : https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/deed\.fr\n  Source : Wikimedia Commons\n  Lien : https:\/\/commons\.wikimedia\.org\/wiki\/File:1\.jpg\n  Modifiée : détourage, noir et blanc\n\nImage de thème\n/);
  assert.match(texte, /Photo de Y\n  Modifiée : détourage, noir et blanc\n  Source de la photo inconnue$/);
  const { entete, entrees } = lireCredits(texte.replace(/\n/g, "\r\n"));
  assert.equal(entete, "Carrousel Perlimpinpin · X · Titre");
  assert.equal(entrees.length, 3);
  assert.deepEqual(entrees[0], { role: "Photo du candidat", connue: true, auteur: "Jean Photo", licence: "CC BY-SA 4.0", lienLicence: "https://creativecommons.org/licenses/by-sa/4.0/deed.fr", source: "Wikimedia Commons", lien: "https://commons.wikimedia.org/wiki/File:1.jpg", modification: "détourage, noir et blanc" });
  assert.equal(entrees[1].modification, "teinte jaune et trame");
  assert.equal(entrees[2].connue, false);
  assert.equal(entrees[2].credit, undefined);
  // Ancien credits.txt (lignes « Photo : … ») : une entrée par ligne.
  assert.deepEqual(lireCredits("En-tête\n\nPhoto : A, CC BY 2.0, Wikimedia Commons https://x").entrees, [{ role: "Photo", credit: "A, CC BY 2.0, Wikimedia Commons https://x", connue: true }]);
  assert.equal(SOURCE_INCONNUE, "Source de la photo inconnue");
});

test("page /credits-photos : carrousels publiés, le plus récent d'abord, images relues", () => {
  const credits = texteCredits({ entete: "E", entrees: [creditPhotoCandidat(commons)] });
  const liste = publicationsCredits([
    { id: "a", titre: "Ancien", candidat: "X", format: "une mesure", publieLe: new Date("2026-11-01T09:00:00Z"), credits },
    { id: "b", titre: null, candidat: "Y", format: "programme", publieLe: null, jourParis: new Date("2026-12-01"), credits: null },
  ]);
  assert.deepEqual(liste.map((p) => p.id), ["b", "a"]);
  assert.equal(liste[0].titre, "Y");
  assert.deepEqual(liste[0].images, []);
  assert.equal(liste[1].images[0].auteur, "Jean Photo");
});

test("remplissage automatique : une image de licence inconnue n'est jamais tirée ; sinon couverture sans image de thème", () => {
  const inconnue = { ...theme, fichier: "illustrations/sante/inconnue.jpg", licence: "" };
  const permises = [inconnue, theme].filter(licenceConnue);
  for (let i = 0; i < 20; i++) assert.equal(choisirIllustration({ theme: "sante", motsCles: ["hopital"], alea: i / 20, liste: permises }).illustration.fichier, theme.fichier);
  const aucune = choisirIllustration({ theme: "sante", motsCles: ["hopital"], liste: [inconnue].filter(licenceConnue) });
  assert.equal(aucune.illustration, null);
});
