package com.tmyoutube.companion.playback

/**
 * Pure generation & lifecycle command validator so stale WebView async commands
 * cannot override a newer user play/stop selection.
 */
class PlaybackCommandRouter {
    private var activeGeneration: Long = 0L

    @Synchronized
    fun currentGeneration(): Long = activeGeneration

    @Synchronized
    fun acceptCommand(commandGeneration: Long, advancesGeneration: Boolean): Boolean {
        if (commandGeneration < 0L) return false
        if (advancesGeneration) {
            if (commandGeneration in 1L until activeGeneration) {
                return false
            }
            activeGeneration = maxOf(activeGeneration, commandGeneration)
            return true
        }
        if (commandGeneration == 0L) return true
        return commandGeneration >= activeGeneration
    }

    @Synchronized
    fun reset() {
        activeGeneration = 0L
    }
}
