import { resolveScopedSteps } from './components/graph/scopedSteps.ts';
import type { ModelView } from './modelViewer.ts';
// App state — loaded model, selection, validation results, execution logs.

import { captureLimits } from './debugTrace.ts';
import { sampleJson } from './inferenceForm.ts';
import { defaultLayout, panelSize, type BottomTab, type LayoutPreference, type Panel } from './layoutPreference.ts';
import { loadLogs, validationLogs, verificationLogs } from './checkLogs.ts';
import type { CaseResult } from './runtimeVerification.ts';
import type { Node, OMLEModel, StepSnapshot } from '@openmle/omle';
import type { ValidationResult } from '@openmle/omle';

// ── Drill-down navigation ─────────────────────────────────────────────────────

export type DrillView =
  | { kind: 'top_graph' }
  | { kind: 'composite'; compositePath: string[] }
  | ModelView;

export interface NavEntry {
  view: DrillView;
  label: string;
}

// ── Selection ─────────────────────────────────────────────────────────────────

export type SelectionKind =
  | 'node'
  | 'composite'  // the open graph's owning node, with no child selected
  | 'tensor'
  | 'input'
  | 'output'
  | 'feature'
  | 'target'
  | 'function'
  | 'verification'
  | 'warmup'
  | 'sample_input'
  | 'overview';

export interface Selection {
  kind: SelectionKind;
  id: string;       // node name, tensor id, input/output name, etc.
  index?: number;   // positional index in its list, if relevant
  compositePath?: string[];  // path into nested composites for node selections
  section?: 'validation' | 'verification' | `error-${number}` | `warning-${number}`;
}

// ── Log entries ───────────────────────────────────────────────────────────────

export type LogLevel = 'info' | 'warn' | 'error' | 'success';

export interface LogMessage {
  level: LogLevel;
  message: string;
  target?: Selection;
}

export interface LogEntry extends LogMessage {
  id: number;
  timestamp: Date;
}

// ── App state ─────────────────────────────────────────────────────────────────

export interface AppState extends LayoutPreference {
  model: OMLEModel | null;
  modelRevision: number;
  showJsonEditor: boolean;
  fileName: string | null;
  fileSize: number | null;   // bytes; estimated when loaded from pasted JSON
  fileSizeEstimated: boolean;
  selection: Selection | null;
  selectionHistory: (Selection | null)[];
  selectionCursor: number;
  // True while the current selection was set by inference stepping rather than
  // by the user, so successive steps overwrite one history entry instead of
  // flooding back/forward with every node the playback passed through.
  selectionFollowsStep: boolean;
  validation: ValidationResult | null;
  logs: LogEntry[];
  verificationDebug: { index: number; json: string } | null;
  captureLimit: number;
  inferenceError: string | null;
  inferenceInputJson: string;
  inferenceOutputJson: string | null;
  isRunningInference: boolean;
  inferenceSteps: StepSnapshot[] | null;
  debugSelection: { node: Node; row: number; treeIndex: number } | null;
  inferenceStepIdx: number;   // Local to the current graph, -1 = no active step
  collapsedComposites: ReadonlySet<string>;
  navHistory: NavEntry[];
  navCursor: number;
}

// ── Actions ───────────────────────────────────────────────────────────────────

