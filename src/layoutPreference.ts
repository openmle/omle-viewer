export type BottomTab = 'logs' | 'inference' | 'debug';

export type Panel = 'bottom' | 'inspector';

export interface LayoutPreference {
  graphDirection: 'LR' | 'TB';
  panels: Record<Panel, boolean>;
  inspectorWidth: number;
  bottomHeight: number;
  bottomTab: BottomTab;
}

const key = 'omle-viewer.layout';
export const defaultLayout: LayoutPreference = {
  graphDirection: 'LR',
  panels: { bottom: true, inspector: true },
  inspectorWidth: 320, bottomHeight: 180, bottomTab: 'logs',
};

const ranges = {
  inspectorWidth: [200, 600],
  bottomHeight: [80, 400],
};

export function panelSize(panel: keyof typeof ranges, value: unknown) {
  const [min, max] = ranges[panel];
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value)) : defaultLayout[panel];
}

export function loadLayout(): LayoutPreference {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    return {
      graphDirection: saved.graphDirection === 'TB' ? 'TB' : 'LR',
      // Layouts saved before the visibility controls have all panels open.
      panels: {
        bottom: saved.panels?.bottom !== false,
        inspector: saved.panels?.inspector !== false,
      },
      inspectorWidth: panelSize('inspectorWidth', saved.inspectorWidth),
      bottomHeight: panelSize('bottomHeight', saved.bottomHeight),
      bottomTab: saved.bottomTab === 'debug' || saved.bottomTab === 'inference' ? saved.bottomTab : 'logs',
    };
  } catch {
    return defaultLayout;
  }
}

export function saveLayout({ graphDirection, panels, inspectorWidth, bottomHeight, bottomTab }: LayoutPreference) {
  try {
    window.localStorage.setItem(key, JSON.stringify({ graphDirection, panels, inspectorWidth, bottomHeight, bottomTab }));
  } catch {
    // Embedded viewers can still resize and change tabs without storage access.
  }
}
