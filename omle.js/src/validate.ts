// Validation for OMLE models.
//
// Produces a ValidationResult with errors and warnings.
// Does not throw — callers can decide how to handle issues.

import { bodyTree, expressionError, exprTree, readExpressions } from './expression_text.js';
import type { OMLEModel, Node, TensorRef, TensorValue, DefineFunction, Apply, Expression } from './ir.js';
import { expandNodeInputs, expandFeatures, checkFieldReferences } from './resolve.js';
import { FORMAT_VERSION } from './proto_descriptor.js';
import { OPERATOR_NAMESPACES, FUNCTION_NAMESPACES, LITERAL_ARGUMENTS } from './registry_names.js';
import { compile, DialectError } from './engine/regex_dialect.js';
import { compilePattern, DatePatternError, zoneOffsetMinutes } from './engine/datetime.js';

// ── Public types ──────────────────────────────────────────────────────────────

export interface ValidationIssue {
  severity: 'error' | 'warning';
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

// ── Main entry point ──────────────────────────────────────────────────────────

export function validate(model: OMLEModel): ValidationResult {
  const issues: ValidationIssue[] = [];
  readExpressions(model);                          // a model built in code, not read

  checkMetadata(model, issues);
  checkInputsOutputs(model, issues);
  checkTensorEntries(model, issues);
  checkFeatures(model, issues);
  checkNodes(model, issues);
  checkTaskTypes(model.nodes ?? [], 'nodes', issues);
  checkFieldRefs(model, issues);
  checkFunctions(model, issues);
  checkOutputResolution(model, issues);
  checkOperatorImports(model, issues);
  checkFunctionImports(model, issues);

  const errors = issues.filter(i => i.severity === 'error');
  const warnings = issues.filter(i => i.severity === 'warning');
  return { valid: errors.length === 0, issues, errors, warnings };
}

export function assertValid(model: OMLEModel): void {
  const result = validate(model);
  if (!result.valid) {
    const msgs = result.errors.map(e => `  [${e.path}] ${e.message}`).join('\n');
    throw new Error(`OMLE model is invalid:\n${msgs}`);
  }
}

// ── Checker helpers ───────────────────────────────────────────────────────────

function err(issues: ValidationIssue[], path: string, message: string) {
  issues.push({ severity: 'error', path, message });
}

function warn(issues: ValidationIssue[], path: string, message: string) {
  issues.push({ severity: 'warning', path, message });
}

/** `MAJOR[.MINOR[.PATCH]]` as numbers, or null; trailing parts default to 0. */
export function parseFormatVersion(value: string): [number, number, number] | null {
  if (!/^\d+(\.\d+){0,2}$/.test(value.trim())) return null;
  const n = value.trim().split('.').map(Number);
  while (n.length < 3) n.push(0);
  return [n[0]!, n[1]!, n[2]!];
}

/**
 * The oldest format this one reads (omle's OLDEST_FORMAT_VERSION). Before 1.0
 * a MINOR may change anything: 0.8 stores expressions as text, and an older
 * document has trees, in the same fields.
 */
export const OLDEST_FORMAT_VERSION = '0.8.0';

/**
 * Whether this library may read a model declaring `value` at all, by the rule
 * omle.proto states (and omle/_format.py applies, so the two validators
 * agree): the same MAJOR as FORMAT_VERSION and a MINOR no older than
 * OLDEST_FORMAT_VERSION's. A newer MINOR is readable, but see
 * isSupportedFormat. An empty version is accepted.
 */
export function isReadableFormat(value: string): boolean {
  if (!value) return true;
  const v = parseFormatVersion(value);
  const cur = parseFormatVersion(FORMAT_VERSION)!;
  const oldest = parseFormatVersion(OLDEST_FORMAT_VERSION)!;
  if (!v) return false;
  return v[0] === cur[0] && v[1] >= oldest[1];
}

/**
 * Whether this library implements the version a model declares: readable and
 * a MINOR no newer than FORMAT_VERSION's (an older one keeps its meaning). A
 * newer MINOR may use fields this library cannot see.
 */
export function isSupportedFormat(value: string): boolean {
  if (!isReadableFormat(value)) return false;
  if (!value) return true;
  return parseFormatVersion(value)![1] <= parseFormatVersion(FORMAT_VERSION)![1];
}

function checkMetadata(model: OMLEModel, issues: ValidationIssue[]) {
  const ver = model.metadata?.format_version;
  if (!ver) {
    // An error, matching omle/validation.py — the two implementations must
    // agree on whether a given file is valid.
    err(issues, 'metadata.format_version', 'format_version must not be empty');
    return;
  }
  if (!parseFormatVersion(ver)) {
    err(issues, 'metadata.format_version', `Malformed format_version: ${ver}`);
    return;
  }
  // Older than OLDEST_FORMAT_VERSION, or another MAJOR: its fields may be
  // numbered differently, so nothing in the document can be trusted,
  // verification cases included: an error.
  if (!isReadableFormat(ver)) {
    err(issues, 'metadata.format_version',
      `format_version ${ver} cannot be read by this library (${FORMAT_VERSION}), which reads ` +
        `${OLDEST_FORMAT_VERSION} through ${FORMAT_VERSION} (and newer MINORs of its MAJOR); re-export the model`);
    return;
  }
  // A newer MINOR: a warning, not an error, and only when the model carries no
  // verification cases: those let a runtime show it reads the model correctly,
  // whatever it declares. Matches omle/validation.py.
  if (!isSupportedFormat(ver) && !model.verification) {
    warn(
      issues,
      'metadata.format_version',
      `format_version ${ver} is not implemented by this library (${FORMAT_VERSION}), ` +
        'and the model carries no verification cases to confirm a consumer reads it correctly',
    );
  }
}

function checkInputsOutputs(model: OMLEModel, issues: ValidationIssue[]) {
  const inputNames = new Set<string>();
  for (const [i, inp] of (model.inputs ?? []).entries()) {
    if (!inp.name) {
      err(issues, `inputs[${i}].name`, 'Input name is required');
    } else if (inputNames.has(inp.name)) {
      err(issues, `inputs[${i}].name`, `Duplicate input name: ${inp.name}`);
    } else {
      inputNames.add(inp.name);
    }
  }

  const outputNames = new Set<string>();
  for (const [i, out] of (model.outputs ?? []).entries()) {
    if (!out.name) {
      err(issues, `outputs[${i}].name`, 'Output name is required');
    } else if (outputNames.has(out.name)) {
      err(issues, `outputs[${i}].name`, `Duplicate output name: ${out.name}`);
    } else {
      outputNames.add(out.name);
    }
  }
}

function checkTensorEntries(model: OMLEModel, issues: ValidationIssue[]) {
  const ids = new Set<string>();
  for (const [i, entry] of (model.tensor_entries ?? []).entries()) {
    if (!entry.id) {
      err(issues, `tensor_entries[${i}].id`, 'TensorEntry id is required');
    } else if (ids.has(entry.id)) {
      err(issues, `tensor_entries[${i}].id`, `Duplicate tensor entry id: ${entry.id}`);
    } else {
      ids.add(entry.id);
    }
    if (!entry.dense && !entry.sparse) {
      warn(issues, `tensor_entries[${i}]`, 'TensorEntry has neither dense nor sparse value');
    }
  }
}

/** Rules 4.1-4.3 (an input's features) and 4.6 (target names), as omle/validation.py. */
function checkFeatures(model: OMLEModel, issues: ValidationIssue[]) {
  for (const [i, inp] of (model.inputs ?? []).entries()) {
    const shape = inp.type?.shape ?? [];
    const column = shape.length <= 1;
    const width = column ? 1 : Number(shape[shape.length - 1]);
    const features = inp.features ?? [];
    if (column && features.length > 1) {
      err(issues, `inputs[${i}].features`, `An [N] input has at most one feature, got ${features.length}`);
    }
    const seen = new Set<string>();
    for (const [j, f] of features.entries()) {
      const path = `inputs[${i}].features[${j}]`;
      if (column) {
        if (f.name || f.range) {
          err(issues, path, `The feature of [N] input ${inp.name} sets no name or range: its name is the input's`);
        }
        continue;
      }
      const expanded = expandFeatures([f]);
      if (expanded.length === 0) {
        err(issues, path, 'Feature has no name or range set');
        continue;
      }
      for (const e of expanded) {
        if (seen.has(e.name!)) err(issues, path, `Duplicate feature name: ${e.name}`);
        seen.add(e.name!);
      }
      const start = f.index ?? 0;
      if (width > 0 && (start < 0 || start + expanded.length > width)) {
        err(issues, `${path}.index`,
          `Feature columns ${start}..${start + expanded.length - 1} fall outside input ${inp.name}'s ${width} columns`);
      }
    }
  }
  const targetNames = new Set<string>();
  for (const [i, t] of (model.targets ?? []).entries()) {
    if (!t.name) {
      err(issues, `targets[${i}].name`, 'Target name is required');
    } else if (targetNames.has(t.name)) {
      err(issues, `targets[${i}].name`, `Duplicate target name: ${t.name}`);
    } else {
      targetNames.add(t.name);
    }
  }
}

function checkNodes(model: OMLEModel, issues: ValidationIssue[]) {
  const tensorIds = new Set((model.tensor_entries ?? []).map(e => e.id));
  // A feature adds no value: a matrix input's features name its columns.
  const available = new Set((model.inputs ?? []).map(i => i.name));

  const nodeNames = new Set<string>();
  for (const [i, node] of (model.nodes ?? []).entries()) {
    const path = `nodes[${i}]`;
    if (!node.name) {
      err(issues, `${path}.name`, 'Node name is required');
    } else if (nodeNames.has(node.name)) {
      err(issues, `${path}.name`, `Duplicate node name: ${node.name}`);
    } else {
      nodeNames.add(node.name);
    }

    // Check inputs resolve
    const inputNames = expandNodeInputs(node.inputs ?? []);
    for (const name of inputNames) {
      if (!available.has(name)) {
        err(issues, `${path}.inputs`, `Input "${name}" is not available in scope`);
      }
    }

    // Check output name uniqueness
    const outNames = new Set<string>();
    for (const out of node.outputs ?? []) {
      if (!out.name) {
        err(issues, `${path}.outputs`, 'NodeOutput.name is required');
      } else if (outNames.has(out.name)) {
        err(issues, `${path}.outputs`, `Duplicate output name: ${out.name}`);
      } else {
        outNames.add(out.name);
        available.add(out.name);
      }
    }

    // Check TensorRefs in body
    checkNodeBodyRefs(node, path, tensorIds, issues);
  }
}

const TASK_BODIES = ['tree', 'tree_ensemble', 'naive_bayes', 'clustering', 'svm',
  'neural_network', 'anomaly_detection'] as const;

/** Rules 16.0.1 and 16.3.5-16.3.7: a Linear's task_type is set, TRANSFORM
 *  (a linear transform) is for Linear only, and only a transform gives a
 *  TRANSFORMED_VALUE output. Composites' internal nodes too. */
function checkTaskTypes(nodes: Node[], base: string, issues: ValidationIssue[]) {
  for (const [i, node] of nodes.entries()) {
    const path = `${base}[${i}]`;
    for (const key of TASK_BODIES) {
      const body = node[key] as { task_type?: string; trees?: { task_type?: string }[] } | undefined;
      if (!body) continue;
      const tasks = [body.task_type, ...(key === 'tree_ensemble' ? (body.trees ?? []).map(t => t.task_type) : [])];
      if (tasks.includes('TRANSFORM')) {
        err(issues, `${path}.${key}.task_type`, 'task_type TRANSFORM is defined for Linear only (rule 16.0.1)');
      }
    }
    const lin = node.linear;
    if (lin) {
      const task = lin.task_type ?? 'TASK_TYPE_UNSPECIFIED';
      const outs = node.outputs ?? [];
      if (task === 'TASK_TYPE_UNSPECIFIED') {
        err(issues, `${path}.linear.task_type`,
          "a Linear's task_type must be set; a linear transform is TRANSFORM (rule 16.3.5)");
      } else if (task !== 'TRANSFORM') {
        outs.forEach((o, k) => {
          if (o.role === 'TRANSFORMED_VALUE') {
            err(issues, `${path}.outputs[${k}].role`,
              `a ${task} Linear gives no TRANSFORMED_VALUE output (rule 16.3.7)`);
          }
        });
      } else {
        if (outs.length !== 1) {
          err(issues, `${path}.outputs`, `a TRANSFORM Linear gives exactly one output, not ${outs.length} (rule 16.3.6)`);
        }
        outs.forEach((o, k) => {
          if (o.role && o.role !== 'TRANSFORMED_VALUE' && o.role !== 'OUTPUT_ROLE_UNSPECIFIED') {
            err(issues, `${path}.outputs[${k}].role`,
              `a TRANSFORM Linear's output has role TRANSFORMED_VALUE, not ${o.role} (rule 16.3.6)`);
          }
          const b = o.binding;
          if (b && (b.target_name || b.values?.length || b.rank || Object.keys(b.attributes ?? {}).length)) {
            err(issues, `${path}.outputs[${k}].binding`, "a TRANSFORM Linear's output has no binding (rule 16.3.6)");
          }
        });
        const post = lin.post_transform;
        if (post && post !== 'IDENTITY' && post !== 'POST_TRANSFORM_UNSPECIFIED') {
          err(issues, `${path}.linear.post_transform`, `a TRANSFORM Linear has no post_transform, not ${post} (rule 16.3.6)`);
        }
        for (const f of ['weight_covariances', 'noise_precision'] as const) {
          if (lin[f]) err(issues, `${path}.linear.${f}`, `a TRANSFORM Linear has no ${f} (rule 16.3.6)`);
        }
      }
    }
    if (node.composite) checkTaskTypes(node.composite.nodes ?? [], `${path}.composite.nodes`, issues);
  }
}

function checkNodeBodyRefs(
  node: Node,
  path: string,
  tensorIds: Set<string>,
  issues: ValidationIssue[],
) {
  function checkRef(tv: TensorValue | TensorRef | null | undefined, refPath: string) {
    if (!tv) return;
    // TensorValue: check tensor_ref if present; inline tensor needs no lookup
    if ('tensor_ref' in tv || 'tensor' in tv || 'sparse' in tv) {
      const ref = (tv as TensorValue).tensor_ref;
      if (ref && !tensorIds.has(ref.id)) {
        err(issues, refPath, `TensorRef "${ref.id}" not found in tensor_entries`);
      }
    } else {
      // Legacy TensorRef
      const ref = tv as TensorRef;
      if (!tensorIds.has(ref.id)) {
        err(issues, refPath, `TensorRef "${ref.id}" not found in tensor_entries`);
      }
    }
  }

  const b = node;
  if (b.linear) {
    checkRef(b.linear.coefficients, `${path}.linear.coefficients`);
  }
  if (b.tree_ensemble) {
    // no direct refs in tree ensemble body (trees are embedded)
  }
  if (b.neural_network) {
    for (const [i, layer] of (b.neural_network.layers ?? []).entries()) {
      checkRef(layer.weights, `${path}.neural_network.layers[${i}].weights`);
      // layer.bias is an inline Tensor, not a TensorRef — no ref check needed
    }
  }
  if (b.naive_bayes) {
    checkRef(b.naive_bayes.class_log_priors, `${path}.naive_bayes.class_log_priors`);
    const nb = b.naive_bayes;
    if (nb.gaussian) {
      checkRef(nb.gaussian.means, `${path}.naive_bayes.gaussian.means`);
      checkRef(nb.gaussian.variances, `${path}.naive_bayes.gaussian.variances`);
    }
    if (nb.multinomial) checkRef(nb.multinomial.feature_log_prob, `${path}.naive_bayes.multinomial.feature_log_prob`);
    if (nb.bernoulli) checkRef(nb.bernoulli.feature_log_prob, `${path}.naive_bayes.bernoulli.feature_log_prob`);
    if (nb.categorical) checkRef(nb.categorical.category_log_prob, `${path}.naive_bayes.categorical.category_log_prob`);
  }
  if (b.clustering) {
    if (b.clustering.prototype) checkRef(b.clustering.prototype.centers, `${path}.clustering.prototype.centers`);
    if (b.clustering.gaussian_mixture) {
      const gm = b.clustering.gaussian_mixture;
      checkRef(gm.weights, `${path}.clustering.gaussian_mixture.weights`);
      checkRef(gm.means, `${path}.clustering.gaussian_mixture.means`);
      checkRef(gm.covariances, `${path}.clustering.gaussian_mixture.covariances`);
    }
  }
  if (b.svm) {
    if (b.svm.linear) {
      checkRef(b.svm.linear.coefficients, `${path}.svm.linear.coefficients`);
    }
    if (b.svm.kernel) {
      checkRef(b.svm.kernel.support_vectors, `${path}.svm.kernel.support_vectors`);
      checkRef(b.svm.kernel.dual_coefficients, `${path}.svm.kernel.dual_coefficients`);
    }
  }
}

// Field references (rules 8.9-8.12, 11.17): the first that does not name one
// column of an [N, D] value is an error; a field name given to more than one
// column of an output, which no reference can name, a warning.
function checkFieldRefs(model: OMLEModel, issues: ValidationIssue[]) {
  try {
    checkFieldReferences(model);
  } catch (e) {
    err(issues, 'nodes', `${(e as Error).message} (rule 8.9 / 11.17)`);
  }
  for (const [path, node] of walkNodes(model.nodes)) {
    (node.outputs ?? []).forEach((out, j) => {
      const names = (out.field_names ?? []).filter(n => n);
      const dups = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))].sort();
      if (dups.length > 0)
        warn(issues, `${path}.outputs[${j}].field_names`,
             `Field names ${JSON.stringify(dups)} are given to more than one column, so no ` +
             'reference can name them (rule 8.12)');
    });
  }
}

