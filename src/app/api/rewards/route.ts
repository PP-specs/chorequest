import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError } from "@/lib/economy";
import type { Reward } from "@/db/types";

export async function POST(req: Request) {
  try {
    const ctx = await requireParent();
    const db = await getDb();
    const body = await req.json();

    const title = String(body.title || "").trim();
    const description = String(body.description || "").trim();
    const icon = String(body.icon || "🎁").trim();
    const type = body.type === "CASH_OUT" ? "CASH_OUT" : "ITEM_OR_PRIVILEGE";
    const creditCost = Number(body.credit_cost);
    const stock =
      body.stock === null || body.stock === undefined || body.stock === ""
        ? null
        : Number(body.stock);

    if (!title) throw new EconomyError("Reward title is required", 400);
    if (!Number.isInteger(creditCost) || creditCost <= 0) {
      throw new EconomyError("Credit cost must be a positive integer", 400);
    }
    if (stock !== null && (!Number.isInteger(stock) || stock < 0)) {
      throw new EconomyError("Stock must be empty or a non-negative integer", 400);
    }

    const res = await db.run(
      `INSERT INTO rewards (household_id, title, description, icon, type, credit_cost, stock)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ctx.household.id,
      title,
      description,
      icon,
      type,
      creditCost,
      stock
    );

    const reward = (await db.get<Reward>(
      "SELECT * FROM rewards WHERE id = ?",
      res.lastInsertRowid
    ))!;

    return NextResponse.json({ reward }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
