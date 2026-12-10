/** Pipeline vocabulary shared by every view. Mirrors server/src/services/pipelineService.js. */

export const PIPELINE = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED'];
export const STAGES = [...PIPELINE, 'REJECTED'];
export const ACTIVE_STAGES = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER'];

export const STAGE_LABEL = {
  APPLIED: 'Applied',
  SCREENING: 'Screening',
  INTERVIEW: 'Interview',
  OFFER: 'Offer',
  HIRED: 'Hired',
  REJECTED: 'Rejected',
};

// Badge styling. Colour is never the only signal: every badge also shows its label.
export const STAGE_STYLE = {
  APPLIED: { badge: 'bg-zinc-100 text-zinc-700 ring-zinc-300', dot: 'bg-zinc-400', bar: 'bg-zinc-400' },
  SCREENING: { badge: 'bg-sky-50 text-sky-800 ring-sky-200', dot: 'bg-sky-500', bar: 'bg-sky-500' },
  INTERVIEW: { badge: 'bg-violet-50 text-violet-800 ring-violet-200', dot: 'bg-violet-500', bar: 'bg-violet-500' },
  OFFER: { badge: 'bg-amber-50 text-amber-800 ring-amber-200', dot: 'bg-amber-500', bar: 'bg-amber-500' },
  HIRED: { badge: 'bg-emerald-50 text-emerald-800 ring-emerald-200', dot: 'bg-emerald-500', bar: 'bg-emerald-500' },
  REJECTED: { badge: 'bg-red-50 text-red-700 ring-red-200', dot: 'bg-red-500', bar: 'bg-red-400' },
};

export function nextStage(stage) {
  const i = PIPELINE.indexOf(stage);
  return i >= 0 && i < PIPELINE.length - 1 ? PIPELINE[i + 1] : null;
}

export const isActive = (stage) => ACTIVE_STAGES.includes(stage);
