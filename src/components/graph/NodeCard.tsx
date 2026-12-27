// SVG node card renderer for the graph canvas.

import React from 'react';
import { FONT } from '../typography.ts';
import type { GNode } from './layout.ts';
import { CHAR_W, DIM, typeLabel } from './layout.ts';
import { TreeEnsembleIconSvg, NeuralNetworkIconSvg } from '../shared/OMLEIcon.tsx';

const FEATURE_ROW_H = DIM.TERMINAL_FEATURE_H;

interface NodeCardProps {
  node: GNode;
  selected: boolean;
  dimmed: boolean;
  hovered: boolean;
  inferenceState?: 'active' | 'done';
  direction?: 'LR' | 'TB';
  onHover: (id: string) => void;
  onLeave: () => void;
  onClick: () => void;
  onEnterComposite?: () => void;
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
  node, selected, dimmed, inferenceState, direction = 'LR',
  hovered, onHover, onLeave, onClick, onEnterComposite, onToggleCollapse,
}: NodeCardProps) {
  const borderColor = inferenceState === 'active' ? 'var(--t-accent2)'
    : inferenceState === 'done' ? 'var(--t-edge-out)'
    : selected || hovered ? COLOR.borderSelected
    : COLOR.border;

  const strokeWidth = hovered ? (selected ? 2.5 : 2)
    : selected ? 'var(--t-node-selected-width, 1.5)' : 1;
  const card = { node, selected, direction, borderColor, strokeWidth };

  return (
    <g
      data-node={node.id}
      data-hovered={hovered || undefined}
      className={selected ? 'node-selected' : dimmed ? 'node-dimmed' : undefined}
      style={{ cursor: 'pointer' }}
      opacity={dimmed && !hovered ? COLOR.dimOpacity : 1}
      onMouseEnter={() => onHover(node.id)}
      onMouseLeave={onLeave}
      onClick={onClick}
    >
      {node.kind === 'input' || node.kind === 'output' ? (
        <TerminalCard {...card} />
      ) : (
        <ModelNodeCard
          {...card}
          inferenceState={inferenceState}
          onEnterComposite={onEnterComposite}
          onToggleCollapse={onToggleCollapse}
        />
      )}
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
  onEnterComposite, onToggleCollapse,
}: CardProps & Pick<NodeCardProps, 'inferenceState' | 'onEnterComposite' | 'onToggleCollapse'>) {
  const { x, y, w, h, label, bodyType, icon, outPorts, isComposite, collapsed, hasErrors, hasWarnings } = node;

  return (
    <>
      {/* Inference: active glow */}
      {inferenceState === 'active' && (
        <rect x={x - 3} y={y - 3} width={w + 6} height={h + 6} rx={8}
          fill="none" stroke="var(--t-accent2)" strokeWidth={2} opacity={0.5} />
      )}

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

      {/* Warnings/errors badge — shift left when composite icon occupies top-right */}
      {hasErrors && <WarnBadge x={x + w - (isComposite ? 24 : 10)} y={y + 8} isError />}
      {!hasErrors && hasWarnings && <WarnBadge x={x + w - (isComposite ? 24 : 10)} y={y + 8} isError={false} />}

      {/* Output ports */}
      {!collapsed && direction === 'LR' && outPorts.map((port, i) => {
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
            {/* Port circle on right edge */}
            <circle cx={x + w} cy={y + port.py} r={DIM.PORT_R}
              fill={selected ? COLOR.portCircleHover : COLOR.portCircle}
              stroke={borderColor} strokeWidth={0.5} />
          </g>
        );
      })}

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
      >
        <circle cx={x + w - 8} cy={y + DIM.NODE_HEADER_H - 8} r={6}
          fill={COLOR.badge} stroke={COLOR.badgeBorder} strokeWidth={0.5} />
        <text x={x + w - 8} y={y + DIM.NODE_HEADER_H - 4}
          textAnchor="middle" fill="var(--t-text4)" fontSize={8}
        >{collapsed ? '▶' : '▼'}</text>
      </g>

      {/* Enter composite button — top right of header */}
      {isComposite && (
        <g
          style={{ cursor: 'pointer' }}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); onEnterComposite?.(); }}
        >
          <circle cx={x + w - 10} cy={y + 8} r={6}
            fill={COLOR.badge} stroke={COLOR.badgeBorder} strokeWidth={0.5} />
          <text x={x + w - 10} y={y + 12}
            textAnchor="middle" fill="var(--t-accent)" fontSize={8}>⊕</text>
        </g>
      )}
    </>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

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
