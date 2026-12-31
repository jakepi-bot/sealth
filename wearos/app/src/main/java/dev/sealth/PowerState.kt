package dev.sealth

import android.content.Context
import android.os.BatteryManager

/** Uploads are deferred until the watch is on charger power. */
object PowerState {
    fun isCharging(context: Context): Boolean {
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager ?: return false
        return bm.isCharging
    }
}