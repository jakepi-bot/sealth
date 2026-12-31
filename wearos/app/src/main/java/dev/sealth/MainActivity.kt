package dev.sealth

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.BatteryManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.util.Locale
import kotlin.math.roundToInt

/** Sealth: health-only Wear OS app; pulls built-in Health Services data and uploads it while charging. */
class MainActivity : Activity() {
    private lateinit var statusHero: LinearLayout
    private lateinit var statusDot: View
    private lateinit var statusTitle: TextView
    private lateinit var statusSub: TextView
    private lateinit var pulse: PulseView

    private lateinit var listenerVal: TextView
    private lateinit var uploadsRowVal: TextView
    private lateinit var queueVal: TextView
    private lateinit var lastDataVal: TextView
    private lateinit var lastUploadVal: TextView
    private lateinit var resultVal: TextView
    private lateinit var rowsVal: TextView
    private lateinit var typesVal: TextView

    private lateinit var permBtn: Button
    private lateinit var syncBtn: Button
    private lateinit var battBtn: Button
    private lateinit var serverVal: TextView
    private lateinit var setupBtn: Button

    private val handler = Handler(Looper.getMainLooper())
    private val refreshRunnable = object : Runnable {
        override fun run() {
            refresh()
            handler.postDelayed(this, 1000L)
        }
    }

    // Pure black canvas, tonal surfaces, amber health accent.
    private val surface = Color.parseColor("#0D1B20")
    private val surfaceHigh = Color.parseColor("#152A30")
    private val heroSurface = Color.parseColor("#221B0E")
    private val dividerColor = Color.parseColor("#163038")
    private val textColor = Color.parseColor("#F4F9F8")
    private val secondary = Color.parseColor("#C6D7D8")
    private val muted = Color.parseColor("#94AAAD")
    private val mint = Color.parseColor("#6FE7C6")
    private val amber = Color.parseColor("#FFC66D")
    private val amberSurface = Color.parseColor("#30270F")
    private val amberInk = Color.parseColor("#2A1C00")
    private val coral = Color.parseColor("#FF8A8A")
    private val coralSurface = Color.parseColor("#341A21")

