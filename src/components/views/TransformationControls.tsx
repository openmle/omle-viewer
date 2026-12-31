import type { Node, OMLEModel, SerializedTensor, StepSnapshot } from '@openmle/omle';
import type { TransformationKind } from '../../modelViewer.ts';
import type { inputLayout } from '../../transformations.ts';
export { fmt, Results, Value } from './ViewerControls.tsx';

export type Props = { node: Node; model: OMLEModel; kind: TransformationKind };
export type Trace = Props & ReturnType<typeof inputLayout> & { step?: StepSnapshot; output?: SerializedTensor; row: number };
