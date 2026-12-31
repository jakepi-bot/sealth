package dev.sealth

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import kotlin.math.roundToInt

/** Server setup: point the app at a Sealth server (base URL + token) and test it. */
class SetupActivity : Activity() {
    private lateinit var serverField: EditText
    private lateinit var tokenField: EditText
    private lateinit var status: TextView

    // Palette shared with MainActivity.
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

    private val normal: Typeface get() = Typeface.create("sans-serif", Typeface.NORMAL)
    private val medium: Typeface get() = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    private val bold: Typeface get() = Typeface.create("sans-serif", Typeface.BOLD)

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).roundToInt()

    private fun rounded(color: Int, radiusDp: Int): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(radiusDp).toFloat()
        setColor(color)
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

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = rounded(surface, 24)
        setPadding(dp(14), dp(5), dp(14), dp(5))
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(6) }
    }

    private fun watchButton(label: String, heightDp: Int): Button = Button(this).apply {
        this.text = label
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
        button.alpha = 1f
    }

    private fun styleQuiet(button: Button) {
        button.background = rounded(Color.TRANSPARENT, 24)
        button.setTextColor(Color.parseColor("#A4C4BF"))
        button.alpha = 1f
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.BLACK

        val scroll = ScrollView(this).apply {
            isFillViewport = false
            setBackgroundColor(Color.BLACK)
            overScrollMode = View.OVER_SCROLL_ALWAYS
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            setPadding(dp(14), dp(28), dp(14), dp(64))
        }

        val title = label("Server setup", textColor, 20f, bold)
        val sub = label("Set the Sealth server base URL and bearer token.", muted, 13f, normal)

        val fields = card()
        val serverHeader = overline("SERVER", amber)
        serverField = EditText(this).apply {
            hint = "host or host:port, or full URL"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine()
            setPadding(dp(10), 6, dp(10), 6)
            background = rounded(surfaceHigh, 16)
            setTextColor(textColor)
            setHintTextColor(muted)
            textSize = 14f
            typeface = medium
        }
        val tokenHeader = overline("TOKEN", amber)
        tokenField = EditText(this).apply {
            hint = "bearer token"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
            setSingleLine()
            setPadding(dp(10), 6, dp(10), 6)
            background = rounded(surfaceHigh, 16)
            setTextColor(textColor)
            setHintTextColor(muted)
            textSize = 14f
            typeface = medium
        }

        status = label("Not configured", muted, 13f, normal)

        val savedBase = SealthConfig.baseUrl(this)
        if (savedBase != null) {
            serverField.setText(savedBase.removePrefix("http://").removePrefix("https://"))
            status.text = "Server set: ${Endpoint.statusUrl(savedBase)}"
        }

        fields.addView(serverHeader)
        fields.addView(serverField)
        fields.addView(tokenHeader)
        fields.addView(tokenField)
        fields.addView(status)

        val saveBtn = watchButton("Save", 48)
        val testBtn = watchButton("Test", 48)
        val resetBtn = watchButton("Reset", 48)
        val backBtn = watchButton("Back", 48)

        saveBtn.setOnClickListener {
            val base = Endpoint.normalizeBase(serverField.text.toString())
            if (base == null) {
                status.text = "Invalid server address (use host or host:port)"
                status.setTextColor(coral)
                Toast.makeText(this, "Invalid server address", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            if (tokenField.text.toString().isBlank()) {
                status.text = "Token required"
                status.setTextColor(coral)
                Toast.makeText(this, "Token required", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            SealthConfig.save(this, base, tokenField.text.toString().trim())
            status.text = "Saved · ${Endpoint.statusUrl(base)}"
            status.setTextColor(mint)
            Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show()
        }

        testBtn.setOnClickListener {
            val base = Endpoint.normalizeBase(serverField.text.toString())
            val token = tokenField.text.toString()
            if (base == null) {
                status.text = "Invalid server address (use host or host:port)"
                status.setTextColor(coral)
                return@setOnClickListener
            }
            if (token.isBlank()) {
                status.text = "Token required"
                status.setTextColor(coral)
                return@setOnClickListener
            }
            status.text = "Testing…"
            status.setTextColor(secondary)
            val uploader = HealthUploader(Endpoint.uploadUrl(base), token)
            Thread {
                val result = uploader.check()
                runOnUiThread {
                    status.text = result.message
                    status.setTextColor(if (result.ok) mint else coral)
                }
            }.start()
        }

        resetBtn.setOnClickListener {
            SealthConfig.clear(this)
            serverField.setText("")
            tokenField.setText("")
            status.text = "Cleared"
            status.setTextColor(secondary)
        }

        backBtn.setOnClickListener { finish() }

        styleAmberFilled(saveBtn)
        styleQuiet(resetBtn)
        styleQuiet(testBtn)
        styleQuiet(backBtn)

        root.addView(title)
        root.addView(sub)
        root.addView(fields)
        root.addView(saveBtn)
        root.addView(testBtn)
        root.addView(resetBtn)
        root.addView(backBtn)

        scroll.addView(root, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ))
        setContentView(scroll)
    }
}
