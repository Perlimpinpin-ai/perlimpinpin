// Crédits PerlimpinpinGo des adhésions payées AVANT la mise en place des crédits.
// À lancer une fois ; peut être relancé sans risque (jamais compté deux fois).
//
//   node scripts/crediter-adhesions.js --depuis 2026-05-25              → simulation
//   node scripts/crediter-adhesions.js --depuis 2026-05-25 --appliquer  → écrit, après « oui »
import "dotenv/config";
import { parseArgs } from "node:util";
import { PrismaClient } from "../src/generated/prisma/client.ts";
import { PrismaNeon } from "@prisma/adapter-neon";
import { neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { crediterAdhesion } from "../src/lib/go-credits.js";
import { listMembershipOrders } from "../src/lib/helloasso.js";
import { lireConfigHelloasso, masquerEmail } from "../src/lib/helloasso-core.js";
import { confirmerEcriture, hoteDe } from "./lib/garde-fou-base.js";

neonConfig.webSocketConstructor = ws;

function fail(message) {
  console.error(`Erreur : ${message}`);
  process.exit(1);
}

const { values } = parseArgs({
  options: { depuis: { type: "string" }, appliquer: { type: "boolean", default: false } },
  strict: true,
});
if (!/^\d{4}-\d{2}-\d{2}$/.test(values.depuis ?? "")) fail("indiquez --depuis AAAA-MM-JJ.");
const from = new Date(`${values.depuis}T00:00:00Z`);
if (Number.isNaN(from.getTime())) fail("date invalide.");
const config = lireConfigHelloasso();
if (!config) fail("variables HELLOASSO_* absentes ou incomplètes (voir .env.example).");
const host = hoteDe(process.env.DATABASE_URL);
if (!host) fail("DATABASE_URL absente ou illisible.");

const commandes = await listMembershipOrders(config, { from }).catch((error) => fail(error.message));
const prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString: process.env.DATABASE_URL }) });
try {
  let total = 0;
  for (const order of commandes) {
    const credits = await crediterAdhesion(prisma, order, config, { simulation: true });
    if (credits === 0) continue;
    total += credits;
    console.log(`  + commande ${order.id} (${masquerEmail(order.payer?.email)}) : ${credits} crédit(s)`);
  }
  console.log(`\n${commandes.length} adhésion(s) lue(s), ${total} crédit(s) à ajouter. Base : ${host}`);
  if (!values.appliquer) console.log("Simulation : rien n'a été écrit. Relancez avec --appliquer.");
  else if (total === 0) console.log("Rien à ajouter.");
  else if (!(await confirmerEcriture({ host, question: `Ajouter ${total} crédit(s) dans cette base ?` }))) console.log("Annulé : rien n'a été écrit.");
  else {
    let ajoutes = 0;
    for (const order of commandes) ajoutes += await crediterAdhesion(prisma, order, config);
    console.log(`${ajoutes} crédit(s) ajouté(s).`);
  }
} finally {
  await prisma.$disconnect();
}
