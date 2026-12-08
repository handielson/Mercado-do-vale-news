package br.com.mercadodovale.adminestoque.domain

import org.json.JSONArray
import org.json.JSONObject

/**
 * Gestão MDV 0.16.0 (08/12/2026): devolução de pedido de marketplace pela etiqueta (API v1.2.1015, /admin/devolucoes).
 * O QR do carimbo traz "HTTPS://MERCADODOVALE.COM.BR/D/<prefixo><pedido>"; a API aceita o link inteiro, o código curto
 * ("SG W7N2"), o nº do pedido ou o rastreio.
 */
data class ReturnDone(val destino: String, val status: String, val erro: String?, val por: String?) {
    val label: String get() = when {
        status == "erro" -> "Erro: ${erro ?: "tente de novo"}"
        status != "ok" -> "Enviando…"
        destino == "estoque" -> "Voltou ao estoque"
        else -> "Avariado: não volta"
    }
}

data class ReturnItem(
    val sku: String,
    val nome: String,
    val variacao: String,
    val quantidade: Int,
    val situacao: String,
    val situacaoTexto: String,
    val done: ReturnDone?,
) {
    /** Item com destino OK não ganha botão de novo; erro pode tentar outra vez; celular é pela tela de aparelhos. */
    val canDestine: Boolean get() = done == null && situacao != "celular"
    val canRetry: Boolean get() = done?.status == "erro" && situacao != "celular"
    val situacaoCurta: String get() = when (situacao) {
        "fora" -> "Fora do estoque"
        "voltou" -> "Estoque já voltou"
        "nao_saiu" -> "Não saiu do estoque"
        "celular" -> "Aparelho: destine pela tela de aparelhos (IMEI)."
        else -> situacao
    }
}

data class ReturnOrder(
    val canal: String,
    val canalNome: String,
    val codigo: String,
    val pedido: String,
    val status: String,
    val data: String,
    val rastreio: String?,
    val itens: List<ReturnItem>,
) {
    val pendentes: Int get() = itens.count { it.canDestine || it.canRetry }

    companion object {
        fun parse(o: JSONObject): ReturnOrder {
            val itens = o.optJSONArray("itens") ?: JSONArray()
            return ReturnOrder(
                canal = o.optString("canal"),
                canalNome = o.optString("canalNome", o.optString("canal")),
                codigo = o.optString("codigo"),
                pedido = o.optString("pedido"),
                status = o.optString("status"),
                data = o.optString("data").take(10),
                rastreio = o.optString("rastreio").takeIf { it.isNotBlank() && it != "null" },
                itens = (0 until itens.length()).map { i ->
                    val it = itens.getJSONObject(i)
                    val estoque = it.optJSONObject("estoque") ?: JSONObject()
                    val d = it.optJSONObject("destino")
                    ReturnItem(
                        sku = it.optString("sku"),
                        nome = it.optString("nome").ifBlank { it.optString("sku") },
                        variacao = it.optString("variacao"),
                        quantidade = it.optInt("quantidade", 1),
                        situacao = estoque.optString("situacao"),
                        situacaoTexto = estoque.optString("texto"),
                        done = d?.let { x ->
                            ReturnDone(x.optString("destino"), x.optString("status"),
                                x.optString("erro").takeIf { e -> e.isNotBlank() && e != "null" },
                                x.optString("por").takeIf { p -> p.isNotBlank() && p != "null" })
                        },
                    )
                },
            )
        }

        /** Resposta de /admin/devolucoes/buscar: { pedidos: [...] }. */
        fun parseSearch(body: String): List<ReturnOrder> {
            val arr = JSONObject(body).optJSONArray("pedidos") ?: return emptyList()
            return (0 until arr.length()).map { parse(arr.getJSONObject(it)) }
        }

        /** Resposta de /admin/devolucoes/destinar: { ok, pedido }. */
        fun parseDestined(body: String): ReturnOrder? = JSONObject(body).optJSONObject("pedido")?.let(::parse)
    }
}

/** Pedido esperando a devolução (/admin/devolucoes/a-caminho). */
data class ReturnOnTheWay(val canalNome: String, val codigo: String, val pedido: String, val sku: String?, val quantidade: Int?, val desde: String) {
    companion object {
        fun parseList(body: String): List<ReturnOnTheWay> {
            val arr = JSONObject(body).optJSONArray("pedidos") ?: return emptyList()
            return (0 until arr.length()).map { i ->
                val o = arr.getJSONObject(i)
                ReturnOnTheWay(o.optString("canalNome"), o.optString("codigo"), o.optString("pedido"),
                    o.optString("sku").takeIf { it.isNotBlank() && it != "null" },
                    if (o.isNull("quantidade")) null else o.optInt("quantidade"), o.optString("desde").take(10))
            }
        }
    }
}

/** Destino já feito (/admin/devolucoes, recentes). */
data class ReturnRecent(val canalNome: String, val pedido: String, val sku: String, val quantidade: Int, val destino: String, val status: String, val por: String, val quando: String) {
    val label: String get() = when {
        status == "erro" -> "Erro"
        destino == "estoque" -> "Voltou ao estoque"
        else -> "Avariado"
    }

    companion object {
        fun parseList(body: String): List<ReturnRecent> {
            val arr = JSONObject(body).optJSONArray("destinados") ?: return emptyList()
            return (0 until arr.length()).map { i ->
                val o = arr.getJSONObject(i)
                ReturnRecent(o.optString("canalNome"), o.optString("pedido"), o.optString("sku"), o.optInt("quantidade", 1),
                    o.optString("destino"), o.optString("status"), o.optString("por_nome"), o.optString("updated_at").take(16).replace('T', ' '))
            }
        }
    }
}

object MarketplaceReturnRules {
    /** O que vai para a busca: o código do QR do carimbo (".../D/SG2612…" → "SG2612…") ou o texto lido/digitado. */
    fun queryFromScan(raw: String): String {
        val t = raw.trim()
        val m = Regex("/D/([A-Za-z0-9]+)\\s*$", RegexOption.IGNORE_CASE).find(t)
        return (m?.groupValues?.get(1) ?: t).trim()
    }
}