function checkFunctions(model: OMLEModel, issues: ValidationIssue[]) {
  const names = new Set<string>();
  for (const [i, fn] of (model.functions ?? []).entries()) {
    if (!fn.name) {
      err(issues, `functions[${i}].name`, 'DefineFunction name is required');
    } else if (names.has(fn.name)) {
      err(issues, `functions[${i}].name`, `Duplicate function name: ${fn.name} (rule 13.1)`);
    } else {
      names.add(fn.name);
    }
    // Rule 13.2: not the name of a function of an imported namespace.
    const clash = (model.function_imports ?? []).find(imp => FUNCTION_NAMESPACES[imp.namespace ?? '']?.includes(fn.name ?? ''));
    if (fn.name && clash)
      err(issues, `functions[${i}].name`,
        `Function "${fn.name}" is also a function of the imported namespace "${clash.namespace}" (rule 13.2)`);
    // Check for duplicate param names
    const paramNames = new Set<string>();
    for (const [j, p] of (fn.parameters ?? []).entries()) {
      if (paramNames.has(p.name)) {
        err(issues, `functions[${i}].parameters[${j}].name`,
          `Duplicate parameter name: ${p.name} (rule 13.3)`);
      }
      paramNames.add(p.name);
    }
    // Rule 13.5: the body reads its parameters only.
    const read = new Set<string>();
    const refs = (e?: Expression): void => {
      if (!e) return;
      if (e.ref?.value !== undefined) read.add(e.ref.value);
      for (const a of e.apply?.arguments ?? []) refs(a);
    };
    refs(bodyTree(fn));
    for (const name of [...read].filter(n => !paramNames.has(n)).sort())
      err(issues, `functions[${i}]("${fn.name}").body`,
        `Function "${fn.name}" reads "${name}", which is not one of its parameters (rule 13.5)`);
  }
  // Detect function call cycles (simple DFS)
  checkFunctionCycles(model.functions ?? [], issues);
}

