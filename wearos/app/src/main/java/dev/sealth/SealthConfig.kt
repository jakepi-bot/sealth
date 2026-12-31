package dev.sealth

import android.content.Context

/**
 * Persisted connection settings (SharedPreferences "sealth").
 * Read at upload time, so saving a new server/token applies without reinstalling.
 */
object SealthConfig {
    const val PREFS = "sealth"
    private const val KEY_BASE = "server_base"
    private const val KEY_TOKEN = "server_token"

    fun baseUrl(context: Context): String? =
        prefs(context).getString(KEY_BASE, null)?.takeIf { it.isNotBlank() }

    fun token(context: Context): String =
        prefs(context).getString(KEY_TOKEN, "") ?: ""

    fun isConfigured(context: Context): Boolean =
        baseUrl(context) != null && token(context).isNotBlank()

    fun save(context: Context, base: String, token: String) {
        prefs(context).edit()
            .putString(KEY_BASE, base)
            .putString(KEY_TOKEN, token)
            .apply()
    }

    fun clear(context: Context) {
        prefs(context).edit().remove(KEY_BASE).remove(KEY_TOKEN).apply()
    }

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
