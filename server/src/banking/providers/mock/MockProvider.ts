import crypto from "node:crypto";
import { BankProvider } from "../BankProvider.js";
import {
  CompletedAuth,
  Institution,
  NormalizedTransaction,
  StartAuthResult,
} from "../../types.js";

/**
 * Local-only provider that fakes a bank. It lets the /bank UI run end to end
 * before Enable Banking is configured. All data is synthetic.
 */
const INSTITUTION_NAMES = ["Demo Bank A", "Demo Bank B"];

interface Template {
  description: string;
  counterparty: string;
  amount: [number, number];
  /** day-of-month list, or "weekly" with weekday */
  days?: number[];
  weekday?: number;
}

const TEMPLATES: Template[] = [
  { description: "NOMINA EMPRESA DEMO SL", counterparty: "Empresa Demo SL", amount: [2100, 2100], days: [28] },
  { description: "RECIBO ALQUILER PISO", counterparty: "Inmobiliaria Demo", amount: [-850, -850], days: [1] },
  { description: "RECIBO SEGURO HOGAR", counterparty: "Aseguradora Demo", amount: [-32, -32], days: [5] },
  { description: "RECIBO LUZ COMPAÑIA ELECTRICA", counterparty: "Electrica Demo", amount: [-45, -80], days: [12] },
  { description: "COMPRA SUPERMERCADO EL PUENTE", counterparty: "Supermercado El Puente", amount: [-35, -95], weekday: 6 },
  { description: "COMPRA FARMACIA CENTRAL", counterparty: "Farmacia Central", amount: [-8, -25], days: [9, 23] },
  { description: "GASOLINERA RUTA 5", counterparty: "Gasolinera Ruta 5", amount: [-50, -70], days: [3, 18] },
  { description: "RESTAURANTE LA PLAZA", counterparty: "Restaurante La Plaza", amount: [-20, -60], weekday: 5 },
  { description: "PARKING CENTRO", counterparty: "Parking Centro", amount: [-3, -9], days: [7, 14, 21] },
  { description: "TRANSFERENCIA BIZUM AMIGO", counterparty: "Amigo Demo", amount: [10, 30], days: [15] },
];

function seeded(seed: string) {
  let i = 0;
  return () => {
    const h = crypto.createHash("sha256").update(`${seed}:${i++}`).digest();
    return h.readUInt32BE(0) / 0xffffffff;
  };
}

export class MockProvider implements BankProvider {
  readonly id = "mock";

  async listInstitutions(country: string): Promise<Institution[]> {
    return INSTITUTION_NAMES.map((name) => ({ name, country, maxConsentSeconds: 180 * 86400 }));
  }

  async startAuth({
    institution,
    redirectUrl,
    state,
  }: Parameters<BankProvider["startAuth"]>[0]): Promise<StartAuthResult> {
    const url = new URL(redirectUrl);
    url.searchParams.set("code", `mock:${institution.name}`);
    url.searchParams.set("state", state);
    return { url: url.toString() };
  }

  async completeAuth(code: string): Promise<CompletedAuth> {
    const institution = code.replace(/^mock:/, "") || "Demo Bank";
    const slug = institution.toLowerCase().replace(/\W+/g, "-");
    const validUntil = new Date(Date.now() + 180 * 86400 * 1000).toISOString();
    return {
      sessionId: `mock-session-${slug}-${Date.now()}`,
      validUntil,
      accounts: [
        {
          id: `mock-${slug}-current`,
          // Stays the same across sessions, like Enable Banking's identification_hash.
          matchKey: `mock-hash-${slug}-current`,
          name: `${institution} · Cuenta corriente`,
          ibanMasked: "•••• 0001",
          currency: "EUR",
          institution,
        },
      ],
    };
  }

  async fetchTransactions(
    accountId: string,
    dateFrom: string,
    _psu?: unknown,
    localAccountId = accountId
  ): Promise<NormalizedTransaction[]> {
    const out: NormalizedTransaction[] = [];
    const start = new Date(`${dateFrom}T00:00:00Z`);
    const today = new Date();
    for (
      let d = new Date(start);
      d <= today;
      d.setUTCDate(d.getUTCDate() + 1)
    ) {
      const date = d.toISOString().slice(0, 10);
      TEMPLATES.forEach((t, idx) => {
        const hit = t.days
          ? t.days.includes(d.getUTCDate())
          : d.getUTCDay() === t.weekday;
        if (!hit) return;
        const rnd = seeded(`${accountId}:${date}:${idx}`);
        const [min, max] = t.amount;
        const amount = Math.round((min + (max - min) * rnd()) * 100) / 100;
        out.push({
          externalId: `mock:${date}:${idx}`,
          accountId: localAccountId,
          bookingDate: date,
          amount,
          currency: "EUR",
          description: t.description,
          counterparty: t.counterparty,
          status: "booked",
        });
      });
    }
    return out;
  }

  async revoke(_sessionId?: string): Promise<void> {}
}
