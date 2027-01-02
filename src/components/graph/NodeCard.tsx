// SVG node card renderer for the graph canvas.

import React from 'react';
import { formatDuration } from '../shared/formatDuration.ts';
import { FONT } from '../typography.ts';
import type { GNode } from './layout.ts';
import { CHAR_W, DIM, typeLabel } from './layout.ts';
import { TreeEnsembleIconSvg, NeuralNetworkIconSvg } from '../shared/OMLEIcon.tsx';

const FEATURE_ROW_H = DIM.TERMINAL_FEATURE_H;

interface NodeCardProps {
  node: GNode;
  detail: 'overview' | 'summary' | 'full';
  breakpoint: boolean;
  timing?: { heat: string; time: number; share: number };
  selected: boolean;
  dimmed: boolean;
  hovered: boolean;
  inferenceState?: 'active' | 'done';
  direction?: 'LR' | 'TB';
  onHover: (id: string) => void;
  onLeave: () => void;
  onClick: () => void;
  viewer?: { label: string; open: () => void };
  onToggleCollapse: () => void;
}

const COLOR = {
  bg: 'var(--t-node)',
  bgInput: 'var(--t-node-in)',
  bgOutput: 'var(--t-node-out)',
  border: 'var(--t-trim)',
  borderSelected: 'var(--t-node-sel)',
  headerNode: 'var(--t-node-hdr)',
  headerInput: 'var(--t-node-hdr-in)',
  headerOutput: 'var(--t-node-hdr-out)',
  portCircle: 'var(--t-node-port)',
  portCircleHover: 'var(--t-node-port-h)',
  text: 'var(--t-node-text)',
  textDim: 'var(--t-node-dim)',
  labelInput: 'var(--t-node-lbl-in)',
  labelOutput: 'var(--t-node-lbl-out)',
  labelNode: 'var(--t-node-lbl)',
  badge: 'var(--t-node-badge)',
  badgeBorder: 'var(--t-node-badge-b)',
  badgeError: 'var(--t-node-err)',
  badgeBorderError: 'var(--t-node-err-b)',
  badgeWarn: 'var(--t-node-warn)',
  badgeBorderWarn: 'var(--t-node-warn-b)',
  shadow: 'var(--t-node-shadow)',
  dimOpacity: 'var(--t-node-dim-opacity)',
  composite: 'var(--t-node-comp)',
} as const;

