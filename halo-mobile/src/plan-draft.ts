import type { JourneyStop } from './components/PlacePicker';
import type { TravelMode } from './saved-journeys';

export type PlanDraft = {
  tripId?: string;
  circleId?: string;
  mode: TravelMode;
  plate: string;
  selectedCircle: string;
  selectedMemberIds?: number[];
  extraRecipientIds?: number[];
  shareRoute: boolean;
  grace: number;
  eta: number;
  from: JourneyStop | null;
  to: JourneyStop | null;
};

let drafts = new Map<string, PlanDraft>();
let pendingReturnKey: string | null = null;

export function savePlanDraft(key: string, draft: PlanDraft) {
  drafts.set(key, draft);
}

export function readPlanDraft(key: string): PlanDraft | undefined {
  return drafts.get(key);
}

export function clearPlanDraft(key: string) {
  drafts.delete(key);
  if (pendingReturnKey === key) pendingReturnKey = null;
}

export function setPlanReturnTarget(key: string) {
  pendingReturnKey = key;
}

export function getPlanReturnTarget(): { key: string; draft: PlanDraft } | null {
  if (!pendingReturnKey) return null;
  const draft = drafts.get(pendingReturnKey);
  if (!draft) {
    pendingReturnKey = null;
    return null;
  }
  return { key: pendingReturnKey, draft };
}

export function clearPlanReturnTarget() {
  pendingReturnKey = null;
}
