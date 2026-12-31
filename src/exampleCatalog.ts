import type { ViewerKind } from './modelViewer.ts';
import bundledPaths from './exampleModels.json';

const REPO = 'https://github.com/openmle/omle-models';
export const EXAMPLES_REPO = REPO + '/tree/main/models';
export const EXAMPLES_ROOT = 'https://raw.githubusercontent.com/openmle/omle-models/main/models/';
export const PAGE_SIZE = 6;

const tasks = new Map([
  ['classification', 'Classification'], ['regression', 'Regression'], ['clustering', 'Clustering'],
  ['anomaly-detection', 'Anomaly detection'], ['association-rules', 'Association rules'],
]);
const datasets = new Map([
  ['adult', 'Adult Census Income'], ['breast-cancer', 'Breast Cancer Wisconsin'],
  ['banknote', 'Banknote Authentication'], ['penguins', 'Palmer Penguins'],
  ['digits', 'Handwritten Digits'], ['blobs', 'Synthetic Blobs'], ['auto-mpg', 'Auto MPG'],
]);
const frameworks = new Map([
  ['spark', 'Spark ML'], ['sklearn', 'scikit-learn'], ['statsmodels', 'statsmodels'],
  ['xgboost', 'XGBoost'], ['lightgbm', 'LightGBM'], ['catboost', 'CatBoost'],
]);
const algorithms = new Map<string, [string, ViewerKind]>([
  ['random-forest', ['Random Forest', 'tree_ensemble']],
  ['decision-tree', ['Decision Tree', 'tree']],
  ['logistic-regression', ['Logistic Regression', 'linear']],
  ['linear-regression', ['Linear Regression', 'linear']],
  ['ridge', ['Ridge Regression', 'linear']],
  ['linear-svc', ['Linear SVC', 'svm']],
  ['rbf-svc', ['RBF SVC', 'svm']],
  ['logit', ['Logit', 'linear']],
  ['ols', ['Ordinary Least Squares', 'linear']],
  ['poisson-glm', ['Poisson GLM', 'linear']],
  ['mlp', ['Multilayer Perceptron', 'neural_network']],
  ['naive-bayes', ['Naive Bayes', 'naive_bayes']],
  ['knn', ['K-Nearest Neighbors', 'knn']],
  ['kmeans', ['K-Means', 'clustering']],
  ['gaussian-mixture', ['Gaussian Mixture', 'clustering']],
  ['isolation-forest', ['Isolation Forest', 'anomaly_detection']],
  ['fpgrowth', ['FP-Growth', 'association_rules']],
  ['lightgbm-classifier', ['Boosted Trees', 'tree_ensemble']],
  ['xgboost-classifier', ['Boosted Trees', 'tree_ensemble']],
]);

function title(slug: string) {
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// The index contains repository-relative names, never arbitrary download URLs.
function describe(path: string) {
  const parts = path.split('/');
  const file = parts.pop()!.slice(0, -5);
  const [source, ...rest] = file.split('-');
  const slug = rest.join('-').replace(/^mixed-/, '');
  const [model, kind] = algorithms.get(file) ?? algorithms.get(slug) ?? [title(slug || file), undefined];
  const dataset = parts[parts.length - 1];
  return {
    path, model, kind, framework: frameworks.get(source) ?? (slug ? title(source) : '—'),
    notebookUrl: REPO + '/blob/main/notebooks/' + path.replace(/\.omle$/, '.ipynb'),
    task: parts.length > 1 ? tasks.get(parts[0]) ?? title(parts[0]) : 'Other',
    dataset: dataset ? datasets.get(dataset) ?? title(dataset) : '—',
  };
}

export function parseCatalog(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Invalid model index');
  const paths = value.filter((p): p is string => typeof p === 'string'
    && p.split('/').every(part => /^[\w-][\w. -]*$/.test(part)) && p.endsWith('.omle'));
  if (!paths.length) throw new Error('No examples found');
  const rows = Array.from(new Set(paths), describe);
  const order = [...tasks.values(), ...rows.map(r => r.task)];
  const byTask = new Map<string, typeof rows>();
  for (const task of new Set(order)) {
    const items = rows.filter(r => r.task === task);
    if (items.length) byTask.set(task, items.sort((a, b) => a.dataset.localeCompare(b.dataset)
      || Number(b.framework === 'Spark ML') - Number(a.framework === 'Spark ML')
      || a.model.localeCompare(b.model) || a.framework.localeCompare(b.framework)));
  }
  return { byTask, count: rows.length };
}

export const bundledCatalog = parseCatalog(bundledPaths);

export async function fetchCatalog(signal: AbortSignal) {
  const res = await fetch(EXAMPLES_ROOT + 'index.json', { signal, referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error('Model index unavailable');
  return parseCatalog(await res.json());
}