function checkFunctionCycles(fns: DefineFunction[], issues: ValidationIssue[]) {
  const fnNames = new Set(fns.map(f => f.name));
  const callGraph = new Map<string, Set<string>>();

  function collectCalls(expr: unknown, callee: string) {
    if (!expr || typeof expr !== 'object') return;
    const e = expr as Record<string, unknown>;
    if (e['apply'] && typeof e['apply'] === 'object') {
      const apply = e['apply'] as Record<string, unknown>;
      if (typeof apply['function'] === 'string' && fnNames.has(apply['function'])) {
        const calls = callGraph.get(callee) ?? new Set<string>();
        calls.add(apply['function'] as string);
        callGraph.set(callee, calls);
      }
      if (Array.isArray(apply['arguments'])) {
        for (const arg of apply['arguments']) collectCalls(arg, callee);
      }
    }
  }

  for (const fn of fns) {
    if (!fn.name) continue;
    callGraph.set(fn.name, new Set());
    collectCalls(bodyTree(fn), fn.name);
  }

  // DFS cycle detection
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function dfs(name: string): boolean {
    if (visiting.has(name)) return true;
    if (visited.has(name)) return false;
    visiting.add(name);
    for (const callee of callGraph.get(name) ?? []) {
      if (dfs(callee)) return true;
    }
    visiting.delete(name);
    visited.add(name);
    return false;
  }
  for (const fn of fns) {
    if (fn.name && dfs(fn.name)) {
      err(issues, `functions[${fn.name}]`, `Recursive function call detected in: ${fn.name} (rule 13.7)`);
    }
  }
}