export function NodeCard({
  node, detail, breakpoint, timing, selected, dimmed, inferenceState, direction = 'LR',
  hovered, onHover, onLeave, onClick, onToggleCollapse, viewer,
}: NodeCardProps) {
  const borderColor = inferenceState === 'active' ? 'var(--t-current-step)'
    : inferenceState === 'done' ? 'var(--t-edge-out)'
    : selected || hovered ? COLOR.borderSelected
    : COLOR.border;

  const strokeWidth = hovered ? (selected ? 2.5 : 2)
    : selected ? 'var(--t-node-selected-width, 1.5)' : 1;
  const card = { node, selected, direction, borderColor, strokeWidth };
  const visibleDetail = selected || hovered ? 'full' : detail;

  return (
    <g
      data-node={node.id}
      aria-current={inferenceState === 'active' ? 'step' : undefined}
      data-heat={timing?.heat}
      data-detail={visibleDetail}
      data-hovered={hovered || undefined}
      className={selected ? 'node-selected' : dimmed ? 'node-dimmed' : undefined}
      style={{ cursor: 'pointer' }}
      opacity={dimmed && !hovered ? COLOR.dimOpacity : 1}
      onMouseEnter={() => onHover(node.id)}
      onMouseLeave={onLeave}
      onClick={onClick}
    >
      {(timing || node.modelNode?.composite) && <title>
        {node.label}
        {timing && ` · ${formatDuration(timing.time)} · ${(100 * timing.share).toFixed(1)}% of node time`}
        {node.modelNode?.composite && ' · Double-click to open the composite graph'}
      </title>}
      {inferenceState === 'active' && (
        <rect x={node.x} y={node.y} width={node.w} height={node.h} rx={8}
          fill="none" stroke="var(--t-current-step)" strokeWidth={12} opacity={0.2}
          vectorEffect="non-scaling-stroke" pointerEvents="none" />
      )}
      {visibleDetail !== 'full'
        ? <CompactCard {...card} overview={detail === 'overview'} inferenceState={inferenceState} />
        : node.kind === 'node'
          ? <ModelNodeCard {...card} inferenceState={inferenceState} onToggleCollapse={onToggleCollapse} />
          : <TerminalCard {...card} />}
      {node.kind === 'node' && !node.collapsed && visibleDetail !== 'overview' && (
        <OutputRows {...card} />
      )}
      {timing && <rect x={node.x - 3} y={node.y - 3} width={node.w + 6} height={node.h + 6}
        rx={11} fill="none" stroke="var(--heat)" strokeWidth={5} pointerEvents="none" />}
      {viewer && (
        <g className="node-viewer" transform={`translate(${node.x + node.w - 66} ${node.y + 24})`}
          role="button" tabIndex={0} aria-label={'Open viewer for ' + viewer.label}
          onPointerDown={e => e.stopPropagation()}
          onDoubleClick={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); viewer.open(); }}
          onKeyDown={e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) viewer.open();
          }}>
          <title>Open viewer for {viewer.label}</title>
          <rect width={48} height={20} rx={5} />
          <path d="M4 10Q10 1 16 10Q10 19 4 10Z" stroke="currentColor" strokeWidth={1.4} fill="none" />
          <circle cx={10} cy={10} r={2.1} fill="currentColor" />
          <text x={20} y={14} fontSize={FONT.caption} fontWeight={600} fill="currentColor">View</text>
        </g>
      )}
      {breakpoint && <circle className="node-breakpoint" cx={node.x + 4} cy={node.y + 3}
        r={9} fill="var(--t-err)" stroke="var(--t-bg)" strokeWidth={2}>
        <title>Playback breakpoint</title>
      </circle>}
    </g>
  );
}

interface CardProps {
  node: GNode;
  selected: boolean;
  direction: 'LR' | 'TB';
  borderColor: string;
  strokeWidth: number | string;
}

// Retain the layout and edge anchors across zoom levels. Hover or
// selection reveals the full card without shifting its neighbors.
function CompactCard({ node, overview, inferenceState, borderColor }: CardProps & {
  overview: boolean; inferenceState: NodeCardProps['inferenceState'];
}) {
  const { x, y, w, h, kind, label, icon, bodyType } = node;
  const terminal = kind !== 'node';
  const bg = kind === 'input' ? COLOR.headerInput : kind === 'output' ? COLOR.headerOutput : COLOR.headerNode;
  const color = kind === 'input' ? COLOR.labelInput : kind === 'output' ? COLOR.labelOutput : COLOR.labelNode;
  const type = bodyType ?? node.modelNode?.op ?? '';
  const size = overview ? 23 : 17;
  const title = overview && !terminal ? icon + ' ' + type : label;
  const subtitle = !overview && !terminal ? type : '';
  return <>
    <title>{label}{type && ' · ' + type}</title>
    <rect className="node-border" x={x} y={y} width={w} height={h} rx={10} fill={bg}
      stroke={borderColor} strokeWidth={inferenceState ? 4 : 2} />
    <text x={x + w / 2} y={y + (subtitle ? 19 : h / 2 + size / 3)} textAnchor="middle"
      fontSize={size} fontWeight="600" fill={color}>{truncate(title, Math.floor((w - 20) / (size * .62)))}</text>
    {subtitle && <text x={x + 13} y={y + 39}
      fontSize={15} fill="var(--t-text3)">{truncate(subtitle, 16)}</text>}
    {(node.hasErrors || node.hasWarnings) && <WarnBadge x={x + w - 8} y={y + 6} isError={node.hasErrors} />}
  </>;
}

// ── Terminal card (input/output) ──────────────────────────────────────────────

