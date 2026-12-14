import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError } from "@/lib/economy";
import type { Reward } from "@/db/types";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const rewardId = Number(id);
    const db = await getDb();

    const existing = await db.get<Reward>(
      "SELECT * FROM rewards WHERE id = ? AND household_id = ?",
      rewardId,
      ctx.household.id
    );

    if (!existing) throw new EconomyError("Reward not found", 404);

    const body = await req.json();
    const title =
      body.title !== undefined ? String(body.title).trim() : existing.title;
    const description =
      body.description !== undefined
        ? String(body.description).trim()
        : existing.description;
    const icon =
      body.icon !== undefined ? String(body.icon).trim() : existing.icon;
    const type =
      body.type === "CASH_OUT" || body.type === "ITEM_OR_PRIVILEGE"
        ? body.type
        : existing.type;
    const creditCost =
      body.credit_cost !== undefined
        ? Number(body.credit_cost)
        : existing.credit_cost;
    const stock =
      body.stock === undefined
        ? existing.stock
        : body.stock === null || body.stock === ""
          ? null
          : Number(body.stock);

    if (!title) throw new EconomyError("Reward title is required", 400);
    if (!Number.isInteger(creditCost) || creditCost <= 0) {
      throw new EconomyError("Credit cost must be a positive integer", 400);
    }
    if (stock !== null && (!Number.isInteger(stock) || stock < 0)) {
      throw new EconomyError("Stock must be empty or non-negative integer", 400);
    }

    await db.run(
      `UPDATE rewards
       SET title = ?, description = ?, icon = ?, type = ?, credit_cost = ?, stock = ?
       WHERE id = ? AND household_id = ?`,
      title,
      description,
      icon,
      type,
      creditCost,
      stock,
      rewardId,
      ctx.household.id
    );

    const reward = (await db.get<Reward>(
      "SELECT * FROM rewards WHERE id = ?",
      rewardId
    ))!;

    return NextResponse.json({ reward });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const rewardId = Number(id);
    const db = await getDb();

    const res = await db.run(
      "UPDATE rewards SET is_active = 0 WHERE id = ? AND household_id = ?",
      rewardId,
      ctx.household.id
    );

    if (res.rowsAffected === 0) throw new EconomyError("Reward not found", 404);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