function checkOutputResolution(model: OMLEModel, issues: ValidationIssue[]) {
  const available = new Set((model.inputs ?? []).map(i => i.name));
  for (const node of model.nodes ?? []) {
    for (const out of node.outputs ?? []) {
      if (out.name) available.add(out.name);
    }
  }
  for (const [i, out] of (model.outputs ?? []).entries()) {
    if (out.name && !available.has(out.name)) {
      err(issues, `outputs[${i}].name`,
        `Output "${out.name}" does not resolve to any InputSpec or NodeOutput`);
    }
  }
}

// ── Imports (rule 2.2), as omle/validation.py ────────────────────────────────

/** [path, node] for every node, those inside composites included. */
function* walkNodes(nodes: Node[] | undefined, path = 'nodes'): Generator<[string, Node]> {
  for (const [i, node] of (nodes ?? []).entries()) {
    const p = `${path}[${i}]`;
    yield [p, node];
    if (node.composite) yield* walkNodes(node.composite.nodes, `${p}.composite.nodes`);
  }
}

/**
 * A node in a standard namespace, in a composite too, needs that namespace in
 * operator_imports, and its op must be one the namespace defines.
 */
function checkOperatorImports(model: OMLEModel, issues: ValidationIssue[]) {
  const declared = new Set((model.operator_imports ?? []).map(imp => imp.namespace));
  for (const [path, node] of walkNodes(model.nodes)) {
    const ns = node.domain;
    if (ns && Object.hasOwn(OPERATOR_NAMESPACES, ns) && !declared.has(ns)) {
      err(issues, `${path}.domain`,
        `Node "${node.name}" uses namespace "${ns}" which is not declared in operator_imports`);
    }
  }
  for (const [path, node] of walkNodes(model.nodes)) {
    const ns = node.domain;
    if (ns && node.op && Object.hasOwn(OPERATOR_NAMESPACES, ns)
        && !OPERATOR_NAMESPACES[ns]!.includes(node.op)) {
      err(issues, `${path}.op`, `Unknown operator "${node.op}" in namespace "${ns}"`);
    }
    // Cast: one output per input, in order (omle.core 0.4).
    if (ns === 'omle.core' && node.op === 'Cast') {
      const nIn = expandNodeInputs(node.inputs ?? []).length;
      const nOut = (node.outputs ?? []).length;
      if (nIn !== nOut) {
        err(issues, `${path}("${node.name}")`,
          `Cast: one output per input; the node has ${nIn} input${nIn === 1 ? '' : 's'} and ${nOut} output${nOut === 1 ? '' : 's'}`);
      }
    }
  }
}

