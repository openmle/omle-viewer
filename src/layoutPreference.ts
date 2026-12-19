export type BottomTab = 'logs' | 'inference' | 'debug';

export interface LayoutPreference {
  sidebarWidth: number;
  inspectorWidth: number;
  bottomHeight: number;
  bottomTab: BottomTab;
}

const key = 'omle-viewer.layout';
export const defaultLayout: LayoutPreference = {
  sidebarWidth: 240, inspectorWidth: 320, bottomHeight: 180, bottomTab: 'logs',
};

const ranges = {
  sidebarWidth: [180, 480],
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
      sidebarWidth: panelSize('sidebarWidth', saved.sidebarWidth),
      inspectorWidth: panelSize('inspectorWidth', saved.inspectorWidth),
      bottomHeight: panelSize('bottomHeight', saved.bottomHeight),
      bottomTab: saved.bottomTab === 'debug' || saved.bottomTab === 'inference' ? saved.bottomTab : 'logs',
    };
  } catch {
    return defaultLayout;
  }
}

export function saveLayout({ sidebarWidth, inspectorWidth, bottomHeight, bottomTab }: LayoutPreference) {
  try {
    window.localStorage.setItem(key, JSON.stringify({ sidebarWidth, inspectorWidth, bottomHeight, bottomTab }));
  } catch {
    // Embedded viewers can still resize and change tabs without storage access.
  }
}
