import type { DbExecutor } from "@/db";

export interface StarterQuestTemplate {
  title: string;
  description: string;
  icon: string;
  category: "HABIT" | "CHORE";
  credit_reward: number;
  verification_mode: "AUTO_TRUST" | "PARENT_APPROVAL";
  scope: "PERSONAL" | "HOUSEHOLD_SHARED";
  cadence: "DAILY" | "WEEKLY" | "ONE_TIME";
  max_per_period: number;
}

export const STARTER_QUESTS: StarterQuestTemplate[] = [
  {
    title: "Brush Teeth (Morning & Night)",
    description: "Brush for 2 minutes — log once in the morning and once before bed.",
    icon: "🦷",
    category: "HABIT",
    credit_reward: 10,
    verification_mode: "AUTO_TRUST",
    scope: "PERSONAL",
    cadence: "DAILY",
    max_per_period: 2,
  },
  {
    title: "Daily Bath / Shower",
    description: "Stay fresh and clean every day.",
    icon: "🛁",
    category: "HABIT",
    credit_reward: 15,
    verification_mode: "AUTO_TRUST",
    scope: "PERSONAL",
    cadence: "DAILY",
    max_per_period: 1,
  },
  {
    title: "Join Classes on Time",
    description: "Be seated and ready before class starts.",
    icon: "🎒",
    category: "HABIT",
    credit_reward: 20,
    verification_mode: "PARENT_APPROVAL",
    scope: "PERSONAL",
    cadence: "DAILY",
    max_per_period: 1,
  },
  {
    title: "Fill Water Bottles",
    description: "Fill and put all family drinking bottles in the fridge/rack.",
    icon: "💧",
    category: "CHORE",
    credit_reward: 20,
    verification_mode: "AUTO_TRUST",
    scope: "HOUSEHOLD_SHARED",
    cadence: "DAILY",
    max_per_period: 3,
  },
  {
    title: "Water the Plants",
    description: "Water balcony and indoor plants without overwatering.",
    icon: "🪴",
    category: "CHORE",
    credit_reward: 25,
    verification_mode: "PARENT_APPROVAL",
    scope: "HOUSEHOLD_SHARED",
    cadence: "DAILY",
    max_per_period: 1,
  },
  {
    title: "Hang Wet Clothes",
    description: "Hang laundry neatly on the drying rack with clips.",
    icon: "👕",
    category: "CHORE",
    credit_reward: 30,
    verification_mode: "PARENT_APPROVAL",
    scope: "HOUSEHOLD_SHARED",
    cadence: "DAILY",
    max_per_period: 1,
  },
];

export const STARTER_REWARDS = [
  {
    title: "30 Mins Extra Screen Time",
    description: "Extra gaming, tablet, or TV time after homework.",
    icon: "🎮",
    type: "ITEM_OR_PRIVILEGE" as const,
    credit_cost: 60,
    stock: null,
  },
  {
    title: "Pick Dinner / Special Treat",
    description: "Choose tonight's dessert or favourite snack.",
    icon: "🍕",
    type: "ITEM_OR_PRIVILEGE" as const,
    credit_cost: 120,
    stock: null,
  },
  {
    title: "New Book or Small Toy",
    description: "Pick a storybook or small toy on the weekend trip.",
    icon: "🎁",
    type: "ITEM_OR_PRIVILEGE" as const,
    credit_cost: 300,
    stock: null,
  },
  {
    title: "Cash Out to Real Money",
    description: "Convert your earned credits into real pocket money!",
    icon: "💵",
    type: "CASH_OUT" as const,
    credit_cost: 100,
    stock: null,
  },
];

export async function seedStarterData(
  db: DbExecutor,
  householdId: number
): Promise<void> {
  const questSql = `
    INSERT INTO quests (
      household_id, title, description, icon, category,
      credit_reward, verification_mode, scope, cadence, max_per_period
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  for (const q of STARTER_QUESTS) {
    await db.run(
      questSql,
      householdId,
      q.title,
      q.description,
      q.icon,
      q.category,
      q.credit_reward,
      q.verification_mode,
      q.scope,
      q.cadence,
      q.max_per_period
    );
  }

  const rewardSql = `
    INSERT INTO rewards (
      household_id, title, description, icon, type, credit_cost, stock
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `;

  for (const r of STARTER_REWARDS) {
    await db.run(
      rewardSql,
      householdId,
      r.title,
      r.description,
      r.icon,
      r.type,
      r.credit_cost,
      r.stock
    );
  }
}
