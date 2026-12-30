export interface BudgetView {
  categoryId: string;
  month: string;
  planned: number;
}

export abstract class BudgetingRepository {
  abstract upsert(
    householdId: string,
    categoryId: string,
    month: string,
    planned: number,
  ): Promise<BudgetView>;
  abstract list(householdId: string, month: string): Promise<BudgetView[]>;
  /** Every month's budget of one category. Joins the caller's transaction. */
  abstract deleteByCategory(
    householdId: string,
    categoryId: string,
  ): Promise<void>;
}
