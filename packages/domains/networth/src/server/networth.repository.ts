import type { HoldingKind } from '../shared/index.js';

export interface ValuationView {
  /** YYYY-MM-DD */
  date: string;
  value: number;
}
export interface HoldingView {
  id: string;
  kind: HoldingKind;
  name: string;
  closedOn: string | null;
  /** Newest first. */
  valuations: ValuationView[];
}
export type HoldingData = Pick<HoldingView, 'kind' | 'name'>;

/** Persistence boundary of net worth. Every method is scoped by householdId (first argument). */
export abstract class NetWorthRepository {
  /** Oldest first. */
  abstract list(householdId: string): Promise<HoldingView[]>;
  /** With its first valuation, all or nothing. Returns the id. */
  abstract create(
    householdId: string,
    data: HoldingData,
    first: ValuationView,
  ): Promise<string>;
  /** False when it is not in this household. */
  abstract update(
    householdId: string,
    id: string,
    patch: Partial<HoldingData> & { closedOn?: string | null },
  ): Promise<boolean>;
  abstract delete(householdId: string, id: string): Promise<boolean>;
  /** A second value for the same day replaces the first. The holding must be the household's. */
  abstract saveValuation(
    householdId: string,
    holdingId: string,
    valuation: ValuationView,
  ): Promise<void>;
  abstract deleteValuation(
    householdId: string,
    holdingId: string,
    date: string,
  ): Promise<boolean>;
}
