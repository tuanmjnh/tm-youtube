import { create } from 'zustand';
import type { StandaloneVideoTarget } from '@/modules/video/components/standalone-video-modal';

let onOpenVideoModalStopPlayback: (() => void) | null = null;

export function registerVideoModalStopper(stopper: (() => void) | null): void {
  onOpenVideoModalStopPlayback = stopper;
}

interface UiStoreState {
  commandOpen: boolean;
  fullPlayerOpen: boolean;
  queueSheetOpen: boolean;
  settingsSlideoverOpen: boolean;
  accountModalOpen: boolean;
  compactMode: boolean;
  videoModalTarget: StandaloneVideoTarget | null;
  setCommandOpen: (open: boolean) => void;
  setFullPlayerOpen: (open: boolean) => void;
  setQueueSheetOpen: (open: boolean) => void;
  setSettingsSlideoverOpen: (open: boolean) => void;
  setAccountModalOpen: (open: boolean) => void;
  setCompactMode: (compact: boolean) => void;
  openVideoModal: (target: StandaloneVideoTarget) => void;
  closeVideoModal: () => void;
}

export const useUiStore = create<UiStoreState>((set) => ({
  commandOpen: false,
  fullPlayerOpen: false,
  queueSheetOpen: false,
  settingsSlideoverOpen: false,
  accountModalOpen: false,
  compactMode: false,
  videoModalTarget: null,
  setCommandOpen: (open) => set({ commandOpen: open }),
  setFullPlayerOpen: (open) => set({ fullPlayerOpen: open }),
  setQueueSheetOpen: (open) => set({ queueSheetOpen: open }),
  setSettingsSlideoverOpen: (open) => set({ settingsSlideoverOpen: open }),
  setAccountModalOpen: (open) => set({ accountModalOpen: open }),
  setCompactMode: (compact) => set({ compactMode: compact }),
  openVideoModal: (target) => {
    onOpenVideoModalStopPlayback?.();
    set({
      videoModalTarget: target,
      fullPlayerOpen: false,
      queueSheetOpen: false,
    });
  },
  closeVideoModal: () => set({ videoModalTarget: null }),
}));
