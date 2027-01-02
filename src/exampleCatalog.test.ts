import { describe, expect, it, vi } from 'vitest';
import { bundledCatalog, EXAMPLES_ROOT, fetchCatalog, parseCatalog } from './exampleCatalog.ts';
import paths from './exampleModels.json';

describe('example catalog', () => {
  it('maps every bundled path to one example with an icon and a framework', () => {
    const rows = [...bundledCatalog.byTask.values()].flat();
    expect(rows.map(row => row.path).sort()).toEqual(paths);
    expect(rows.every(row => row.kind && row.framework !== '—')).toBe(true);
    expect(bundledCatalog.count).toBe(paths.length);
  });

  it('orders datasets within each task, with Spark first for a shared dataset', () => {
    const { byTask } = parseCatalog([
      'regression/diabetes/sklearn-ridge.omle',
      'classification/wine/sklearn-naive-bayes.omle',
      'classification/adult/sklearn-mixed-logistic-regression.omle',
      'classification/adult/spark-mixed-random-forest.omle',
    ]);
    expect([...byTask.keys()]).toEqual(['Classification', 'Regression']);
    expect(byTask.get('Classification')).toMatchObject([
      { dataset: 'Adult Census Income', model: 'Random Forest', framework: 'Spark ML', kind: 'tree_ensemble' },
      { dataset: 'Adult Census Income', model: 'Logistic Regression', framework: 'scikit-learn' },
      { dataset: 'Wine', model: 'Naive Bayes' },
    ]);
  });

  it('accepts new tasks, datasets and recipes without a Viewer release', () => {
    const { byTask } = parseCatalog(['time-series/monthly-sales/spark-forecast.omle']);
    expect(byTask.get('Time Series')).toMatchObject([{ dataset: 'Monthly Sales', model: 'Forecast' }]);
  });

  it('lists the paired project pipelines under their respective tasks', () => {
    for (const [task, dataset, kind] of [
      ['Classification', 'Credit Card Fraud', 'linear'],
      ['Classification', 'Telco Customer Churn', 'linear'],
      ['Classification', 'Online Retail', 'linear'],
      ['Clustering', 'Online Retail', 'clustering'],
      ['Regression', 'Sales Transactions Weekly', 'tree_ensemble'],
    ]) {
      const rows = bundledCatalog.byTask.get(task)?.filter(row => row.dataset === dataset && row.kind === kind);
      const pair = rows?.filter(row => row.framework === 'Spark ML' || row.framework === 'scikit-learn');
      expect(pair?.map(row => row.framework)).toEqual(['Spark ML', 'scikit-learn']);
    }
  });

  it('lists the ranking and multi-model pipelines from the public catalog', () => {
    expect(bundledCatalog.byTask.get('Ranking')?.map(row => row.model)).toEqual([
      'CatBoostRanker', 'LGBMRanker', 'XGBRanker',
    ]);
    const churn = bundledCatalog.byTask.get('Classification')?.filter(row => row.dataset === 'Telco Customer Churn');
    expect(churn?.map(row => row.model)).toEqual(expect.arrayContaining(['Stacking', 'Weighted Blend']));
  });

  it('links to the matching notebook even when two datasets use the same recipe', () => {
    const { byTask } = parseCatalog(['classification/adult/sklearn-mixed-logistic-regression.omle',
      'classification/titanic/sklearn-mixed-logistic-regression.omle']);
    expect(byTask.get('Classification')?.map(row => row.notebookUrl)).toEqual([
      'https://github.com/openmle/omle-models/blob/main/notebooks/classification/adult/sklearn-mixed-logistic-regression.ipynb',
      'https://github.com/openmle/omle-models/blob/main/notebooks/classification/titanic/sklearn-mixed-logistic-regression.ipynb',
    ]);
  });

  it('filters duplicates, unsafe paths and unrelated files', () => {
    const good = 'classification/iris/spark-decision-tree.omle';
    const { count } = parseCatalog([good, good, null, 1, 'index.json', '/file.omle', 'a/../b.omle',
      'https://example.org/a.omle', 'a/%2e%2e/b.omle', 'a?b.omle', 'a#b.omle']);
    expect(count).toBe(1);
  });

  it('rejects unusable lists so the welcome page can retain its bundled examples', () => {
    for (const value of [null, {}, [], ['unrelated.md']]) expect(() => parseCatalog(value)).toThrow();
  });

  it('bypasses browser and CDN caches on manual refresh and accepts a newly published path', async () => {
    const signal = new AbortController().signal;
    const extra = 'ranking/new-dataset/xgboost-ranker.omle';
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(paths))
      .mockResolvedValueOnce(Response.json([...paths, extra]));
    vi.stubGlobal('fetch', fetch);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      await fetchCatalog(signal, true);
      clock.mockReturnValue(2000);
      const updated = await fetchCatalog(signal, true);
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        EXAMPLES_ROOT + 'index.json?refresh=1000', EXAMPLES_ROOT + 'index.json?refresh=2000',
      ]);
      expect(fetch).toHaveBeenLastCalledWith(expect.any(String), { signal, referrerPolicy: 'no-referrer', cache: 'no-store' });
      expect(updated.count).toBe(paths.length + 1);
      expect(updated.byTask.get('Ranking')?.some(row => row.path === extra)).toBe(true);
    } finally {
      clock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('requests only the index when browsing and propagates HTTP failures', async () => {
    const signal = new AbortController().signal;
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(paths)).mockResolvedValueOnce(new Response('', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    try {
      expect((await fetchCatalog(signal)).count).toBe(paths.length);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(EXAMPLES_ROOT + 'index.json', { signal, referrerPolicy: 'no-referrer', cache: 'no-cache' });
      await expect(fetchCatalog(signal)).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
