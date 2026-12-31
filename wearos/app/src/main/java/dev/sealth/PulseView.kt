package dev.sealth

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.roundToInt

/** Small scrolling ECG mark used in the Sealth status card. */
class PulseView(context: Context) : View(context) {
    var active: Boolean = false
        set(value) {
            field = value
            updateAnimation()
            invalidate()
        }

    var lineColor: Int = Color.parseColor("#FFC66D")
        set(value) {
            field = value
            invalidate()
        }

    private val density = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 2.2f * density
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val path = Path()
    private var phase = 0f

    private val animator = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 1800L
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            phase = it.animatedValue as Float
            invalidate()
        }
    }

    private fun updateAnimation() {
        if (active) {
            if (!animator.isStarted) animator.start()
        } else {
            if (animator.isStarted) animator.cancel()
            phase = 0.18f
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        updateAnimation()
    }

    override fun onDetachedFromWindow() {
        animator.cancel()
        super.onDetachedFromWindow()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        setMeasuredDimension(
            resolveSize((44 * density).roundToInt(), widthMeasureSpec),
            resolveSize((40 * density).roundToInt(), heightMeasureSpec)
        )
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        paint.color = lineColor
        canvas.save()
        canvas.clipRect(0f, 0f, w, h)
        for (k in -1..1) {
            val shift = (k - phase) * w
            path.reset()
            val pts = arrayOf(
                0f to 0.55f, 0.18f to 0.55f, 0.25f to 0.68f, 0.33f to 0.26f,
                0.44f to 0.90f, 0.53f to 0.14f, 0.63f to 0.64f,
                0.72f to 0.55f, 1f to 0.55f
            )
            pts.forEachIndexed { i, (px, py) ->
                val x = shift + px * w
                val y = py * h
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            canvas.drawPath(path, paint)
        }
        canvas.restore()
    }
}