export type Action =
  | { type: 'LOAD_MODEL'; model: OMLEModel; fileName: string; validation: ValidationResult; fileSize?: number; fileSizeEstimated?: boolean }
  | { type: 'CLEAR_MODEL' }
  | { type: 'SET_JSON_EDITOR'; visible: boolean }
  | { type: 'SET_SELECTION'; selection: Selection | null }
  | { type: 'LOCATE'; selection: Selection }
  | { type: 'SET_STEP_SELECTION'; selection: Selection }
  | { type: 'SELECTION_BACK' }
  | { type: 'SELECTION_FORWARD' }
  | { type: 'SET_VALIDATION'; validation: ValidationResult }
  | { type: 'VERIFICATION_COMPLETED'; model: OMLEModel; results: CaseResult[] }
  | { type: 'ADD_LOG'; entry: LogMessage }
  | { type: 'CLEAR_LOGS' }
  | { type: 'REPLACE_DEBUG_INPUT'; json: string; verificationIndex?: number }
  | { type: 'SET_CAPTURE_LIMIT'; limit: number }
  | { type: 'INFERENCE_ERROR'; message: string }
  | { type: 'SET_INFERENCE_INPUT'; json: string }
  | { type: 'SET_INFERENCE_OUTPUT'; json: string | null }
  | { type: 'SET_RUNNING_INFERENCE'; running: boolean }
  | { type: 'SET_INFERENCE_STEPS'; steps: StepSnapshot[] | null }
  | { type: 'SELECT_DEBUG_ROW'; selection: NonNullable<AppState['debugSelection']> }
  | { type: 'SET_INFERENCE_STEP_IDX'; idx: number; path?: string[] }
  | { type: 'TOGGLE_COMPOSITE_STEPS'; path: string[]; idx: number }
  | { type: 'STEP_OUT' }
  | { type: 'NAV_PUSH'; entry: NavEntry }
  | { type: 'NAV_BACK' }
  | { type: 'NAV_FORWARD' }
  | { type: 'NAV_GOTO'; cursor: number }
  | { type: 'TOGGLE_GRAPH_DIRECTION' }
  | { type: 'SET_PANEL_VISIBLE'; panel: Panel; visible: boolean }
  | { type: 'SET_BOTTOM_TAB'; tab: BottomTab }
  | { type: 'RESIZE_INSPECTOR'; width: number }
  | { type: 'RESIZE_BOTTOM'; height: number };

// ── Reducer ───────────────────────────────────────────────────────────────────

function appendLogs(logs: LogEntry[], messages: LogMessage[]) {
  const timestamp = new Date();
  const lastId = logs[logs.length - 1]?.id ?? 0;
  return logs.concat(messages.map((message, i) => ({ ...message, id: lastId + i + 1, timestamp })));
}

// A case or issue index only identifies a target within the current model.
function archiveLogs(logs: LogEntry[]) {
  return logs.map(entry => entry.target ? { ...entry, target: undefined } : entry);
}

const emptyTrace = {
  inferenceError: null, inferenceOutputJson: null, inferenceSteps: null, inferenceStepIdx: -1, debugSelection: null,
};

function graphPath(view: DrillView) {
  return view.kind === 'top_graph' ? [] : view.compositePath;
}

function graphDefault(view: DrillView): Selection | null {
  if (view.kind !== 'composite' || !view.compositePath.length) return null;
  const path = view.compositePath;
  return { kind: 'composite', id: path[path.length - 1], compositePath: path.slice(0, -1) };
}

function graphHistory(state: AppState, path: string[]): NavEntry[] {
  const history = [state.navHistory[0]];
  path.forEach((label, i) => history.push({
    label, view: { kind: 'composite', compositePath: path.slice(0, i + 1) },
  }));
  return history;
}

// Inspector history points to items, not dedicated viewers. Skip all detail
// levels (including a tree inside an ensemble) without pushing a selection.
function showSelectionGraph(state: AppState, source: 'locate' | 'history'): AppState {
  const { selection } = state;
  const current = state.navHistory[state.navCursor].view;
  // An open composite is inspected in its own graph. An explicitly selected
  // node is inspected in the graph that contains it.
  const graphItem = selection && ['node', 'input', 'output', 'feature'].includes(selection.kind);
  const path = selection?.kind === 'composite' ? [...(selection.compositePath ?? []), selection.id]
    : source === 'locate' || graphItem ? selection?.compositePath ?? [] : graphPath(current);
  const key = path.join('\0');
  const sameScope = graphPath(current).join('\0') === key;
  if (sameScope && !('nodeName' in current)) return state;

  // A new search starts a fresh breadcrumb path. Back/Forward can reuse
  // an existing graph and keep the toolbar's forward history intact.
  const cursor = source === 'locate' ? -1 : state.navHistory.findIndex(({ view }) =>
    !('nodeName' in view) && graphPath(view).join('\0') === key);
  const next = cursor >= 0 ? { ...state, navCursor: cursor }
    : { ...state, navHistory: graphHistory(state, path), navCursor: path.length };
  if (sameScope && source === 'history') return next;

  const steps = resolveScopedSteps(state.inferenceSteps, path);
  const index = selection?.kind === 'node' ? steps?.findIndex(s => s.nodeName === selection.id) : 0;
  return { ...next, inferenceStepIdx: steps?.length ? Math.max(0, index ?? 0) : -1 };
}