    private val normal: Typeface get() = Typeface.create("sans-serif", Typeface.NORMAL)
    private val medium: Typeface get() = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    private val bold: Typeface get() = Typeface.create("sans-serif", Typeface.BOLD)

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).roundToInt()

    private fun rounded(
        color: Int,
        radiusDp: Int,
        strokeColor: Int = 0,
        strokeWidthDp: Float = 1f
    ): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(radiusDp).toFloat()
        setColor(color)
        if (strokeColor != 0) setStroke(dp(strokeWidthDp.roundToInt()).coerceAtLeast(1), strokeColor)
    }

    private fun circle(color: Int): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(color)
    }

    private fun watchButton(label: String, heightDp: Int): Button = Button(this).apply {
        text = label
        textSize = 14.5f
        isAllCaps = false
        includeFontPadding = false
        typeface = medium
        minHeight = dp(heightDp)
        minimumHeight = dp(heightDp)
        minWidth = 0
        minimumWidth = 0
        maxLines = 2
        gravity = Gravity.CENTER
        letterSpacing = 0f
        setPadding(dp(12), 2, dp(12), 2)
        compoundDrawablePadding = dp(7)
        elevation = 0f
        stateListAnimator = null
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(heightDp)
        ).apply { topMargin = dp(8) }
    }

    private fun styleAmberFilled(button: Button) {
        button.background = rounded(amber, 26)
        button.setTextColor(amberInk)
        button.compoundDrawableTintList = ColorStateList.valueOf(amberInk)
        button.alpha = 1f
    }

    private fun styleTonal(
        button: Button,
        text: Int = textColor,
        fill: Int = surfaceHigh,
        disabled: Boolean = false
    ) {
        if (disabled) {
            button.background = rounded(surface, 24)
            button.setTextColor(Color.parseColor("#B8C9CB"))
            button.compoundDrawableTintList = ColorStateList.valueOf(Color.parseColor("#B8C9CB"))
            button.alpha = 0.9f
        } else {
            button.background = rounded(fill, 24)
            button.setTextColor(text)
            button.compoundDrawableTintList = ColorStateList.valueOf(text)
            button.alpha = 1f
        }
    }

    private fun styleQuiet(button: Button) {
        button.background = rounded(Color.TRANSPARENT, 24)
        button.setTextColor(Color.parseColor("#A4C4BF"))
        button.alpha = 1f
    }

    private fun label(
        text: String,
        color: Int = textColor,
        sizeSp: Float = 13f,
        face: Typeface = medium
    ): TextView = TextView(this).apply {
        this.text = text
        this.textSize = sizeSp
        setTextColor(color)
        typeface = face
        includeFontPadding = false
        letterSpacing = 0.01f
    }

    private fun overline(text: String, color: Int): TextView = label(text, color, 13f).apply {
        letterSpacing = 0.14f
        setPadding(dp(4), 0, 0, 0)
    }

    private fun divider(): View = View(this).apply {
        setBackgroundColor(dividerColor)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            1
        )
    }

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = rounded(surface, 24)
        setPadding(dp(14), dp(5), dp(14), dp(5))
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(6) }
    }

    private fun metricRow(
        parent: LinearLayout,
        labelText: String,
        valueColor: Int = textColor,
        valueSizeSp: Float = 14f,
        first: Boolean = false
    ): TextView {
        if (!first) parent.addView(divider())
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(6), 0, dp(6))
        }
        val key = TextView(this).apply {
            text = labelText
            textSize = 13f
            setTextColor(muted)
            typeface = normal
            includeFontPadding = false
            maxLines = 1
            letterSpacing = 0.01f
        }
        val value = TextView(this).apply {
            text = "—"
            textSize = valueSizeSp
            setTextColor(valueColor)
            typeface = medium
            includeFontPadding = false
            gravity = Gravity.END
            maxLines = 4
            setLineSpacing(dp(2).toFloat(), 1f)
        }
        row.addView(key)
        row.addView(value, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
            marginStart = dp(10)
        })
        parent.addView(row)
        return value
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.BLACK

        val scroll = ScrollView(this).apply {
            isFillViewport = false
            isVerticalScrollBarEnabled = true
            scrollBarStyle = View.SCROLLBARS_INSIDE_OVERLAY
            isScrollbarFadingEnabled = true
            overScrollMode = View.OVER_SCROLL_ALWAYS
            setBackgroundColor(Color.BLACK)
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            setPadding(dp(14), dp(28), dp(14), dp(64))
        }

        // Brand: heart-pulse mark + name + descriptor.
        val brand = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
        }
        val brandRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        brandRow.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_brand_heart)
            layoutParams = LinearLayout.LayoutParams(dp(24), dp(24))
        })
        brandRow.addView(label("Sealth", textColor, 20f, bold).apply {
            letterSpacing = 0f
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginStart = dp(6) }
        })
        brand.addView(brandRow)
        brand.addView(label("SELF-HOSTED HEALTH", muted, 13f, medium).apply {
            letterSpacing = 0.14f
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(2) }
        })

        // Glanceable status hero with live ECG mark.
        statusHero = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), dp(11), dp(12), dp(11))
            background = rounded(heroSurface, 26)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        val heroText = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val titleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        statusDot = View(this).apply {
            background = circle(amber)
            layoutParams = LinearLayout.LayoutParams(dp(8), dp(8)).apply { marginEnd = dp(7) }
        }
        statusTitle = label("Health idle", textColor, 21f, bold).apply {
            letterSpacing = -0.02f
            isSingleLine = true
        }
        titleRow.addView(statusDot)
        titleRow.addView(statusTitle)
        statusSub = label("Battery —", muted, 13f, normal)
        heroText.addView(titleRow)
        heroText.addView(statusSub, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(1) })
        pulse = PulseView(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(44), dp(40)).apply { marginStart = dp(8) }
        }
        statusHero.addView(heroText, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        statusHero.addView(pulse)

        // Health group.
        val healthHeader = overline("HEALTH", amber).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(18) }
        }
        val healthCard = card()
        listenerVal = metricRow(healthCard, "Listener", textColor, 13.5f, first = true)
        uploadsRowVal = metricRow(healthCard, "Uploads", secondary)
        queueVal = metricRow(healthCard, "Queued")
        lastDataVal = metricRow(healthCard, "Last data")
        lastUploadVal = metricRow(healthCard, "Last upload")
        resultVal = metricRow(healthCard, "Result", textColor, 13.5f)
        rowsVal = metricRow(healthCard, "Rows sent")
        typesVal = metricRow(healthCard, "Data", secondary, 13.5f).apply {
            gravity = Gravity.START
        }
        serverVal = metricRow(healthCard, "Server", secondary, 13.5f)

        permBtn = watchButton("Grant health permissions", 52).apply {
            visibility = View.GONE
            setOnClickListener {
                if (healthMissing().isNotEmpty()) {
                    requestHealthPermissions()
                } else {
                    HealthService.start(this@MainActivity)
                    refresh()
                }
            }
        }
        syncBtn = watchButton("Sync health now", 52).apply {
            setOnClickListener {
                HealthService.flushAsync(this@MainActivity)
                refresh()
            }
        }
        battBtn = watchButton("Battery exemption", 48).apply {
            textSize = 13f
            setOnClickListener {
                runCatching {
                    startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                }
            }
        }
        styleQuiet(battBtn)

        setupBtn = watchButton("Server setup", 48).apply {
            textSize = 13f
            setOnClickListener {
                startActivity(Intent(this@MainActivity, SetupActivity::class.java))
            }
        }
        styleQuiet(setupBtn)

        root.addView(brand)
        root.addView(statusHero)
        root.addView(healthHeader)
        root.addView(healthCard)
        root.addView(permBtn)
        root.addView(syncBtn)
        root.addView(battBtn)
        root.addView(setupBtn)

        scroll.addView(root, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.WRAP_CONTENT
        ))
        setContentView(scroll)

        // First run: open the setup screen so server base + token are provided.
        if (!SealthConfig.isConfigured(this) && savedInstanceState == null) {
            startActivity(Intent(this, SetupActivity::class.java))
        }
    }

    private fun healthMissing(): List<String> = listOf(
        Manifest.permission.ACTIVITY_RECOGNITION,
        Manifest.permission.BODY_SENSORS
    ).filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }

    private fun requestHealthPermissions() {
        val missing = healthMissing()
        if (missing.isNotEmpty()) {
            requestPermissions(arrayOf(missing.first()), 200 + missing.indexOf(missing.first()))
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode in 200..201) {
            if (healthMissing().isEmpty()) {
                HealthService.start(this)
            } else if (grantResults.isNotEmpty() && grantResults[0] != PackageManager.PERMISSION_GRANTED) {
                Toast.makeText(this, "Health permission required", Toast.LENGTH_SHORT).show()
            }
            refresh()
        }
    }

    override fun onResume() {
        super.onResume()
        refresh()
        handler.removeCallbacks(refreshRunnable)
        handler.post(refreshRunnable)
        if (healthMissing().isEmpty()) {
            HealthService.start(this)
        }
    }

    override fun onPause() {
        handler.removeCallbacks(refreshRunnable)
        super.onPause()
    }

    private fun refresh() {
        val applicationContext = this.applicationContext
        val charging = isChargingForUi()
        val battery = batteryLevelText()
        val missing = healthMissing()
        val hs = HealthService.snapshot(this)
        val needsPerm = missing.isNotEmpty()
        val needsRetry = !needsPerm && hs.state == "error"
        val needsSetup = !SealthConfig.isConfigured(applicationContext)
        val healthy = !needsPerm && !needsSetup && hs.state == "running"

        val title = when {
            needsPerm -> "No access"
            needsSetup -> "Setup needed"
            hs.state == "error" -> "Error"
            hs.state == "starting" -> "Starting"
            hs.uploading -> "Uploading"
            hs.state == "running" -> "Syncing"
            else -> "Idle"
        }
        val color = when {
            needsPerm || needsSetup || hs.state == "error" -> coral
            hs.state == "starting" || hs.uploading -> amber
            healthy -> mint
            else -> muted
        }
        statusTitle.text = title
        statusTitle.setTextColor(if (needsPerm || needsSetup || hs.state == "error") coral else textColor)
        statusDot.background = circle(color)
        statusSub.text = "$battery · ${if (charging) "charging" else "on battery"}"
        statusHero.background = rounded(
            when {
                needsPerm || hs.state == "error" -> coralSurface
                healthy || hs.state == "starting" -> heroSurface
                else -> surface
            },
            26
        )
        pulse.active = healthy && !hs.uploading
        pulse.lineColor = when {
            needsPerm || needsSetup || hs.state == "error" -> coral
            healthy -> amber
            hs.state == "starting" -> secondary
            else -> muted
        }

        permBtn.visibility = if (needsPerm || needsSetup || needsRetry) View.VISIBLE else View.GONE
        permBtn.text = if (needsPerm) "Grant health permissions" else "Retry health listener"
        styleAmberFilled(permBtn)

        syncBtn.isEnabled = charging && !needsPerm && !needsSetup && !hs.uploading
        syncBtn.text = when {
            hs.uploading -> "Uploading health…"
            !charging -> "Sync health (charging only)"
            needsSetup -> "Setup server first"
            else -> "Sync health now"
        }
        when {
            !syncBtn.isEnabled -> styleTonal(syncBtn, fill = surface, disabled = true)
            hs.uploading -> styleTonal(syncBtn, amber, amberSurface)
            else -> styleAmberFilled(syncBtn)
        }

        val healthState = when {
            needsPerm -> "permissions missing"
            needsSetup -> "setup required"
            hs.state == "error" && hs.error.isNotBlank() -> "error: ${hs.error.take(70)}"
            else -> hs.state.ifBlank { "unknown" }
        }
        val lastUpload = if (hs.lastUploadMs <= 0L) "never" else ageText(hs.lastUploadMs)
        listenerVal.text = healthState
        listenerVal.setTextColor(color)
        uploadsRowVal.text = "Charging only"
        uploadsRowVal.setTextColor(secondary)
        queueVal.text = "${hs.queueLines} lines"
        queueVal.setTextColor(if (hs.queueLines > 0) amber else textColor)
        lastDataVal.text = ageText(hs.lastDataMs)
        lastUploadVal.text = lastUpload
        if (hs.lastUploadMs > 0L) {
            val result = hs.lastUploadResult.ifBlank { "attempted" }
            resultVal.text = result
            resultVal.setTextColor(
                if (result.startsWith("HTTP 2") || result.contains("200") || result.contains("202")) mint else coral
            )
        } else {
            resultVal.text = "—"
            resultVal.setTextColor(muted)
        }
        rowsVal.text = hs.totalUploaded.toString()
        typesVal.text = prettyTypes(hs.types)
        typesVal.setTextColor(if (hs.types.isBlank()) muted else secondary)
        val configuredBase = SealthConfig.baseUrl(applicationContext)
        serverVal.text = configuredBase
            ?.removePrefix("http://")
            ?.removePrefix("https://")
            ?: "not set"
        serverVal.setTextColor(if (configuredBase != null) secondary else muted)
    }

    private fun batteryLevelText(): String {
        val bm = getSystemService(BatteryManager::class.java)
        val level = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        return if (level in 0..100) "$level%" else "?"
    }

    /** Display-only charging check; upload gating still uses PowerState.isCharging. */
    private fun isChargingForUi(): Boolean {
        if (PowerState.isCharging(this)) return true
        val sticky = runCatching {
            registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        }.getOrNull() ?: return false
        val plugged = sticky.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0)
        val status = sticky.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        return plugged != 0 ||
            status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
    }

    private fun ageText(ms: Long): String {
        if (ms <= 0L) return "never"
        val d = System.currentTimeMillis() - ms
        if (d < 0L) return "just now"
        val s = d / 1000L
        if (s < 60L) return if (s < 5L) "just now" else "${s}s ago"
        val m = s / 60L
        if (m < 60L) return "${m}m ago"
        val h = m / 60L
        if (h < 24L) return "${h}h ago"
        return "${h / 24L}d ago"
    }

    private fun prettyTypes(raw: String): String {
        val parts = raw.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        if (parts.isEmpty()) return "waiting"
        return parts.joinToString(", ") {
            when (it) {
                "HeartRate" -> "HR"
                "Elevation Gain" -> "Elevation"
                else -> it
            }
        }
    }
}