function TerminalCard({ node, selected, borderColor, strokeWidth, direction }: CardProps) {
  const { x, y, w, kind, label, portY, featureLabels, featureDtypes } = node;
  const isInput = kind === 'input';
  const bg = isInput ? COLOR.bgInput : COLOR.bgOutput;
  const headerBg = isInput ? COLOR.headerInput : COLOR.headerOutput;
  const labelColor = isInput ? COLOR.labelInput : COLOR.labelOutput;
  const termType = node.terminalType;
  const typeText = typeLabel(termType);
  const typeBadgeColor = dtypeColor(termType?.dtype ?? '');

  // Feature rows sit below the header; header height is always TERMINAL_H
  const headerH = DIM.TERMINAL_H;
  const totalH = node.h;

  return (
    <>
      {/* Drop shadow */}
      <rect x={x + 2} y={y + 2} width={w} height={totalH} rx={8} fill={COLOR.shadow} />
      {/* Main bg (fill only — border drawn last so header fill can't obscure it) */}
      <rect x={x} y={y} width={w} height={totalH} rx={8} fill={bg} />
      {/* Header strip */}
      <path
        className="node-header"
        d={`M ${x+8},${y} H ${x+w-8} A 8,8,0,0,1,${x+w},${y+8} V ${y+headerH} H ${x} V ${y+8} A 8,8,0,0,1,${x+8},${y} Z`}
        fill={headerBg}
      />
      {/* Border drawn on top of all fills */}
      <rect className="node-border" x={x} y={y} width={w} height={totalH} rx={8} fill="none"
        stroke={borderColor} strokeWidth={strokeWidth} />
      {/* Divider below header (only when features present) */}
      {featureLabels && featureLabels.length > 0 && (
        <line x1={x} y1={y + headerH} x2={x + w} y2={y + headerH}
          stroke={borderColor} strokeWidth={0.5} opacity={0.5} />
      )}

      {/* Direction arrow */}
      <text x={isInput ? x + 10 : x + w - 10} y={y + 10}
        textAnchor={isInput ? 'start' : 'end'}
        fill={labelColor} fontSize={9} opacity="var(--t-node-arrow-opacity)"
      >{isInput ? '▶' : '◀'}</text>

      {/* Label */}
      <text x={x + w / 2} y={y + 27}
        textAnchor="middle" fill={labelColor} fontSize={FONT.body} fontFamily="monospace"
      >{truncate(label, Math.floor((w - 24) / CHAR_W.name))}</text>

      {/* Type badge */}
      {typeText && (
        <text x={x + w / 2} y={y + headerH - 10} textAnchor="middle"
          fill={typeBadgeColor} fontSize={FONT.caption} fontFamily="monospace">
          {truncate(typeText, Math.floor((w - 20) / CHAR_W.type))}
        </text>
      )}

      {/* Feature labels */}
      {featureLabels && featureLabels.map((lbl, i) => (
        <text
          key={i}
          x={x + 10}
          y={y + headerH + i * FEATURE_ROW_H + 12}
          fill={dtypeColor(featureDtypes?.[i] ?? '')}
          fontSize={FONT.caption}
          fontFamily="monospace"
        >{truncate(lbl, Math.floor((w - 20) / CHAR_W.type))}</text>
      ))}

      {isInput && !!node.hiddenFeatureCount && (
        <text x={x + 10} y={y + totalH - FEATURE_ROW_H + 12}
          fill={labelColor} fontSize={FONT.caption} fontWeight="600">
          +{node.hiddenFeatureCount} more
        </text>
      )}

      {/* Port circle — LR: left/right edges; TB: top/bottom edges */}
      {direction === 'TB' ? (
        <circle
          cx={x + w / 2}
          cy={isInput ? y + totalH : y}
          r={DIM.PORT_R}
          fill={selected ? COLOR.portCircleHover : COLOR.portCircle}
          stroke={borderColor} strokeWidth={0.5} />
      ) : isInput ? (
        <circle cx={x + w} cy={y + portY} r={DIM.PORT_R}
          fill={selected ? COLOR.portCircleHover : COLOR.portCircle}
          stroke={borderColor} strokeWidth={0.5} />
      ) : (
        <circle cx={x} cy={y + portY} r={DIM.PORT_R}
          fill={selected ? COLOR.portCircleHover : COLOR.portCircle}
          stroke={borderColor} strokeWidth={0.5} />
      )}
    </>
  );
}

