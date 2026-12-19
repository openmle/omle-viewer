import { useEffect, useState, type Dispatch } from 'react';
import type { Action } from './state.ts';
import type { OMLEModel } from '@openmle/omle';
import { createVerifier, type CaseResult } from './runtimeVerification.ts';

export function useRuntimeVerification(model: OMLEModel | null, dispatch: Dispatch<Action>) {
  const [run, setRun] = useState(0);
  const [report, setReport] = useState<{ model: OMLEModel; run: number; results: CaseResult[] }>();
  const cases = model?.verification?.cases;

  useEffect(() => {
    if (!model || !cases?.length) {
      setReport(undefined);
      return;
    }
    const verify = createVerifier(model);
    const results: CaseResult[] = [];
    // Yield between batches so the viewer can paint and a new model can cancel this run.
    const advance = () => {
      const start = performance.now();
      do {
        results.push(verify(cases[results.length]));
      } while (results.length < cases.length && performance.now() - start < 12);
      setReport({ model, run, results: results.slice() });
      if (results.length < cases.length) timer = window.setTimeout(advance, 0);
      else dispatch({ type: 'VERIFICATION_COMPLETED', model, results });
    };
    let timer = window.setTimeout(advance, 0);
    return () => window.clearTimeout(timer);
  }, [model, cases, run, dispatch]);

  const results = report?.model === model && report?.run === run ? report.results : [];
  return { results, running: results.length < (cases?.length ?? 0), rerun: () => setRun(n => n + 1) };
}
