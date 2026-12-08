import { create } from 'zustand';

interface UiStoreState {
  commandOpen: boolean;
  fullPlayerOpen: boolean;
  queueSheetOpen: boolean;
  settingsSlideoverOpen: boolean;
  compactMode: boolean;
  setCommandOpen: (open: boolean) => void;
  setFullPlayerOpen: (open: boolean) => void;
  setQueueSheetOpen: (open: boolean) => void;
  setSettingsSlideoverOpen: (open: boolean) => void;
  setCompactMode: (compact: boolean) => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  commandOpen: false,
  fullPlayerOpen: false,
  queueSheetOpen: false,
  settingsSlideoverOpen: false,
  compactMode: false,
  setCommandOpen: (open) => set({ commandOpen: open }),
  setFullPlayerOpen: (open) => set({ fullPlayerOpen: open }),
  setQueueSheetOpen: (open) => set({ queueSheetOpen: open }),
  setSettingsSlideoverOpen: (open) => set({ settingsSlideoverOpen: open }),
  setCompactMode: (compact) => set({ compactMode: compact }),
}));
