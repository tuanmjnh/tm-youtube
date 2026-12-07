import { create } from 'zustand';

interface UiStoreState {
  sidebarCollapsed: boolean;
  commandOpen: boolean;
  fullPlayerOpen: boolean;
  queueSheetOpen: boolean;
  settingsSlideoverOpen: boolean;
  compactMode: boolean;
  toggleSidebar: () => void;
  setCommandOpen: (open: boolean) => void;
  setFullPlayerOpen: (open: boolean) => void;
  setQueueSheetOpen: (open: boolean) => void;
  setSettingsSlideoverOpen: (open: boolean) => void;
  setCompactMode: (compact: boolean) => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  sidebarCollapsed: false,
  commandOpen: false,
  fullPlayerOpen: false,
  queueSheetOpen: false,
  settingsSlideoverOpen: false,
  compactMode: false,
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setCommandOpen: (open) => set({ commandOpen: open }),
  setFullPlayerOpen: (open) => set({ fullPlayerOpen: open }),
  setQueueSheetOpen: (open) => set({ queueSheetOpen: open }),
  setSettingsSlideoverOpen: (open) => set({ settingsSlideoverOpen: open }),
  setCompactMode: (compact) => set({ compactMode: compact }),
}));
