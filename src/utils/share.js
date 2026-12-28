// Share Case — a field officer's visit done by a registered third person. The officer stays the owner.

/** Shared and not submitted yet. */
export const isShareOpen = (leg) => !!leg.share && leg.status !== 'SUBMITTED';

/** The third person has not started in time, so Admin should reassign it. */
export const isShareLate = (leg, now = Date.now()) => isShareOpen(leg) && !!leg.share.actionBy && new Date(leg.share.actionBy).getTime() < now;

/** Name of the third person who did the visit, or ''. */
export const doneByThird = (leg) => (leg.status === 'SUBMITTED' && leg.completedBy?.role === 'THIRD_PERSON' ? leg.completedBy.name : '');
