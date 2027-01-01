// Track async read ownership without caching a clinical response.
export function createLatestRequest() {
  let revision = 0;
  return {
    begin: () => ++revision,
    invalidate: () => { revision++; },
    isCurrent: (request: number) => revision === request,
  };
}

// Synchronous guard: React state alone cannot stop two submit events in one turn.
export function createSubmissionGuard() {
  let pending = false;
  return {
    enter() { if (pending) return false; pending = true; return true; },
    leave() { pending = false; },
    isPending() { return pending; },
  };
}

export type DuplicateReview = {
  registrationKey: string;
  candidateCode: string;
  confirmed: boolean;
};

// A confirmation belongs only to the exact screening form reviewed by site staff.
export function canConfirmDifferentParticipant(review: DuplicateReview | null, registrationKey: string) {
  return !!review && review.registrationKey === registrationKey && review.confirmed === true;
}
