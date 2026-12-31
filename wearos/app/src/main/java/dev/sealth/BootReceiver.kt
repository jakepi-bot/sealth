package dev.sealth

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Restores the Health Services passive listener after reboot. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        runCatching { HealthService.start(context) }
    }
}