/**
 * Every function an expression calls must come from an imported namespace,
 * unless the model defines it. A qualified name (`omle.functions.add` or
 * `omle.functions/add`) in a standard namespace needs that namespace imported
 * and must name one of its functions; an unqualified name must resolve in an
 * imported namespace. A vendor namespace's functions are not checked.
 */
// The regular-expression functions: the pattern is argument 1, and
// regex_extract's group argument 2 (rule 12.9).
const REGEX_FUNCTIONS = new Set(['omle.functions.regex_matches', 'omle.functions.regex_replace',
                                 'omle.functions.regex_extract', 'omle.functions.regex_split_part',
                                 'omle.functions.regex_count', 'omle.functions.regex_find']);

const literalValue = (e: Expression | undefined) => {
  const l = e?.literal;
  if (!l || e?.apply || e?.ref) return undefined;
  return l.string_value ?? l.int_value ?? l.double_value ?? l.float_value ?? l.bool_value;
};

/**
 * Rule 12.8: an argument the registry marks literal is an Expression literal.
 * Rule 12.9: a regular-expression pattern is in the OMLE dialect, and
 * regex_extract's group at most its number of groups.
 */
function checkLiteralArguments(apply: Apply, qualified: string, path: string,
                               issues: ValidationIssue[]) {
  const args = apply.arguments ?? [];
  for (const k of LITERAL_ARGUMENTS[qualified] ?? []) {
    if (k < args.length && literalValue(args[k]) === undefined)
      err(issues, `${path}.args[${k}]`, `${qualified}: argument ${k} must be a literal (rule 12.8)`);
  }
  checkDateArguments(args, qualified, path, issues);
  if (!REGEX_FUNCTIONS.has(qualified)) return;
  const pattern = literalValue(args[1]);
  if (typeof pattern !== 'string') return;               // 12.8 reported it
  let groups: number;
  try {
    groups = compile(pattern).groups;
  } catch (e) {
    if (!(e instanceof DialectError)) throw e;
    err(issues, `${path}.args[1]`, `${qualified}: ${e.message} (rule 12.9)`);
    return;
  }
  if (qualified === 'omle.functions.regex_extract') {
    const g = Number(literalValue(args[2]));
    if (Number.isInteger(g) && (g < 0 || g > groups))
      err(issues, `${path}.args[2]`,
        `${qualified}: group ${g}, but the pattern has ${groups} group(s) (rule 12.9)`);
  }
}

