export interface GoalData {
  name: string;
  target: number;
  /** YYYY-MM-DD */
  targetDate: string | null;
  /** One of the two at most. */
  linkedAccountId: string | null;
  linkedHoldingId: string | null;
}
export interface ContributionView {
  id: string;
  date: string;
  /** Negative = taken out. */
  amount: number;
}
export interface GoalView extends GoalData {
  id: string;
  /** Newest first. */
  contributions: ContributionView[];
}

/** Persistence boundary of goals. Every method is scoped by householdId (first argument). */
export abstract class GoalsRepository {
  /** Oldest first. */
  abstract list(householdId: string): Promise<GoalView[]>;
  /** Returns the id. */
  abstract create(householdId: string, data: GoalData): Promise<string>;
  /** False when it is not in this household. */
  abstract update(
    householdId: string,
    id: string,
    data: GoalData,
  ): Promise<boolean>;
  abstract delete(householdId: string, id: string): Promise<boolean>;
  /** The goal must be the household's. */
  abstract addContribution(
    householdId: string,
    goalId: string,
    data: Omit<ContributionView, 'id'>,
  ): Promise<void>;
  /** The goal it belonged to, or null. */
  abstract deleteContribution(
    householdId: string,
    id: string,
  ): Promise<string | null>;
}
