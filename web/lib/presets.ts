import type { RowDraft } from "./types";

export interface Preset {
  id: string;
  name: string;
  blurb: string;
  rows: RowDraft[];
}

let seq = 0;
const id = (prefix: string) => `${prefix}-${seq++}`;

const option = (key: string, label: string) => ({ id: id("o"), key, label });

export const PRESETS: Preset[] = [
  {
    id: "rental",
    name: "Rental agreement",
    blurb: "5 rows · 8 questions",
    rows: [
      {
        id: id("r"),
        key: "lock_in",
        type: "noul",
        instruction:
          "Does this agreement lock the tenant in for a fixed minimum term before they can end it?",
        options: [],
        mode: "pick_one",
        levels: [],
      },
      {
        id: id("r"),
        key: "notice_period",
        type: "choice",
        instruction: "How much notice must the tenant give to end this agreement?",
        options: [
          option("none", "No notice period is stated"),
          option("under_30_days", "Less than 30 days"),
          option("thirty_to_sixty_days", "30 to 60 days"),
          option("over_sixty_days", "More than 60 days"),
          option("unclear", "Does not say, or contradicts itself"),
        ],
        mode: "pick_one",
        levels: [],
      },
      {
        id: id("r"),
        key: "termination_risk",
        type: "score",
        instruction: "How unfavourable are the termination terms for the tenant?",
        options: [],
        mode: "pick_one",
        levels: [
          "Neutral or favourable: the tenant can leave on ordinary notice",
          "Mild: a short notice period or a small fee",
          "Moderate: notice over 60 days, or a fee of about one month's rent",
          "Severe: forfeits the deposit or owes rent for the remaining term",
        ],
      },
      {
        id: id("r"),
        key: "deposit_cap",
        type: "noul",
        instruction: "Does the security deposit exceed two months' rent?",
        options: [],
        mode: "pick_one",
        levels: [],
      },
      {
        id: id("r"),
        key: "clauses_present",
        type: "choice",
        instruction: "Which of these clauses does the agreement contain?",
        options: [
          option("deposit", "Deposit clause"),
          option("lock_in", "Lock-in clause"),
          option("arbitration", "Arbitration clause"),
          option("pets", "Pets clause"),
        ],
        mode: "tick_all",
        levels: [],
      },
    ],
  },
  {
    id: "offer",
    name: "Job offer",
    blurb: "4 rows · 4 questions",
    rows: [
      {
        id: id("r"),
        key: "probation",
        type: "noul",
        instruction: "Does the offer include a probation period longer than three months?",
        options: [],
        mode: "pick_one",
        levels: [],
      },
      {
        id: id("r"),
        key: "notice_after_probation",
        type: "choice",
        instruction: "What notice must the employee give after probation?",
        options: [
          option("none", "No notice period is stated"),
          option("fifteen_days", "15 days"),
          option("thirty_days", "30 days"),
          option("sixty_days", "60 days"),
          option("ninety_days", "90 days or more"),
        ],
        mode: "pick_one",
        levels: [],
      },
      {
        id: id("r"),
        key: "non_compete",
        type: "score",
        instruction: "How restrictive is the non-compete clause?",
        options: [],
        mode: "pick_one",
        levels: [
          "None: the offer has no non-compete",
          "Narrow: a named list of competitors for a short period",
          "Broad: the whole industry for six to twelve months",
          "Severe: the whole industry for over a year, with a penalty",
        ],
      },
      {
        id: id("r"),
        key: "variable_pay",
        type: "noul",
        instruction: "Is the variable component stated as a percentage of fixed pay?",
        options: [],
        mode: "pick_one",
        levels: [],
      },
    ],
  },
  {
    id: "policy",
    name: "Insurance policy",
    blurb: "3 rows · 3 questions",
    rows: [
      {
        id: id("r"),
        key: "waiting_period",
        type: "choice",
        instruction: "What is the waiting period before pre-existing conditions are covered?",
        options: [
          option("none", "No waiting period"),
          option("thirty_days", "30 days"),
          option("one_year", "One year"),
          option("two_years", "Two years"),
          option("three_years", "Three years or more"),
        ],
        mode: "pick_one",
        levels: [],
      },
      {
        id: id("r"),
        key: "room_rent_limit",
        type: "noul",
        instruction: "Does the policy cap room rent at a percentage of sum insured?",
        options: [],
        mode: "pick_one",
        levels: [],
      },
      {
        id: id("r"),
        key: "claim_friction",
        type: "score",
        instruction: "How much friction does the claim process add for the policyholder?",
        options: [],
        mode: "pick_one",
        levels: [
          "Low: cashless at a wide network, no pre-authorisation",
          "Moderate: cashless at a narrow network",
          "High: reimbursement only, with a document checklist",
        ],
      },
    ],
  },
];

export function presetById(presetId: string) {
  return PRESETS.find((preset) => preset.id === presetId) ?? null;
}