const DATE_UNITS = ['year', 'quarter', 'month', 'week', 'day', 'hour', 'minute', 'second'];

/** Rule 12.10: a date function's zone, pattern and unit. */
function checkDateArguments(args: Expression[], qualified: string, path: string,
                            issues: ValidationIssue[]) {
  if (REGEX_FUNCTIONS.has(qualified)) return;
  const fn = qualified.slice(qualified.lastIndexOf('.') + 1);
  // error_if's message is a literal of no dialect (it was read as a zone).
  if (fn === 'error_if') return;
  for (const k of LITERAL_ARGUMENTS[qualified] ?? []) {
    const v = literalValue(args[k]);
    if (typeof v !== 'string') continue;                  // 12.8 reported it, or left out
    const what = k === 1 && fn === 'date_trunc' ? 'unit'
      : k === 1 && (fn.startsWith('parse_') || fn === 'format_date') ? 'pattern'
      : fn === 'number_to_string' ? 'style' : 'zone';
    let why: string | undefined;
    if (what === 'style' && v !== 'java_double' && v !== 'java_float')
      why = `style '${v}' is not java_double or java_float`;
    if (what === 'pattern' && fn === 'format_date' && v === '') why = 'the pattern is empty (only parsing has the ISO form)';
    if (what === 'unit' && !DATE_UNITS.includes(v)) why = `unit '${v}' is not one of ${DATE_UNITS.join(', ')}`;
    if (what === 'zone' && zoneOffsetMinutes(v) === undefined) why = `zone '${v}' is not UTC or +HH:MM / -HH:MM up to 18:00`;
    if (what === 'pattern' && !why) {
      try { compilePattern(v); } catch (e) {
        if (!(e instanceof DatePatternError)) throw e;
        why = e.message.replace(/ \(rule 12\.10\)$/, '');
      }
    }
    if (why) err(issues, `${path}.args[${k}]`, `${qualified}: ${why} (rule 12.10)`);
  }
}

