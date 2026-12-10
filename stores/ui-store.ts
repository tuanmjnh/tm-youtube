import { create } from 'zustand';

interface UiStoreState {
  commandOpen: boolean;
  fullPlayerOpen: boolean;
  queueSheetOpen: boolean;
  settingsSlideoverOpen: boolean;
  accountModalOpen: boolean;
  compactMode: boolean;
  setCommandOpen: (open: boolean) => void;
  setFullPlayerOpen: (open: boolean) => void;
  setQueueSheetOpen: (open: boolean) => void;
  setSettingsSlideoverOpen: (open: boolean) => void;
  setAccountModalOpen: (open: boolean) => void;
  setCompactMode: (compact: boolean) => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  commandOpen: false,
  fullPlayerOpen: false,
  queueSheetOpen: false,
  settingsSlideoverOpen: false,
  accountModalOpen: false,
  compactMode: false,
  setCommandOpen: (open) => set({ commandOpen: open }),
  setFullPlayerOpen: (open) => set({ fullPlayerOpen: open }),
  setQueueSheetOpen: (open) => set({ queueSheetOpen: open }),
  setSettingsSlideoverOpen: (open) => set({ settingsSlideoverOpen: open }),
  setAccountModalOpen: (open) => set({ accountModalOpen: open }),
  setCompactMode: (compact) => set({ compactMode: compact }),
}));
