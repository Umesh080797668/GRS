/**
 * Which environment this process serves (docs/runbooks/training-mode.md).
 * APP_ENV=training is the sandbox; unset or "production" is the real system.
 */
export const TRAINING_ISSUER = 'grs-training';

/** Row in app_settings that marks a database as a training database. Written only by the training reset script. */
export const ENVIRONMENT_KEY = 'environment';

export function isTraining(): boolean {
  const value = (process.env.APP_ENV || '').trim();
  if (value === 'training') return true;
  if (value === '' || value === 'production') return false;
  // A typing mistake must not quietly turn a sandbox into a live system that sends real email.
  throw new Error(
    `APP_ENV must be "training", "production" or unset, not "${value}"`,
  );
}
