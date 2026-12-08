package br.com.mercadodovale.adminestoque.ui

import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import br.com.mercadodovale.adminestoque.R

/**
 * Gestão MDV 0.15.0 — sistema visual em cards.
 * Cores vêm de res/values(-night)/colors.xml: o mesmo código serve ao modo claro e ao escuro.
 */
class MdvPalette(private val context: Context) {
    private fun c(id: Int) = context.getColor(id)

    val isDark: Boolean =
        (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES

    val bg = c(R.color.mdv_bg)
    val surface = c(R.color.mdv_surface)
    val surfaceVariant = c(R.color.mdv_surface_variant)
    val outline = c(R.color.mdv_outline)
    val primary = c(R.color.mdv_primary)
    val onPrimary = c(R.color.mdv_on_primary)
    val primaryContainer = c(R.color.mdv_primary_container)
    val onPrimaryContainer = c(R.color.mdv_on_primary_container)
    val text = c(R.color.mdv_text)
    val muted = c(R.color.mdv_muted)
    val subtle = c(R.color.mdv_subtle)
    val success = c(R.color.mdv_success)
    val successContainer = c(R.color.mdv_success_container)
    val warning = c(R.color.mdv_warning)
    val warningContainer = c(R.color.mdv_warning_container)
    val danger = c(R.color.mdv_danger)
    val dangerContainer = c(R.color.mdv_danger_container)
    val info = c(R.color.mdv_info)
    val infoContainer = c(R.color.mdv_info_container)
    val shopee = c(R.color.mdv_shopee)
    val shopeeContainer = c(R.color.mdv_shopee_container)
    val violet = c(R.color.mdv_violet)
    val violetContainer = c(R.color.mdv_violet_container)
    val ripple = c(R.color.mdv_ripple)

    /** Par (cor de destaque, fundo) usado em ícones, selos e chips. */
    enum class Tone { PRIMARY, SUCCESS, WARNING, DANGER, INFO, SHOPEE, VIOLET, NEUTRAL }

    fun accent(tone: Tone): Int = when (tone) {
        Tone.PRIMARY -> primary
        Tone.SUCCESS -> success
        Tone.WARNING -> warning
        Tone.DANGER -> danger
        Tone.INFO -> info
        Tone.SHOPEE -> shopee
        Tone.VIOLET -> violet
        Tone.NEUTRAL -> muted
    }

    fun container(tone: Tone): Int = when (tone) {
        Tone.PRIMARY -> primaryContainer
        Tone.SUCCESS -> successContainer
        Tone.WARNING -> warningContainer
        Tone.DANGER -> dangerContainer
        Tone.INFO -> infoContainer
        Tone.SHOPEE -> shopeeContainer
        Tone.VIOLET -> violetContainer
        Tone.NEUTRAL -> surfaceVariant
    }
}

object MdvShapes {
    fun rounded(
        color: Int,
        radiusPx: Float,
        strokePx: Int = 0,
        strokeColor: Int = 0,
    ): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = radiusPx
        setColor(color)
        if (strokePx > 0) setStroke(strokePx, strokeColor)
    }

    fun pill(color: Int, heightPx: Float): GradientDrawable = rounded(color, heightPx / 2f)

    fun clickable(content: Drawable, rippleColor: Int, radiusPx: Float): Drawable =
        RippleDrawable(ColorStateList.valueOf(rippleColor), content, rounded(0xFFFFFFFF.toInt(), radiusPx))
}
