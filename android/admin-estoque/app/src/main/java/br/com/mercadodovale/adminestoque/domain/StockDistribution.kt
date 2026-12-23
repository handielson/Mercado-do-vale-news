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

    /** Bancada: abre direto já com uma origem marcada: a Entrada, senão a caixa com mais saldo, senão a loja. */
    fun stationOrigin(sources: List<StockLocationContent>): StockLocationContent? =
        sources.firstOrNull { isEntrada(it.locationName) && it.available > 0 }
            ?: sources.filter { it.available > 0 && norm(it.locationName) != "estoque geral" }.maxByOrNull { it.available }
            ?: sources.firstOrNull { it.available > 0 }

    /** Bancada: cards na ordem de uso: a loja, os locais onde o produto já está e depois os outros. */
    fun stationOrder(locations: List<StockLocationBox>, here: Set<String>): List<StockLocationBox> {
        val shop = loja(locations)?.id
        return locations.sortedBy { if (it.id == shop) 0 else if (it.id in here) 1 else 2 }
    }

    /** Bancada: primeiro as caixas (é delas que se repõe a loja) e a loja por último; no mais, a ordem do servidor. */
    fun boxesFirst(sources: List<StockLocationContent>): List<StockLocationContent> =
        sources.sortedBy { if (norm(it.locationName) == "estoque geral") 1 else 0 }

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
        // origem-bancada-v1: saindo da própria loja, a loja não é destino (22/12/2026: CBA-24 foi de "Estoque Geral" para
        // "Estoque Geral" porque a loja está repetida no cadastro)
        loja(locations)?.takeIf { it.id != origin.locationId && norm(it.name) != norm(origin.locationName) }?.let { out[it.id] = it }
        sources.filter { it.locationId != origin.locationId && norm("${it.depositName} ${it.locationName}") != norm("${origin.depositName} ${origin.locationName}") }.forEach { source ->
            val box = locations.firstOrNull { it.id == source.locationId }
                ?: StockLocationBox(source.locationId, source.depositId, source.locationName, "", null)
            out.putIfAbsent(box.id, box)
        }
        return out.values.toList()
    }

    /** Quantidade digitada na Bancada: vazio = 0; 6 dígitos ou mais é código de barras do leitor (null). */
    fun typedQuantity(value: String): Int? {
        val digits = value.trim()
        if (digits.isEmpty()) return 0
        return if (digits.length < 6) digits.toIntOrNull() else null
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
