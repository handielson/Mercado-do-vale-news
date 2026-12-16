package br.com.mercadodovale.adminestoque.domain

import java.text.Normalizer

/**
 * repartir-locais-v1 (16/12/2026, dono): "ler o código de barras, depois mostra os locais que já tem, dá como sugestão os locais
 * que já tem para movimentar e escolher a quantidade de cada uma que vai, e sempre dar como sugestão a loja".
 * Origem: a Entrada / Conferência já vem marcada. Destinos: a Loja (local padrão da Loja Principal) e as caixas onde o produto
 * já está; outros locais entram pela pesquisa ou pelo QR. Cada destino com quantidade vira uma transferência.
 */
object StockDistribution {
    private fun norm(value: String): String =
        Normalizer.normalize(value, Normalizer.Form.NFD).replace(Regex("\\p{M}"), "").lowercase().trim()

    /** "Entrada / Conferencia" (código ENTRADA-CONFERENCIA). */
    fun isEntrada(name: String, code: String = ""): Boolean {
        val n = norm("$name $code")
        return "entrada" in n || "conferencia" in n
    }

    /** Origem marcada: a Entrada / Conferência; senão, só quando há um local. Null = o dono escolhe. */
    fun defaultOrigin(sources: List<StockLocationContent>): StockLocationContent? =
        sources.firstOrNull { isEntrada(it.locationName) } ?: sources.singleOrNull()

    /** A Loja: o local padrão da empresa; sem marca de padrão, o "Estoque Geral". */
    fun loja(locations: List<StockLocationBox>): StockLocationBox? =
        locations.firstOrNull { it.isDefault } ?: locations.firstOrNull { norm(it.name) == "estoque geral" }

    /** Sugestões, nesta ordem: a Loja e depois as caixas onde o produto já está (menos a origem). */
    fun suggestions(
        origin: StockLocationContent,
        sources: List<StockLocationContent>,
        locations: List<StockLocationBox>,
    ): List<StockLocationBox> {
        val out = linkedMapOf<String, StockLocationBox>()
        loja(locations)?.takeIf { it.id != origin.locationId }?.let { out[it.id] = it }
        sources.filter { it.locationId != origin.locationId }.forEach { source ->
            val box = locations.firstOrNull { it.id == source.locationId }
                ?: StockLocationBox(source.locationId, source.depositId, source.locationName, "", null)
            out.putIfAbsent(box.id, box)
        }
        return out.values.toList()
    }

    /** Erro para mostrar, ou null quando dá para confirmar. */
    fun validate(available: Int, quantities: Map<String, Int>): String? {
        if (quantities.values.any { it < 0 }) return "Quantidade não pode ser negativa."
        val total = quantities.values.sum()
        return when {
            total <= 0 -> "Coloque a quantidade em pelo menos um local."
            total > available -> "A soma ($total) passa do disponível na origem ($available)."
            else -> null
        }
    }

    /** Só os destinos com quantidade, na ordem da tela. */
    fun plan(quantities: Map<String, Int>): List<Pair<String, Int>> =
        quantities.filter { it.value > 0 }.map { it.key to it.value }
}