function checkFunctionImports(model: OMLEModel, issues: ValidationIssue[]) {
  const imported = (model.function_imports ?? []).map(imp => imp.namespace);
  const local = new Set((model.functions ?? []).map(fn => fn.name));
  const defines = (ns: string, name: string) =>
    Object.hasOwn(FUNCTION_NAMESPACES, ns) && FUNCTION_NAMESPACES[ns]!.includes(name);

  function check(apply: Apply, path: string) {
    const name = apply.function;
    // Split at the last '.' if there is one, else the last '/', as omle does.
    const cut = name.includes('.') ? name.lastIndexOf('.') : name.lastIndexOf('/');
    const ns = cut >= 0 ? name.slice(0, cut) : null;
    if (local.has(name)) {
      // the model's own function
    } else if (ns !== null && Object.hasOwn(FUNCTION_NAMESPACES, ns)) {
      if (!imported.includes(ns)) {
        err(issues, path,
          `Function "${name}" is in namespace "${ns}", which is not declared in function_imports`);
      } else if (!defines(ns, name.slice(cut + 1))) {
        err(issues, path, `Function "${name}" is not defined in "${ns}"`);
      }
    } else if (ns === null && !imported.some(n => defines(n, name))) {
      err(issues, path,
        `Function "${name}" does not resolve in imported function namespaces [${imported.join(', ')}]`);
    }
    if (!local.has(name)) {
      const short = cut >= 0 ? name.slice(cut + 1) : name;
      const home = ns ?? imported.find(n => defines(n, name));
      if (home) checkLiteralArguments(apply, `${home}.${short}`, path, issues);
      // Rule 12.13: case_when's condition/value pairs and default.
      if (home === 'omle.functions' && short === 'case_when') {
        const n = apply.arguments?.length ?? 0;
        if (n < 3 || n % 2 === 0)
          err(issues, path, `case_when: needs condition/value pairs and a default, an odd number of arguments (at least 3), got ${n} (rule 12.13)`);
        for (let k = 0; k + 1 < n; k += 2) {
          const lit = apply.arguments![k]!.literal;
          if (lit && lit.bool_value === undefined)
            err(issues, `${path}.args[${k}]`, 'case_when: a condition must be boolean (rule 12.13)');
        }
      }
    }
    for (const [k, arg] of (apply.arguments ?? []).entries()) {
      if (arg.apply) check(arg.apply, `${path}.args[${k}]`);
    }
  }

  // Rule 12.12: each expression's text parses.
  for (const [path, node] of walkNodes(model.nodes)) {
    for (const attr of node.attributes ?? []) {
      const where = `${path}("${node.name}").attrs["${attr.name}"]`;
      const e = expressionError(attr);
      if (e) err(issues, where, `${e.message} (rule 12.12)`);
      const tree = exprTree(attr);
      if (tree?.apply) check(tree.apply, where);
    }
  }
  for (const [i, fn] of (model.functions ?? []).entries()) {
    const where = `functions[${i}]("${fn.name}").body`;
    const e = expressionError(fn);
    if (e) err(issues, where, `${e.message} (rule 12.12)`);
    const tree = bodyTree(fn);
    if (tree?.apply) check(tree.apply, where);
  }
}
