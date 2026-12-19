// App state — loaded model, selection, validation results, execution logs.

import { sampleJson } from './inferenceForm.ts';
import { defaultLayout, panelSize, type BottomTab, type LayoutPreference } from './layoutPreference.ts';
import { loadLogs, validationLogs, verificationLogs } from './checkLogs.ts';
import type { CaseResult } from './runtimeVerification.ts';
import type { OMLEModel, StepSnapshot } from '@openmle/omle';
import type { ValidationResult } from '@openmle/omle';

// ── Drill-down navigation ─────────────────────────────────────────────────────

export type DrillView =
  | { kind: 'top_graph' }
  | { kind: 'composite'; compositePath: string[] }
  | { kind: 'tree_ensemble'; nodeName: string }
  | { kind: 'tree'; ensembleName: string; treeIndex: number }
  | { kind: 'clustering'; nodeName: string }
  | { kind: 'linear'; nodeName: string }
  | { kind: 'naive_bayes'; nodeName: string }
  | { kind: 'svm'; nodeName: string }
  | { kind: 'neural_network'; nodeName: string }
  | { kind: 'knn'; nodeName: string };

export interface NavEntry {
  view: DrillView;
  label: string;
}

// ── Selection ─────────────────────────────────────────────────────────────────

export type SelectionKind =
  | 'node'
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
  inferenceInputJson: string;
  inferenceOutputJson: string | null;
  isRunningInference: boolean;
  inferenceSteps: StepSnapshot[] | null;
  inferenceStepIdx: number;   // -1 = no active step
  navHistory: NavEntry[];
  navCursor: number;
}

// ── Actions ───────────────────────────────────────────────────────────────────

export type Action =
  | { type: 'LOAD_MODEL'; model: OMLEModel; fileName: string; validation: ValidationResult; fileSize?: number; fileSizeEstimated?: boolean }
  | { type: 'CLEAR_MODEL' }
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
  | { type: 'SET_INFERENCE_INPUT'; json: string }
  | { type: 'SET_INFERENCE_OUTPUT'; json: string | null }
  | { type: 'SET_RUNNING_INFERENCE'; running: boolean }
  | { type: 'SET_INFERENCE_STEPS'; steps: StepSnapshot[] | null }
  | { type: 'SET_INFERENCE_STEP_IDX'; idx: number }
  | { type: 'NAV_PUSH'; entry: NavEntry }
  | { type: 'NAV_BACK' }
  | { type: 'NAV_FORWARD' }
  | { type: 'NAV_GOTO'; cursor: number }
  | { type: 'RESIZE_SIDEBAR'; width: number }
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

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'LOAD_MODEL': {
      const initSel: Selection = { kind: 'overview', id: 'overview' };
      return {
        ...state,
        model: action.model,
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
        inferenceOutputJson: null,
        inferenceSteps: null,
        inferenceStepIdx: -1,
        navHistory: [{ view: { kind: 'top_graph' }, label: 'Top Graph' }],
        navCursor: 0,
      };
    }

    case 'CLEAR_MODEL':
      return {
        ...state,
        model: null,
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
        inferenceOutputJson: null,
      };

    case 'LOCATE': {
      const selected = reducer(state, { type: 'SET_SELECTION', selection: action.selection });
      const path = action.selection.compositePath ?? [];
      const current = state.navHistory[state.navCursor].view;
      if (current.kind === 'top_graph' && !path.length) return selected;
      if (current.kind === 'composite' && current.compositePath.join('\0') === path.join('\0')) return selected;
      // Rebuild the breadcrumbs through each enclosing composite.
      const navHistory = [state.navHistory[0]];
      path.forEach((label, i) => navHistory.push({
        label, view: { kind: 'composite', compositePath: path.slice(0, i + 1) },
      }));
      return { ...selected, navHistory, navCursor: path.length };
    }

    case 'SET_SELECTION': {
      const history = state.selectionHistory.slice(0, state.selectionCursor + 1);
      return {
        ...state,
        selection: action.selection,
        selectionHistory: [...history, action.selection],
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

    case 'SELECTION_BACK': {
      const cursor = Math.max(0, state.selectionCursor - 1);
      return { ...state, selectionCursor: cursor, selection: state.selectionHistory[cursor] ?? null, selectionFollowsStep: false };
    }

    case 'SELECTION_FORWARD': {
      const cursor = Math.min(state.selectionHistory.length - 1, state.selectionCursor + 1);
      return { ...state, selectionCursor: cursor, selection: state.selectionHistory[cursor] ?? null, selectionFollowsStep: false };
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
        bottomTab: 'debug',
        verificationDebug: action.verificationIndex === undefined ? null : { index: action.verificationIndex, json: action.json },
        inferenceInputJson: action.json,
        inferenceOutputJson: null,
        inferenceSteps: null,
        inferenceStepIdx: -1,
      };

    case 'SET_INFERENCE_INPUT':
      return { ...state, inferenceInputJson: action.json };

    case 'SET_INFERENCE_OUTPUT':
      return { ...state, inferenceOutputJson: action.json };

    case 'SET_RUNNING_INFERENCE':
      return { ...state, isRunningInference: action.running };

    case 'SET_INFERENCE_STEPS':
      return { ...state, inferenceSteps: action.steps, inferenceStepIdx: action.steps ? 0 : -1 };

    case 'SET_INFERENCE_STEP_IDX':
      return { ...state, inferenceStepIdx: action.idx };

    case 'NAV_PUSH': {
      const history = state.navHistory.slice(0, state.navCursor + 1);
      return { ...state, navHistory: [...history, action.entry], navCursor: history.length };
    }
    case 'NAV_BACK':
      return { ...state, navCursor: Math.max(0, state.navCursor - 1) };
    case 'NAV_FORWARD':
      return { ...state, navCursor: Math.min(state.navHistory.length - 1, state.navCursor + 1) };
    case 'NAV_GOTO':
      return { ...state, navCursor: Math.max(0, Math.min(state.navHistory.length - 1, action.cursor)) };

    case 'SET_BOTTOM_TAB':
      return { ...state, bottomTab: action.tab };

    case 'RESIZE_SIDEBAR':
      return { ...state, sidebarWidth: panelSize('sidebarWidth', action.width) };

    case 'RESIZE_INSPECTOR':
      return { ...state, inspectorWidth: panelSize('inspectorWidth', action.width) };

    case 'RESIZE_BOTTOM':
      return { ...state, bottomHeight: panelSize('bottomHeight', action.height) };

    default:
      return state;
  }
}

export const initialState: AppState = {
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
  inferenceOutputJson: null,
  isRunningInference: false,
  inferenceSteps: null,
  inferenceStepIdx: -1,
  navHistory: [{ view: { kind: 'top_graph' }, label: 'Top Graph' }],
  navCursor: 0,
  ...defaultLayout,
};