// ── Model node card ───────────────────────────────────────────────────────────

function ModelNodeCard({
  node, selected, borderColor, strokeWidth, inferenceState, direction,
  onToggleCollapse,
}: CardProps & Pick<NodeCardProps, 'inferenceState' | 'onToggleCollapse'>) {
  const { x, y, w, h, label, bodyType, icon, isComposite, collapsed, hasErrors, hasWarnings } = node;

  return (
    <>
      {/* Composite stacked shadow effect */}
      {isComposite && (
        <>
          <rect x={x + 4} y={y + 4} width={w} height={h} rx={6}
            fill="none" stroke={COLOR.border} strokeWidth={0.5} opacity={0.4} />
          <rect x={x + 2} y={y + 2} width={w} height={h} rx={6}
            fill="none" stroke={COLOR.border} strokeWidth={0.5} opacity={0.6} />
        </>
      )}

      {/* Drop shadow */}
      <rect x={x + 2} y={y + 3} width={w} height={h} rx={6} fill={COLOR.shadow} />

      {/* Card bg (fill only) */}
      <rect x={x} y={y} width={w} height={h} rx={6}
        fill={isComposite ? COLOR.composite : COLOR.bg} />
      {inferenceState === 'done' && (
        <rect x={x} y={y} width={w} height={h} rx={6} fill="var(--t-node-done)" />
      )}

      {/* Header */}
      <path
        className="node-header"
        d={`M ${x+6},${y} H ${x+w-6} A 6,6,0,0,1,${x+w},${y+6} V ${y+DIM.NODE_HEADER_H} H ${x} V ${y+6} A 6,6,0,0,1,${x+6},${y} Z`}
        fill={COLOR.headerNode}
      />

      {/* Border drawn on top of all fills */}
      <rect className="node-border" x={x} y={y} width={w} height={h} rx={6}
        fill="none" stroke={borderColor} strokeWidth={strokeWidth} />

      {/* Header divider */}
      <line x1={x} y1={y + DIM.NODE_HEADER_H} x2={x + w} y2={y + DIM.NODE_HEADER_H}
        stroke={COLOR.border} strokeWidth={0.5} />

      {/* Icon */}
      {node.modelNode?.neural_network
        ? <NeuralNetworkIconSvg x={x + 4} y={y + 5} size={14} />
        : node.modelNode?.tree_ensemble
        ? <TreeEnsembleIconSvg x={x + 4} y={y + 5} size={14} />
        : <text x={x + 6} y={y + 18} fontSize={FONT.body} fill="var(--t-text3)">{icon}</text>
      }

      {/* Node label */}
      <text x={x + 26} y={y + 18}
        fill={COLOR.labelNode} fontSize={FONT.body} fontFamily="monospace" fontWeight="500"
      >{truncate(label, 20)}</text>

      {/* Body type badge */}
      {bodyType && (
        <BodyBadge x={x + 26} y={y + 37} text={bodyType} />
      )}
      {/* Warnings/errors badge */}
      {hasErrors && <WarnBadge x={x + w - 10} y={y + 8} isError />}
      {!hasErrors && hasWarnings && <WarnBadge x={x + w - 10} y={y + 8} isError={false} />}

      {/* TB: single output port at bottom center */}
      {direction === 'TB' && (
        <circle cx={x + w / 2} cy={y + h} r={DIM.PORT_R}
          fill={selected ? COLOR.portCircleHover : COLOR.portCircle}
          stroke={borderColor} strokeWidth={0.5} />
      )}

      {/* Input port — LR: left edge; TB: top center */}
      {direction === 'TB' ? (
        <circle cx={x + w / 2} cy={y} r={DIM.PORT_R}
          fill={selected ? COLOR.portCircleHover : COLOR.portCircle}
          stroke={borderColor} strokeWidth={0.5} />
      ) : (
        <circle cx={x} cy={y + node.inPortY} r={DIM.PORT_R}
          fill={selected ? COLOR.portCircleHover : COLOR.portCircle}
          stroke={borderColor} strokeWidth={0.5} />
      )}

      {/* Collapse button */}
      <g
        style={{ cursor: 'pointer' }}
        onPointerDown={e => e.stopPropagation()}
        onClick={e => { e.stopPropagation(); onToggleCollapse(); }}
        onDoubleClick={e => e.stopPropagation()}
      >
        <circle cx={x + w - 8} cy={y + DIM.NODE_HEADER_H - 8} r={6}
          fill={COLOR.badge} stroke={COLOR.badgeBorder} strokeWidth={0.5} />
        <text x={x + w - 8} y={y + DIM.NODE_HEADER_H - 4}
          textAnchor="middle" fill="var(--t-text4)" fontSize={8}
        >{collapsed ? '▶' : '▼'}</text>
      </g>
    </>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

// Both layouts reserve a row per output. Top-down edges share the bottom connector.
function OutputRows({ node, direction, selected, borderColor }: CardProps) {
  const { x, y, w } = node;
  return node.outPorts.map((port, i) => {
    // Reserve separate space for the shape and the right-aligned name.
    const type = typeLabel(port.type);
    const typeChars = Math.min(type.length, 15);
    const nameChars = Math.floor((w - 32 - typeChars * CHAR_W.type) / CHAR_W.port);
    return (
      <g key={i}>
        {i % 2 === 1 && (
          <rect x={x} y={y + DIM.NODE_HEADER_H + i * DIM.NODE_PORT_H}
            width={w} height={DIM.NODE_PORT_H} fill="rgba(255,255,255,0.015)" />
        )}
        <text
          x={x + w - 14}
          y={y + port.py + 4}
          textAnchor="end"
          fill="var(--t-node-dim)"
          fontSize={FONT.small}
          fontFamily="monospace"
        >{truncate(port.name, nameChars)}</text>
        {port.type && (
          <text x={x + 8} y={y + port.py + 4} fill={dtypeColor(port.type.dtype)} fontSize={FONT.caption} fontFamily="monospace">
            {truncate(type, typeChars)}
          </text>
        )}
        {direction === 'LR' && (
          <circle cx={x + w} cy={y + port.py} r={DIM.PORT_R}
            fill={selected ? COLOR.portCircleHover : COLOR.portCircle}
            stroke={borderColor} strokeWidth={0.5} />
        )}
      </g>
    );
  });
}

function BodyBadge({ x, y, text }: { x: number; y: number; text: string }) {
  const w = Math.min(text.length, 18) * CHAR_W.type + 10;
  return (
    <g>
      <rect x={x - 2} y={y - 12} width={w} height={16} rx={3}
        fill={COLOR.badge} stroke={COLOR.badgeBorder} strokeWidth={0.5} />
      <text x={x - 2 + w / 2} y={y} textAnchor="middle" fill="var(--t-text4)" fontSize={FONT.caption} fontFamily="monospace">{truncate(text, 18)}</text>
    </g>
  );
}

function WarnBadge({ x, y, isError }: { x: number; y: number; isError: boolean }) {
  return (
    <g>
      <circle cx={x} cy={y} r={6}
        fill={isError ? COLOR.badgeError : COLOR.badgeWarn}
        stroke={isError ? COLOR.badgeBorderError : COLOR.badgeBorderWarn}
        strokeWidth={0.5} />
      <text x={x} y={y + 4} textAnchor="middle" fontSize={8} fill={isError ? 'var(--t-err)' : 'var(--t-warn)'}>
        {isError ? '!' : '⚠'}
      </text>
    </g>
  );
}


function dtypeColor(dtype: string): string {
  if (dtype.startsWith('INT') || dtype.startsWith('UINT')) return 'var(--t-edge-out)';
  if (dtype === 'STRING') return 'var(--t-warn)';
  if (dtype === 'BOOL') return 'var(--t-accent2)';
  return 'var(--t-node-dim)';
}

function truncate(s: string, max: number) {
  return s.length > max ? <><title>{s}</title>{s.slice(0, max - 1)}…</> : s;
}
