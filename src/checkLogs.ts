import type { OMLEModel, ValidationResult } from '@openmle/omle';
import { formatDuration } from './components/shared/formatDuration.ts';
import { totalInferenceMs, type CaseResult } from './runtimeVerification.ts';
import type { LogMessage, Selection } from './state.ts';

function count(n: number, noun: string) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function overview(section: Selection['section']): Selection {
  return { kind: 'overview', id: 'overview', section };
}

export function validationLogs({ errors, warnings }: ValidationResult): LogMessage[] {
  const issues = [
    errors.length && count(errors.length, 'error'),
    warnings.length && count(warnings.length, 'warning'),
  ].filter(Boolean).join(', ');
  const status = errors.length ? `failed — ${issues}` : warnings.length ? `passed with ${issues}` : 'passed';
  const entries: LogMessage[] = [{
    level: errors.length ? 'error' : warnings.length ? 'warn' : 'success',
    message: `Validation ${status}`,
    target: overview('validation'),
  }];
  for (const group of [errors, warnings]) {
    group.forEach(({ severity, path, message }, i) => entries.push({
      level: severity === 'error' ? 'error' : 'warn',
      message: path ? `${path} — ${message}` : message,
      target: overview(`${severity}-${i}`),
    }));
  }
  return entries;
}

export function loadLogs(model: OMLEModel, fileName: string, validation: ValidationResult): LogMessage[] {
  const name = fileName === 'notebook-model' && model.metadata?.name ? model.metadata.name : fileName;
  return [{
    level: 'success',
    message: `Loaded ${name} — ${count(model.nodes?.length ?? 0, 'node')}, ${count(model.tensor_entries?.length ?? 0, 'tensor')}`,
  }, ...validationLogs(validation)];
}

export function verificationLogs(results: CaseResult[]): LogMessage[] {
  if (!results.length) return [];
  const total = results.length;
  const failed = results.filter(r => r.status === 'fail').length;
  const errors = results.filter(r => r.status === 'error').length;
  const elapsed = totalInferenceMs(results);
  const status = failed ? 'failed' : errors ? 'incomplete' : 'passed';
  const details = [
    `${total - failed - errors}/${count(total, 'case')}${failed || errors ? ' passed' : ''}`,
    failed && `${failed} mismatch${failed === 1 ? '' : 'es'}`,
    errors && count(errors, 'error'),
    elapsed != null && formatDuration(elapsed),
  ].filter(Boolean).join(', ');
  const entries: LogMessage[] = [{
    level: failed || errors ? 'error' : 'success',
    message: `Verification ${status} — ${details}`,
    target: overview('verification'),
  }];
  results.forEach((result, index) => {
    if (result.status === 'pass') return;
    let reason: string;
    if (result.status === 'error') reason = result.message;
    else if (result.diffs.length !== 1) reason = `${result.diffs.length} outputs differ from expected values`;
    else {
      const [diff] = result.diffs;
      if (diff.problem) reason = `${diff.name} has a different shape or length`;
      else if (diff.mismatches.every(m => m.error != null)) reason = `${diff.name} exceeded tolerance`;
      else reason = `${diff.name} differs from expected values`;
    }
    entries.push({
      level: 'error',
      message: `Case ${index + 1} — ${reason}`,
      target: { kind: 'verification', id: String(index), index, section: 'verification' },
    });
  });
  return entries;
}
