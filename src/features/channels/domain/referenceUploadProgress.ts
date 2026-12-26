import type { TFunction } from 'i18next';

export function isReferencePreparation(phase: string | null | undefined): boolean {
  return phase === 'prepare' || phase === 'reference-ready' || /^reference-upload-\d+-\d+$/.test(phase ?? '');
}
export function referencePreparationLabel(phase: string | null | undefined, t: TFunction): string | undefined {
  const progress = /^reference-upload-(\d+)-(\d+)$/.exec(phase ?? '');
  if (progress) return t('generationJob.referencePreparing', { index: Number(progress[1]), total: Number(progress[2]) });
  return phase === 'reference-ready' ? t('generationJob.referenceReady') : undefined;
}