function selectStep(state: AppState, path: string[], index: number, step: StepSnapshot) {
  // View, breadcrumbs and child result links can open a collapsed group.
  // Reveal the selected step without changing any sibling groups.
  let collapsedComposites = state.collapsedComposites;
  if (path.length && collapsedComposites.size) {
    const ancestors = path.map((_, i) => JSON.stringify(path.slice(0, i + 1)));
    if (ancestors.some(key => collapsedComposites.has(key))) {
      const next = new Set(collapsedComposites);
      for (const key of ancestors) next.delete(key);
      collapsedComposites = next;
    }
  }
  return reducer({ ...state, collapsedComposites, inferenceStepIdx: index }, {
    type: 'SET_STEP_SELECTION',
    selection: { kind: 'node', id: step.nodeName, ...(path.length ? { compositePath: path } : {}) },
  });
}

// Navigate and update the inspector together, so an index is never applied
// to the wrong graph. Ordinary jumps within a graph retain forward history.
function showStep(state: AppState, path: string[], index: number): AppState {
  const step = resolveScopedSteps(state.inferenceSteps, path)?.[index];
  if (!step) return state;
  const current = graphPath(state.navHistory[state.navCursor].view);
  const next = current.join('\0') === path.join('\0') ? state :
    { ...state, navHistory: graphHistory(state, path), navCursor: path.length };
  return selectStep(next, path, index, step);
}

