import { Fragment, useContext } from 'react';
import { TraceSlot } from '../graph/AnalysisPanel.tsx';

export function ModelFeature({ index, name, tip = name }: { index: number; name: string; tip?: string }) {
  const trace = useContext(TraceSlot);
  // Allow wrapping at separators without inserting characters into copied names.
  const label = name.split(/(_+)/).map((part, i) => i % 2 ? <Fragment key={i}>{part}<wbr /></Fragment> : part);
  return <td className="feature-cell" title={tip}>
    {trace ? <button className="trace-slot" title={'Trace input feature · ' + tip}
      onClick={() => trace(index)}>{label}</button> : label}
  </td>;
}