// A cursor is local to one graph. Opening a graph starts at its first child.
// On ascent resume at the enclosing step, even across several breadcrumbs.
function navigate(state: AppState, navHistory: NavEntry[], navCursor: number) {
  const from = graphPath(state.navHistory[state.navCursor].view);
  const view = navHistory[navCursor].view;
  const path = graphPath(view);
  const next = { ...state, navHistory, navCursor };
  if (from.join('\0') === path.join('\0')) return next;

  const parent = from.length > path.length && path.every((name, i) => name === from[i])
    ? from[path.length] : undefined;
  const steps = resolveScopedSteps(state.inferenceSteps, path);
  if (steps?.length) {
    const index = parent == null ? 0 : steps.findIndex(s => s.nodeName === parent);
    if (steps[index]) return selectStep(next, path, index, steps[index]);
  }
  if (parent != null) {
    return reducer({ ...next, inferenceStepIdx: steps?.length ? 0 : -1 }, {
      type: 'SET_SELECTION', selection: { kind: 'node', id: parent, ...(path.length ? { compositePath: path } : {}) },
    });
  }
  const idle = { ...next, inferenceStepIdx: -1 };
  return view.kind === 'composite' ? reducer(idle, { type: 'SET_SELECTION', selection: null }) : idle;
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'LOAD_MODEL': {
      const initSel: Selection = { kind: 'overview', id: 'overview' };
      return {
        ...state,
        model: action.model,
        modelRevision: state.modelRevision + 1,
        showJsonEditor: false,
        fileName: action.fileName,
        fileSize: action.fileSize ?? null,
        fileSizeEstimated: action.fileSizeEstimated ?? false,
        validation: action.validation,
        logs: appendLogs(archiveLogs(state.logs), loadLogs(action.model, action.fileName, action.validation)),
        selection: initSel,
        selectionHistory: [initSel],
        selectionCursor: 0,
        selectionFollowsStep: false,
        verificationDebug: null,
        inferenceInputJson: action.model.sample_inputs?.cases?.length ? sampleJson(action.model, 0) : '{}',
        ...emptyTrace,
        collapsedComposites: new Set(),
        navHistory: [{ view: { kind: 'top_graph' }, label: 'Top Graph' }],
        navCursor: 0,
      };
    }

    case 'CLEAR_MODEL':
      return {
        ...state,
        model: null,
        showJsonEditor: false,
        fileName: null,
        fileSize: null,
        fileSizeEstimated: false,
        selection: null,
        selectionHistory: [null],
        selectionCursor: 0,
        selectionFollowsStep: false,
        validation: null,
        logs: archiveLogs(state.logs),
        verificationDebug: null,
        inferenceInputJson: '{}',
        ...emptyTrace,
        collapsedComposites: new Set(),
        navHistory: [{ view: { kind: 'top_graph' }, label: 'Top Graph' }],
        navCursor: 0,
      };

    case 'SET_JSON_EDITOR':
      return { ...state, showJsonEditor: action.visible };

    case 'LOCATE': {
      const selected = reducer(state, { type: 'SET_SELECTION', selection: action.selection });
      return showSelectionGraph(selected, 'locate');
    }

    case 'SET_SELECTION': {
      const selection = action.selection ?? graphDefault(state.navHistory[state.navCursor].view);
      // Opening an already inspected owner should not add an identical history entry.
      if (selection?.kind === 'composite' && state.selection?.kind === 'node' &&
          state.selection.id === selection.id &&
          (state.selection.compositePath ?? []).join('\0') === selection.compositePath?.join('\0')) return state;
      const history = state.selectionHistory.slice(0, state.selectionCursor + 1);
      return {
        ...state,
        selection,
        selectionHistory: [...history, selection],
        selectionCursor: history.length,
        selectionFollowsStep: false,
      };
    }

    case 'SET_STEP_SELECTION': {
      // Consecutive steps replace the entry the previous step pushed; the first
      // step after a user selection pushes, so "back" returns to what the user
      // had selected before playback took over.
      const keep = state.selectionFollowsStep ? state.selectionCursor : state.selectionCursor + 1;
      const history = state.selectionHistory.slice(0, keep);
      return {
        ...state,
        selection: action.selection,
        selectionHistory: [...history, action.selection],
        selectionCursor: history.length,
        selectionFollowsStep: true,
      };
    }

    case 'SELECTION_BACK':
    case 'SELECTION_FORWARD': {
      const cursor = state.selectionCursor + (action.type === 'SELECTION_BACK' ? -1 : 1);
      if (cursor < 0 || cursor >= state.selectionHistory.length) return state;
      const selection = state.selectionHistory[cursor];
      return showSelectionGraph({ ...state, selectionCursor: cursor, selection, selectionFollowsStep: false }, 'history');
    }

    case 'SET_VALIDATION':
      return { ...state, validation: action.validation, logs: appendLogs(state.logs, validationLogs(action.validation)) };

    case 'VERIFICATION_COMPLETED':
      if (action.model !== state.model) return state;
      return { ...state, logs: appendLogs(state.logs, verificationLogs(action.results)) };

    case 'ADD_LOG':
      return { ...state, logs: appendLogs(state.logs, [action.entry]) };

    case 'CLEAR_LOGS':
      return { ...state, logs: [] };

    case 'REPLACE_DEBUG_INPUT':
      return {
        ...state,
        panels: state.panels.bottom ? state.panels : { ...state.panels, bottom: true },
        bottomTab: 'debug',
        verificationDebug: action.verificationIndex === undefined ? null : { index: action.verificationIndex, json: action.json },
        inferenceInputJson: action.json,
        ...emptyTrace,
      };

    case 'SET_CAPTURE_LIMIT':
      return { ...state, ...emptyTrace, captureLimit: action.limit };

    case 'INFERENCE_ERROR':
      return { ...state, ...emptyTrace, inferenceError: action.message };

    case 'SET_INFERENCE_INPUT':
      return { ...state, ...emptyTrace, inferenceInputJson: action.json };

    case 'SET_INFERENCE_OUTPUT':
      return { ...state, inferenceOutputJson: action.json };

    case 'SET_RUNNING_INFERENCE':
      return { ...state, ...(action.running ? emptyTrace : {}), isRunningInference: action.running };

    case 'SELECT_DEBUG_ROW':
      return { ...state, debugSelection: action.selection };
    case 'SET_INFERENCE_STEPS': {
      const next = { ...state, debugSelection: null, inferenceSteps: action.steps, inferenceStepIdx: -1 };
      if (!action.steps?.length) return next;
      const view = state.navHistory[state.navCursor].view;
      if ('nodeName' in view) {
        const steps = resolveScopedSteps(action.steps, view.compositePath);
        const index = steps?.findIndex(s => s.nodeName === view.nodeName) ?? -1;
        return showStep(next, view.compositePath, Math.max(0, index));
      }
      return showStep(next, [], 0);
    }

    case 'TOGGLE_COMPOSITE_STEPS': {
      const step = resolveScopedSteps(state.inferenceSteps, action.path)?.[action.idx];
      if (!step?.children?.length) return state;
      const group = [...action.path, step.nodeName];
      const key = JSON.stringify(group);
      const collapsedComposites = new Set(state.collapsedComposites);
      const next = { ...state, collapsedComposites };
      if (collapsedComposites.delete(key)) return next;
      collapsedComposites.add(key);
      // Only move the cursor if the group would hide the active step.
      const current = graphPath(state.navHistory[state.navCursor].view);
      return group.every((name, i) => current[i] === name)
        ? showStep(next, action.path, action.idx) : next;
    }

    case 'SET_INFERENCE_STEP_IDX':
      return showStep(state, action.path ?? graphPath(state.navHistory[state.navCursor].view), action.idx);

    case 'STEP_OUT': {
      const view = state.navHistory[state.navCursor].view;
      if (view.kind !== 'composite' || !view.compositePath.length) return state;
      const path = view.compositePath.slice(0, -1);
      const cursor = state.navHistory.findIndex((entry, i) => i < state.navCursor &&
        (entry.view.kind === 'composite' || entry.view.kind === 'top_graph') &&
        graphPath(entry.view).join('\0') === path.join('\0'));
      return cursor < 0 ? navigate(state, graphHistory(state, path), path.length)
        : navigate(state, state.navHistory, cursor);
    }

    case 'NAV_PUSH': {
      const history = state.navHistory.slice(0, state.navCursor + 1);
      return navigate(state, [...history, action.entry], history.length);
    }
    case 'NAV_BACK':
      return navigate(state, state.navHistory, Math.max(0, state.navCursor - 1));
    case 'NAV_FORWARD':
      return navigate(state, state.navHistory, Math.min(state.navHistory.length - 1, state.navCursor + 1));
    case 'NAV_GOTO':
      return navigate(state, state.navHistory, Math.max(0, Math.min(state.navHistory.length - 1, action.cursor)));

    case 'TOGGLE_GRAPH_DIRECTION':
      return { ...state, graphDirection: state.graphDirection === 'LR' ? 'TB' : 'LR' };

    case 'SET_PANEL_VISIBLE':
      return { ...state, panels: { ...state.panels, [action.panel]: action.visible } };

    case 'SET_BOTTOM_TAB':
      return { ...state, bottomTab: action.tab };

    case 'RESIZE_INSPECTOR':
      return { ...state, inspectorWidth: panelSize('inspectorWidth', action.width) };

    case 'RESIZE_BOTTOM':
      return { ...state, bottomHeight: panelSize('bottomHeight', action.height) };

    default:
      return state;
  }
}

export const initialState: AppState = {
  modelRevision: 0,
  showJsonEditor: false,
  model: null,
  fileName: null,
  fileSize: null,
  fileSizeEstimated: false,
  selection: null,
  selectionHistory: [null],
  selectionCursor: 0,
  selectionFollowsStep: false,
  validation: null,
  logs: [],
  verificationDebug: null,
  inferenceInputJson: '{}',
  ...emptyTrace,
  collapsedComposites: new Set(),
  captureLimit: captureLimits[1] ?? captureLimits[0],
  isRunningInference: false,
  navHistory: [{ view: { kind: 'top_graph' }, label: 'Top Graph' }],
  navCursor: 0,
  ...defaultLayout,
};
